# API reference

Express is the browser gateway at `http://localhost:3002` in Compose. Use `GET /api/health` for service status and the selected AI provider. Run `POST /api/cases/NS-001/diagnose` and then `GET /api/cases/NS-001/diagnosis` to generate and retrieve a lab diagnosis. The existing browser route table is in `EXISTING_ARCHITECTURE.md`.

The signed-in chat API uses `GET /api/chats` to list conversations and `POST /api/chats` to start one. `GET /api/chats/:id` loads the transcript and `DELETE /api/chats/:id` removes it. `POST /api/chats/:id/turns` accepts a question of up to 500 characters and optional `generate: true`. Conversation IDs are scoped to the account. Source pages use the owner-checked Knowledge Base API.

The incident API uses `POST /api/incidents` with a private `chatId` to create or reopen its incident. `GET /api/incidents` lists the signed-in user's incidents, and `GET /api/incidents/:id` returns details. `POST /api/incidents/:id/suggestions` requests optional cited verification suggestions using the saved evidence excerpts. `PATCH /api/incidents/:id/status` accepts a valid next status. Resolving additionally requires `verified: true`, `notes`, and `verificationEvidence`. Reopening clears the active resolution and retains previous verification in the timeline.

`GET /api/monitoring/simulation?seed=42` returns a sequence of 95 labelled simulated samples, including anomaly flags. The seed accepts integers from 0 to 999999. A failed Python call produces HTTP 503.

The Python service is internal to Compose. Its OpenAPI schema is at `/openapi.json` and the interactive docs are at `/docs` on the Python service. Use `docker compose exec -T ai-service python -` to make requests inside the service, or run Uvicorn on loopback during local development.

| Method and route | Request and response |
| --- | --- |
| `GET /health` | Process liveness. Returns `status: ok`. |
| `GET /ready` | Returns corpus readiness. A failed corpus load returns HTTP 503 while liveness still succeeds. |
| `POST /api/v1/rules/check` | JSON `showOutput`, optional `symptom` and `category`. Returns deterministic findings. |
| `POST /api/v1/logs/analyze` | Same request as the rule check. Returns findings and up to 20 Cisco syslog events with facility, severity, event name and available interface or timestamp. |
| `POST /api/v1/knowledge/related-cases` | JSON `caseId`, `symptom` and `category`. Returns up to three related cases. |
| `POST /api/v1/diagnose` | Rule-check payload plus `caseId`. Returns `checkerFindings`, `relatedCases` and `retrievalStatus`. |
| `POST /api/v1/anomalies/detect` | JSON `history`, `sample` and optional `threshold`. Returns `anomalous`, a deviation score, affected metrics and model version. See `ML_PIPELINE.md` for field semantics. |
| `POST /api/v1/monitoring/simulation` | Optional integer `seed` inside a JSON object. Returns the simulated period following the baseline window. |

`/check` and `/related-cases` remain compatibility aliases. JSON POSTs require `Content-Length` and are limited to 512 KiB. The gateway also enforces its existing browser request size limit. When `AI_SERVICE_TOKEN` is configured, include `Authorization: Bearer <token>` on diagnostic requests. Supply `X-Request-ID` to trace a request across Express and Python. Validation errors identify invalid fields without returning submitted values.
