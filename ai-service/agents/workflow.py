import re
from functools import partial
from threading import Lock
from time import monotonic
from typing import Annotated, Literal, TypedDict
from uuid import UUID

from langgraph.checkpoint.memory import InMemorySaver
from langgraph.graph import END, START, StateGraph
from langgraph.types import Command, interrupt
from pydantic import BaseModel, Field

from agents import tools
from rag.hybrid import tokens
from schemas import AnomalyRequest


class PrivateEvidence(BaseModel):
    sources: list[dict] = Field(default_factory=list, max_length=3)
    relatedIncidents: list[dict] = Field(default_factory=list, max_length=3)


class WorkflowInput(BaseModel):
    question: str = Field(min_length=1, max_length=500)
    log: str = Field(default="", max_length=20_000)
    afterLog: str = Field(default="", max_length=20_000)
    history: list[Annotated[str, Field(max_length=500)]] = Field(default_factory=list, max_length=3)
    telemetry: AnomalyRequest | None = None


class WorkflowRequest(BaseModel):
    owner: str = Field(pattern=r"^[a-f0-9]{24}$")
    runId: UUID
    start: WorkflowInput | None = None
    resume: PrivateEvidence | None = None


class State(TypedDict, total=False):
    question: str
    log: str
    afterLog: str
    history: list[str]
    telemetry: dict | None
    intent: Literal["diagnose", "verify", "telemetry"]
    trace: list[str]
    logEvents: list[dict]
    logPredictions: list[dict]
    ruleFindings: list[dict]
    sources: list[dict]
    relatedIncidents: list[dict]
    retrievalAttempts: int
    fault: dict
    metrics: dict
    anomaly: dict
    telemetryFault: dict
    forecast: dict
    verification: dict
    evidenceStatus: str
    recommendation: str
    missingInformation: str


def intent(state: State):
    question = state["question"]
    if state["afterLog"].strip() or re.search(
        r"\b(verify (?:the )?(?:fix|resolution|recovery)|(?:is|was|has) (?:it|the link|the issue) (?:fixed|recovered|resolved))\b",
        question, re.I,
    ):
        kind = "verify"
    elif state["telemetry"] or re.search(r"\b(anomaly|anomalies|forecast|telemetry|bandwidth utilization)\b", question, re.I):
        kind = "telemetry"
    else:
        kind = "diagnose"
    return {"intent": kind, "trace": [], "retrievalAttempts": 0, "sources": [], "relatedIncidents": []}


def gather_observations(state: State, classifier_tool=None):
    updates: State = {"trace": []}
    if log := state["log"].strip():
        updates["logEvents"] = tools.analyze_network_logs.invoke({"log": log})
        updates["ruleFindings"] = tools.run_diagnostic_rules.invoke({"log": log, "question": state["question"]})
        updates["trace"].extend(["analyze_network_logs", "run_diagnostic_rules"])
        if classifier_tool is not None:
            updates["logPredictions"] = classifier_tool.invoke({"log": log})
            updates["trace"].append("classify_network_logs")
    if telemetry := state["telemetry"]:
        sample = telemetry["sample"]
        updates["metrics"] = tools.get_network_metrics.invoke({"sample": sample})
        inference = tools.detect_network_anomaly.invoke({"history": telemetry["history"], "sample": sample})
        if "fault" in inference:
            updates["telemetryFault"] = inference.pop("fault")
        updates["anomaly"] = inference
        updates["trace"].extend(["get_network_metrics", "detect_network_anomaly"])
        if re.search(r"\b(forecast|predict|next|projection)\b", state["question"], re.I):
            updates["forecast"] = tools.forecast_network_traffic.invoke({"history": telemetry["history"], "sample": sample})
            updates["trace"].append("forecast_network_traffic")
    return updates


def retrieve(state: State):
    attempt = state["retrievalAttempts"] + 1
    query = state["question"]
    history = state["history"]
    tool_names = ["search_knowledge_base", "search_previous_incidents"]
    if attempt == 2:
        tool_names = ["search_knowledge_base"]
        context = [finding["rule"].replace("_", " ").lower() for finding in state.get("ruleFindings", [])[:2]]
        context.extend(tokens(history[-1])[:8] if history else [])
        query = " ".join(dict.fromkeys(tokens(query) + context))[:500] or query
    response = PrivateEvidence.model_validate(interrupt({"tools": tool_names, "question": query, "history": history}))
    return {
        "sources": response.sources,
        "relatedIncidents": response.relatedIncidents if attempt == 1 else state["relatedIncidents"],
        "retrievalAttempts": attempt,
        "trace": state["trace"] + tool_names,
    }


def after_retrieval(state: State):
    if not state["sources"] and state["retrievalAttempts"] < 2 and (state["history"] or state.get("ruleFindings")):
        return "retrieve"
    return "root_cause"


def root_cause(state: State):
    findings = state.get("ruleFindings", [])
    if findings:
        return {"fault": tools.classify_network_fault.invoke({"findings": findings}),
                "trace": state["trace"] + ["classify_network_fault"]}
    return {}


def validate_evidence(state: State):
    if state.get("fault", {}).get("category", "undetermined") != "undetermined" or state.get("anomaly"):
        return {"evidenceStatus": "observed"}
    if state["sources"] or state["relatedIncidents"] or state.get("logEvents") or state.get("ruleFindings"):
        return {"evidenceStatus": "reference_only"}
    return {"evidenceStatus": "insufficient_evidence"}


def recommendations(state: State):
    if state["intent"] == "verify":
        return {"recommendation": "Compare the before and after status of the affected link."}
    if state["intent"] == "telemetry" and not state.get("metrics"):
        return {"missingInformation": "Provide at least 12 earlier telemetry readings and one current reading."}
    if state.get("anomaly"):
        if state["anomaly"]["anomalous"]:
            return {"recommendation": "Compare the flagged metrics with the same device’s recent readings."}
        return {"recommendation": "If the issue continues, supply readings from the time it was observed."}
    fault = state.get("fault", {}).get("category")
    checks = {
        "administrative_shutdown": "Check the affected interface status and confirm whether it was intentionally shut down.",
        "link_down": "Inspect link state, errors and the peer interface status.",
        "dhcp_pool_exhaustion": "Check available leases and compare the pool size with current client demand.",
        "native_vlan_mismatch": "Compare the native VLAN reported at each end of the trunk.",
    }
    if fault in checks:
        return {"recommendation": checks[fault]}
    if state["evidenceStatus"] == "reference_only":
        return {"recommendation": "Use the references and observations to choose the next check.",
                "missingInformation": "Share the affected device or interface and recent status output to narrow down the cause."}
    return {"missingInformation": "What stopped working, which device or interface is affected, and what does its latest status or log show?"}


def verify(state: State):
    report = tools.verify_resolution.invoke({"before": state["log"], "after": state["afterLog"]})
    result = {"verification": report, "trace": state["trace"] + ["verify_resolution"]}
    if report["status"] == "insufficient_evidence":
        result["missingInformation"] = report["detail"]
    return result


class TroubleshootingGraph:
    def __init__(self, log_classifier=None):
        self.saver = InMemorySaver()
        self.waiting: dict[str, float] = {}
        self.active: set[str] = set()
        self.lock = Lock()
        builder = StateGraph(State)
        classifier = tools.log_classifier_tool(log_classifier) if log_classifier is not None else None
        builder.add_node("gather_observations", partial(gather_observations, classifier_tool=classifier))
        for node in (intent, retrieve, root_cause, validate_evidence, recommendations, verify):
            builder.add_node(node.__name__, node)
        builder.add_edge(START, "intent")
        builder.add_edge("intent", "gather_observations")
        builder.add_conditional_edges("gather_observations",
                                      lambda state: "retrieve" if state["intent"] == "diagnose" else "root_cause",
                                      {"retrieve": "retrieve", "root_cause": "root_cause"})
        builder.add_conditional_edges("retrieve", after_retrieval, {"retrieve": "retrieve", "root_cause": "root_cause"})
        builder.add_edge("root_cause", "validate_evidence")
        builder.add_edge("validate_evidence", "recommendations")
        builder.add_conditional_edges("recommendations", lambda state: "verify" if state["intent"] == "verify" else END,
                                      {"verify": "verify", END: END})
        builder.add_edge("verify", END)
        self.graph = builder.compile(checkpointer=self.saver)

    def step(self, request: WorkflowRequest):
        thread = f"{request.owner}/{request.runId}"
        with self.lock:
            now = monotonic()
            for expired in [key for key, deadline in self.waiting.items() if deadline < now]:
                self.saver.delete_thread(expired)
                del self.waiting[expired]
            if thread in self.active:
                return None
            if request.resume is not None and self.waiting.pop(thread, None) is None:
                return None
            if request.start is not None and (thread in self.waiting or len(self.waiting) + len(self.active) >= 64):
                return None
            self.active.add(thread)
        config = {"configurable": {"thread_id": thread}}
        payload = (request.start.model_dump(mode="json") if request.start is not None
                   else Command(resume=request.resume.model_dump()))
        suspended = False
        try:
            result = self.graph.invoke(payload, config, version="v2")
            if result.interrupts:
                with self.lock:
                    self.waiting[thread] = monotonic() + 60
                suspended = True
                return {"pending": result.interrupts[0].value}
            fields = ("intent", "trace", "retrievalAttempts", "fault", "metrics", "anomaly", "forecast",
                      "telemetryFault", "verification", "evidenceStatus", "recommendation", "missingInformation",
                      "sources", "relatedIncidents", "ruleFindings", "logEvents", "logPredictions")
            return {"result": {field: result.value[field] for field in fields if field in result.value}}
        finally:
            with self.lock:
                if not suspended:
                    self.saver.delete_thread(thread)
                self.active.remove(thread)
