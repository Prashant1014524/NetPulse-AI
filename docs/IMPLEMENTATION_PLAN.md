# Implementation plan

1. Establish the working baseline and strengthen the FastAPI service contract. Keep the existing React, Express and database paths. Verify correlation IDs, health and readiness, request validation, internal authentication and fallback with the existing Compose flow.
2. Add user identity and resource ownership before accepting private documents, conversations or incidents. Test that one user cannot read or change another user's records. Build the offline document retrieval path and source-based answers before enabling optional model providers and semantic retrieval.
3. Add labelled simulated telemetry, statistical baselines and repeatable evaluation. Separate training from inference. Add candidate classifiers and forecasting models behind optional profiles, and compare them with simple baselines before selecting any model.
4. Combine rules, evidence and retrieval into a bounded workflow over supplied lab inputs. Add user-confirmed verification, incident state and conversation resumption after the API and storage contracts are stable.
5. Build the dashboard and operations screens from working APIs. Add model, retrieval and latency evaluation with measured results. Add optional monitoring infrastructure and update deployment and interview documentation as each feature is tested.

Default development uses Docker Compose on a laptop. Existing cloud deployment drafts are outside the active CI path. `PROGRESS.md` records the status of each requested phase and identifies work that depends on data or credentials.
