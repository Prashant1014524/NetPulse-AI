# Implementation progress

## Focused AI work

- Phase 1 adds an opt-in CPU semantic RAG stack using LangChain loaders and splitting, MiniLM embeddings and persistent local Qdrant. Private Qdrant results are constrained by owner and checked against active MongoDB document IDs before return.
- Phase 2 adds BM25, reciprocal rank fusion, CPU cross-encoder reranking and bounded context-aware query rewriting to document, chat and public case retrieval. Case diagnosis excludes the current case. Generated answers use the existing gateway and Pydantic citation validation.
- Docker integration checks passed for exact PDF pages, follow-up context, two-user isolation and public case references. On the 10-question development fixture, semantic and hybrid both recovered 8 of 9 expected cases in the top 3 and abstained on the unrelated question. MRR@3 was 0.833 for semantic and 0.815 for hybrid.
- Phase 3 adds a checkpointed LangGraph chat workflow with owner-scoped retrieval, lab rule and log tools, telemetry baselines and before-and-after link verification. The Docker suite passed checkpoint isolation, bounded retry, tool routing, anomaly and forecast inputs, and link verification.
- Phase 4 trains anomaly detectors and telemetry fault classifiers during the RAG image build. Monitoring shows their synthetic test scores and predictions. LangGraph can score supplied readings. The Docker integration suite passed.
- Phase 5 adds per-line regex, TF-IDF and MiniLM classification, plus five-minute LSTM and GRU forecasts with a persistence comparison. The Docker integration suite passed classification, short and irregular history behavior, and recurrent inference through LangGraph.
- The first RAG startup requires access to Hugging Face. Real-network validation, live language-model output quality and DistilBERT fine-tuning remain pending. DistilBERT needs a larger labelled log corpus.

## Baseline

- [x] Inspected frontend and backend routes, database models, rule checker, retrieval, Groq paths, Docker and CI. See `EXISTING_ARCHITECTURE.md`.
- [x] Recorded the design and implementation order in `ARCHITECTURE_DECISIONS.md` and `IMPLEMENTATION_PLAN.md`.
- [x] Started an isolated Compose project with `docker compose -p netpulse-baseline -f docker-compose.yml -f .github/compose.ci.yaml up --no-build --detach --wait` and ran `docker compose -p netpulse-baseline exec -T app node scripts/smoke.mjs --require-services --diagnose`. NS-001 findings, related cases and MongoDB persistence passed. Baseline has no dedicated unit suite.

## Requested phases

| Phase | Status and feature checklist |
| --- | --- |
| 1. FastAPI foundation | Added env settings, readiness, safe validation errors, request IDs, structured logs, configurable service token, versioned routes and response validation. CI tests the authenticated gateway flow. Pending user identity and domain routes for uploads, jobs, conversations and incidents. |
| 2. Generative AI | Shared JSON client for Groq, Gemini, OpenAI and Ollama with targeted redaction and offline fallback. Mocked Node tests pass. Live providers, LangChain chains, streaming and conversation history remain pending. |
| 3. RAG | Bundled case TF-IDF search exists. Pending user-scoped ingestion, chunking, deduplication, versioning, background jobs, local embeddings, Qdrant, retrieval fusion, reranking and citation validation. |
| 4. ML | Seeded telemetry, chronological holdout and median/MAD anomaly API implemented. Measured against a fixed-threshold baseline. Pending Isolation Forest, LOF, classifiers, trained model persistence and feature importance. |
| 5. Deep learning | Pending chronological forecasting datasets, persistence and moving-average baselines, optional LSTM/GRU training, forecast evaluation and charts. |
| 6. NLP | Cisco syslog parsing and owner-scoped keyword search of verified resolutions are integrated with chat. Pending broader formats, trained classifiers and semantic similarity evaluation. |
| 7. Hybrid diagnosis | Troubleshooting Chat combines current Python rule findings, cited PDF passages, and owner-scoped verified incident references in one turn. Raw pasted logs stay out of the transcript and model request. Optional model synthesis uses rule observations and cited passages. Pending telemetry integration, systematic contradiction handling, and quality evaluation. |
| 8. Workflow | Pending bounded diagnostic graph over lab inputs, checkpointing, traces and human verification. |
| 9. Tool calling | Pending typed, authorized operations for simulated or supplied evidence and trace summaries. |
| 10. Memory | Pending user-scoped chat sessions, persistence, deletion, bounded context and follow-up handling. |
| 11. Monitoring | Labelled telemetry for a single simulated device and an API-driven monitoring page. Regenerates reproducibly by seed. Pending multiple devices, streaming, historical windows and scenario selection. |
| 12. UI | Existing case, dashboard, troubleshooter, review and evaluation screens plus a simulated monitoring page. Pending live telemetry, copilot, knowledge base, incident, model and settings screens. |
| 13. Advanced RAG | Pending bounded corrective retrieval, conversational query rewriting, compression and topology-aware examples. |
| 14. Redis and performance | Existing TTLs now use case evidence revision keys. Pending owner-scoped caching, job state, workers and measured tuning. |
| 15. Evaluation | Measured two statistical baselines on a chronological synthetic holdout. Pending independent real data, measured retrieval/model/forecast/workflow comparisons and backend performance. |
| 16. Security and reliability | Added internal token validation, body and schema limits, safe errors and masking of common credential formats before LLM calls. Pending user identity, ownership, bounded uploads and user isolation. |
| 17. Observability and MLOps | Pending application metrics, optional Prometheus/Grafana and MLflow, and drift monitoring. |
| 18. Testing | Seven Python HTTP tests, three mocked Node provider tests, and Compose diagnosis/monitoring smoke pass. Browser checks verified the simulated monitoring screen and related cases. Pending user isolation, ingestion, advanced ML/graph and CI browser coverage. |
| 19. Docker and DevOps | Lightweight Compose and GHCR workflow exist. Pending optional service profiles and hosted workflow verification. |

## Open dependencies

### User login and ownership

Chat-to-incident conversion now saves an owner-scoped evidence snapshot, status timeline and human verification record. The incident API can request cited AI verification suggestions from the configured provider. Suggestions and final verification are stored separately.

- Added local registration and sign-in with salted scrypt password hashes, an eight-hour MongoDB session, logout revocation, and an HttpOnly same-site cookie.
- Scoped diagnosis, review, audit, dashboard and evaluation queries to the authenticated account. Review writes verify that the referenced diagnosis belongs to that account and case. Retired shared browser and server fallbacks for private records. Legacy ownerless data is excluded and awaits an explicit migration.
- Added two-account isolation coverage to GitHub Actions. Document uploads, private chat and incidents are future owner-scoped features.

- Optional external LLM calls require the corresponding provider credentials. The default test run uses demo mode.
- Real-world model performance requires independently labelled telemetry and incident outcomes. Train and report synthetic experiments separately.
- Shared hosting and publishing require explicit authorization. Local Compose remains the execution target.

## Verification for this increment

- `ai-service/main.py`, `config.py`, `schemas.py` and `tests/test_http_contract.py` implement and verify the new internal API. `ml/telemetry.py` adds deterministic simulation and the anomaly baseline. The Compose contract verifies authentication, safe input failures, readiness, correlation, diagnosis and chronological constraints.
- `backend/src/services/llmClient.ts` and `diagnosisService.ts` consolidate provider handling. The gateway and the monitoring route use the authenticated Python client. `frontend/src/pages/Monitoring.tsx` displays the simulation, and screenshots in `docs/screenshots/` capture working screens.
- `evaluation/evaluate_telemetry.py` generated the measured, synthetic-only report artifacts. No runtime packages were added. Browser checks used temporary Playwright tooling against local Chrome.
- Rebuilt and ran `docker compose -p netpulse-foundation -f docker-compose.yml -f .github/compose.ci.yaml up --build --detach --wait`. The Python contract, mocked Node tests and `node scripts/smoke.mjs --require-services --diagnose --monitoring` passed in Compose. Workflow linting and `git diff --check` passed. The local default stack was restarted with the verified images.
- The next dependency is user identity and ownership. Implement it before private document upload, saved chat or incident search. Current results do not validate real network traffic or any live LLM configuration.
