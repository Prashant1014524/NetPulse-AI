from contextlib import asynccontextmanager
import json
import logging
import re
from secrets import compare_digest
from time import perf_counter
from uuid import uuid4
from pathlib import Path
import subprocess
import sys
import os
from threading import BoundedSemaphore

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field

from config import Settings
from ml.telemetry import analyze_sample, monitor_simulation
from rag.retrieve import case_index, related_cases
from schemas import AnomalyRequest, AnomalyResult, CaseEvidence, CaseQuery, DiagnosisEvidence, DiagnosisRequest, Finding, RelatedCase
from schemas import ForecastRequest, LogClassificationRequest, MLPrediction, SimulationPoint, SimulationRequest
from tools.checker import check_rules
from tools.log_parser import parse_events


logger = logging.getLogger("uvicorn.error")
request_id_pattern = re.compile(r"[a-zA-Z0-9._-]{1,64}")
bearer = HTTPBearer(auto_error=False)
max_body_bytes = 512 * 1024
pdf_slots = BoundedSemaphore(2)


class PDFUpload(BaseModel):
    base64: str = Field(min_length=4, max_length=240_000)


def create_app(settings: Settings) -> FastAPI:
    @asynccontextmanager
    async def lifespan(application: FastAPI):
        application.state.semantic = None
        if os.getenv("ML_ARTIFACT_DIR"):
            from ml.inference import models
            models()
        if os.getenv("RAG_ENABLED") == "true":
            from agents.workflow import TroubleshootingGraph
            from rag.semantic import SemanticIndex
            application.state.semantic = SemanticIndex()
            log_classifier = None
            if os.getenv("PHASE5_ARTIFACT_DIR"):
                from ml.log_models import LogClassifier
                from ml.traffic_forecast import load
                load()
                semantic = application.state.semantic
                log_classifier = LogClassifier(semantic.embeddings, semantic.lock)
            application.state.log_classifier = log_classifier
            application.state.troubleshooting = TroubleshootingGraph(log_classifier)
        try:
            case_index()
            application.state.retrieval_ready = True
        except (OSError, ValueError, TypeError, KeyError) as error:
            application.state.retrieval_ready = False
            logger.error(json.dumps({"event": "corpus_startup_failed", "error_type": type(error).__name__}))
        try:
            yield
        finally:
            case_index.cache_clear()
            if application.state.semantic is not None:
                application.state.semantic.client.close()

    application = FastAPI(title="NetPulse Diagnostics", version="1.0", lifespan=lifespan)
    if settings.allowed_origins:
        application.add_middleware(
            CORSMiddleware, allow_origins=list(settings.allowed_origins),
            allow_methods=["GET", "POST"], allow_headers=["Authorization", "Content-Type", "X-Request-ID"],
            expose_headers=["X-Request-ID"],
        )

    def authenticate(credentials: HTTPAuthorizationCredentials | None = Depends(bearer)) -> None:
        if not settings.service_token:
            return
        supplied = credentials.credentials if credentials else ""
        if not compare_digest(supplied.encode(), settings.service_token.encode()):
            raise HTTPException(401, "Service authentication required", headers={"WWW-Authenticate": "Bearer"})

    @application.exception_handler(RequestValidationError)
    async def validation_error(request: Request, error: RequestValidationError):
        issues = [{"field": list(issue["loc"]), "code": issue["type"]} for issue in error.errors()]
        return JSONResponse({"error": "Invalid request", "issues": issues, "requestId": request.state.request_id}, 422)

    @application.middleware("http")
    async def observe_request(request: Request, call_next):
        incoming_id = request.headers.get("x-request-id", "")
        request.state.request_id = incoming_id if request_id_pattern.fullmatch(incoming_id) else uuid4().hex
        started = perf_counter()
        try:
            length = request.headers.get("content-length")
            if length is not None and (not length.isascii() or not length.isdecimal()):
                response = JSONResponse({"error": "Invalid Content-Length"}, 400)
            elif length is not None and int(length) > max_body_bytes:
                response = JSONResponse({"error": "Request body too large"}, 413)
            elif request.method == "POST":
                # Require a bounded Content-Length on the internal JSON protocol.
                if length is None:
                    response = JSONResponse({"error": "Content-Length required"}, 411)
                else:
                    response = await call_next(request)
            else:
                response = await call_next(request)
        except Exception as error:
            logger.error(json.dumps({"event": "request_failed", "request_id": request.state.request_id,
                                     "error_type": type(error).__name__}))
            response = JSONResponse({"error": "Internal service error", "requestId": request.state.request_id}, 500)
        response.headers["X-Request-ID"] = request.state.request_id
        route = request.scope.get("route")
        logger.info(json.dumps({"event": "request_finished", "request_id": request.state.request_id,
                                "method": request.method, "route": getattr(route, "path", "unmatched"),
                                "status": response.status_code, "duration_ms": round((perf_counter() - started) * 1000, 1)}))
        return response

    protected = [Depends(authenticate)]

    if os.getenv("RAG_ENABLED") == "true":
        from agents.workflow import WorkflowRequest
        from rag.semantic import AnswerValidation, CitationAnswer, DeleteRequest, IndexRequest, SearchRequest, answer_prompt

        @application.post("/api/v1/workflow/step", dependencies=protected)
        def workflow_step(body: WorkflowRequest, request: Request):
            if (body.start is None) == (body.resume is None):
                raise HTTPException(422, "Send either start or resume")
            result = request.app.state.troubleshooting.step(body)
            if result is None:
                raise HTTPException(409, "Workflow checkpoint unavailable")
            return result

        @application.post("/api/v1/rag/prompt", dependencies=protected)
        def citation_prompt():
            return {"prompt": answer_prompt.format(schema=json.dumps(CitationAnswer.model_json_schema()))}

        @application.post("/api/v1/rag/validate-answer", response_model=CitationAnswer, dependencies=protected)
        def validate_answer(body: AnswerValidation):
            if any(number < 1 or number > body.source_count for claim in body.output.claims for number in claim.sources):
                raise HTTPException(422, "Unknown citation")
            return body.output

        @application.post("/api/v1/rag/index", dependencies=protected)
        def index_document(body: IndexRequest, request: Request):
            request.app.state.semantic.add(body.owner, body.document_id, body.title, body.pages)
            return {"indexed": True}

        @application.post("/api/v1/rag/search", dependencies=protected)
        def search_documents(body: SearchRequest, request: Request):
            return request.app.state.semantic.search(body)

        @application.post("/api/v1/rag/delete", dependencies=protected)
        def delete_document(body: DeleteRequest, request: Request):
            request.app.state.semantic.delete(body.owner, body.document_id)
            return {"deleted": True}

    @application.post("/api/v1/knowledge/extract-pdf", dependencies=protected)
    def extract_pdf(upload: PDFUpload):
        if not pdf_slots.acquire(blocking=False):
            raise HTTPException(429, "PDF extraction is busy")
        parser = Path(__file__).with_name("tools") / "pdf_text.py"
        try:
            result = subprocess.run([sys.executable, str(parser)], input=upload.base64.encode("ascii"),
                                    capture_output=True, timeout=6, check=True)
            return json.loads(result.stdout)
        except (ValueError, subprocess.SubprocessError):
            raise HTTPException(422, "Use an unencrypted PDF with selectable text, up to 30 pages.") from None
        finally:
            pdf_slots.release()

    @application.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    @application.get("/ready")
    def ready(request: Request):
        if not request.app.state.retrieval_ready:
            return JSONResponse({"status": "degraded", "retrieval": "unavailable"}, 503)
        return {"status": "ready", "retrieval": "ready"}

    @application.post("/check", response_model=list[Finding], dependencies=protected, include_in_schema=False)
    @application.post("/api/v1/rules/check", response_model=list[Finding], dependencies=protected)
    def check(evidence: CaseEvidence):
        return check_rules(evidence.model_dump())

    @application.post("/api/v1/logs/analyze", dependencies=protected)
    def analyze_log(evidence: CaseEvidence):
        return {"findings": check_rules(evidence.model_dump()), "events": parse_events(evidence.showOutput)}

    @application.post("/related-cases", response_model=list[RelatedCase], dependencies=protected, include_in_schema=False)
    @application.post("/api/v1/knowledge/related-cases", response_model=list[RelatedCase], dependencies=protected)
    def retrieve(query: CaseQuery, request: Request):
        if not request.app.state.retrieval_ready:
            raise HTTPException(503, "Lab corpus unavailable")
        return related_cases(query.caseId, query.symptom, query.category)

    @application.post("/api/v1/diagnose", response_model=DiagnosisEvidence, dependencies=protected)
    def diagnose(evidence: DiagnosisRequest, request: Request):
        can_retrieve = request.app.state.retrieval_ready
        return {
            "checkerFindings": check_rules(evidence.model_dump()),
            "relatedCases": related_cases(evidence.caseId, evidence.symptom, evidence.category) if can_retrieve else [],
            "retrievalStatus": "ready" if can_retrieve else "unavailable",
        }

    @application.post("/api/v1/anomalies/detect", response_model=AnomalyResult, dependencies=protected)
    def detect(telemetry: AnomalyRequest):
        return analyze_sample([point.model_dump() for point in telemetry.history], telemetry.sample.model_dump(),
                              telemetry.threshold)

    if os.getenv("ML_ARTIFACT_DIR"):
        from ml.inference import predict, report, simulate_predictions

        @application.post("/api/v1/ml/infer", response_model=MLPrediction, dependencies=protected)
        def infer(telemetry: AnomalyRequest):
            return predict([point.model_dump() for point in telemetry.history], [telemetry.sample.model_dump()],
                           telemetry.threshold)[0]

        @application.post("/api/v1/ml/evaluation", dependencies=protected)
        def evaluation():
            return report()

    if os.getenv("PHASE5_ARTIFACT_DIR"):
        from ml.traffic_forecast import demo, forecast

        @application.post("/api/v1/ml/logs/classify", dependencies=protected)
        def classify_logs(body: LogClassificationRequest, request: Request):
            classifier = request.app.state.log_classifier
            return {"predictions": classifier.classify(body.log), "evaluation": classifier.report}

        @application.post("/api/v1/ml/traffic/forecast", dependencies=protected)
        def forecast_traffic(body: ForecastRequest):
            return forecast([point.model_dump(mode="json") for point in body.readings])

        @application.post("/api/v1/ml/traffic/demo", dependencies=protected)
        def forecast_demo():
            return demo()

    @application.post("/api/v1/monitoring/simulation", response_model=list[SimulationPoint],
                      response_model_exclude_none=True, dependencies=protected)
    def simulation(config: SimulationRequest):
        if os.getenv("ML_ARTIFACT_DIR"):
            return simulate_predictions(config.seed)
        return monitor_simulation(config.seed)

    return application


app = create_app(Settings.from_environment())
