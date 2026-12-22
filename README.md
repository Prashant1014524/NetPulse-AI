# NetPulse AI

**Evidence-based network diagnostics and incident intelligence for Cisco learning labs.**

NetPulse AI helps a student or network engineer investigate Cisco IOS command output, understand likely causes, and review suggested diagnostic or remediation commands. It combines deterministic networking rules with an optional Groq language-model response. A human remains responsible for checking every recommendation.

> **Safety and scope:** NetPulse AI is an educational diagnostics and simulation project. It does not connect to routers, execute CLI commands, parse Packet Tracer `.pkt` files, or deploy configuration changes. The Fix Approval Lab changes only simulated in-browser state. Do not paste secrets or sensitive production logs into the app.

## Contents

- [What it does](#what-it-does)
- [How a diagnosis works](#how-a-diagnosis-works)
- [Technology stack](#technology-stack)
- [Architecture](#architecture)
- [Repository layout](#repository-layout)
- [Run with Docker](#run-with-docker-recommended)
- [Run locally without Docker](#run-locally-without-docker)
- [Configure an LLM provider](#configure-an-llm-provider)
- [Use the application](#use-the-application)
- [Packet Tracer workflow](#packet-tracer-workflow)
- [API overview](#api-overview)
- [Data, caching, and persistence](#data-caching-and-persistence)
- [Build and checks](#build-and-checks)
- [GitHub Actions and container releases](#github-actions-and-container-releases)
- [Troubleshooting](#troubleshooting)
- [Known limitations and next steps](#known-limitations-and-next-steps)
- [Security notes](#security-notes)
- [Project provenance](#project-provenance)
- [License](#license)

## What it does

- **Practice Cases:** Explore 34 bundled Cisco networking scenarios, read the symptom and device evidence, and compare your reasoning with the expected fault.
- **Case Diagnosis:** Run deterministic Python rule checks against case evidence. When configured, Groq can produce a structured diagnosis grounded in those findings.
- **Related Lab Cases:** Search the bundled case library by symptom and category. Each diagnosis shows up to three links to related lab cases. Groq can use those examples as context when configured.
- **Live Troubleshooter:** Paste Cisco CLI output, syslog text, or a symptom. The app reports likely causes, evidence, networking concepts, suggested IOS commands, and verification steps.
- **Human Review:** Approve, correct, or reject a proposed diagnosis and save a review note for the case history.
- **Fix Approval Lab:** Practice reviewing and approving simulated remediations for isolated lab faults. The simulator is local to the application and never sends commands to a router.
- **Dashboard and Evaluation:** Review case and decision activity. These counts are not a validated measure of diagnostic accuracy.
- **Network Monitoring:** Generate simulated telemetry, chart CPU and bandwidth, and inspect detected anomalies with latency and packet loss.
- **Knowledge Base:** Upload private TXT, Markdown or JSON documents up to 60 KB, or text-based PDFs up to 180 KB and 30 pages. Ask a question to retrieve matching passages. PDF sources open the extracted text of the cited page. Select **Generate with AI** to send only the question and matching excerpts to the configured provider for a cited answer.
- **Troubleshooting Chat:** Start a private conversation and ask about your PDFs. The chat uses up to three recent questions for follow-ups and opens cited pages by number. AI generation is optional. Saved chats retain the excerpts they used until you delete the conversation.
- **Hybrid diagnosis:** Paste optional lab logs into chat to run the Python rule checker. The chat shows current rule findings, cited PDF evidence, and your own similar verified incidents as separate evidence. Optional AI answers remain tied to PDF sources.
- **Incidents:** Create or open a private incident from a chat. Track its status and timeline, request AI-suggested verification checks with source citations, and record a human-verified resolution.
- **Responsible AI views:** Inspect recorded review and audit activity and see whether a diagnosis used the AI path or an offline fallback.
- **Optional Redis cache:** Cache eligible case-analysis results when Redis is available; the app can run without Redis.

Supported manual log uploads are `.txt`, `.log`, `.cfg`, and `.out`. Export Cisco command output as text when working from a Packet Tracer lab.

## How a diagnosis works

1. The user selects a practice case or submits CLI output and a symptom.
2. The API validates the request and runs available deterministic checks.
3. If `GROQ_API_KEY` is configured, the API sends the relevant evidence and rule findings to the selected Groq model and validates its structured response.
4. If AI is not configured or its request fails, the app returns its offline/demo analysis where available.
5. The result shows its mode. A live model response and a deterministic/demo fallback are distinguishable in the result.
6. The user reviews the evidence and commands. Any case review is recorded through the app's review workflow.

The health endpoint's `aiMode` field indicates configuration. To confirm that a particular request was answered by Groq, inspect that diagnosis result's `mode` field (or the application logs); a configured key alone does not prove a request succeeded.

## Technology stack

| Area | Technology |
| --- | --- |
| Web client | React 18, TypeScript, Vite, Tailwind CSS, Recharts, Lucide React, Axios |
| API | Node.js 22+, Express, TypeScript, Mongoose |
| Deterministic analyzer | Python 3.13, FastAPI, Uvicorn |
| AI provider | Optional Groq API; model is selected with `GROQ_MODEL` |
| Persistent database | MongoDB |
| Optional cache | Redis |
| Local development and packaging | npm, Docker, Docker Compose |

## Architecture

```text
React + Vite browser application
          │ /api requests
          ▼
Express + TypeScript API
   ├── POST /check → Python rule checker (FastAPI)
   ├── Groq API (optional; offline fallback is available)
   ├── MongoDB (reviews and application data)
   └── Redis (optional cache)
```

The `app` container serves the built React frontend and Express API on `127.0.0.1:3002`. The Python API, MongoDB, and Redis communicate over the Compose network. For a bundled case diagnosis, Express sends the case evidence to Python and adds the returned findings to the result. If the checker is unavailable, Express logs the error and can continue with cached findings or the diagnosis fallback.

## Repository layout

```text
frontend/           React and TypeScript web application
backend/            Express API, controllers, routes, middleware, and models
ai-service/
  main.py           FastAPI entry point
  tools/checker.py  Existing deterministic rule checker
  requirements.txt  Python dependencies
prompts/            AI prompt material
data/               Bundled practice case data
docker-compose.yml  App, Python checker, MongoDB, and Redis
Dockerfile          Container build for the app
.github/workflows/  CI and delivery to GitHub Container Registry
```

The `rag/` module ranks bundled cases by TF-IDF cosine similarity using sparse vectors from `embeddings/`. The other case's symptom and concept are returned as references. The current case is excluded from retrieval. Related cases are available in demo mode, and Groq receives them as background when enabled. The `agents/` and `ml/` directories are reserved for future components.

## Run with Docker (recommended)

### Prerequisites

- Docker Desktop with Docker Compose enabled
- Optional provider credentials for hosted model responses. Demo mode runs locally.

### Start

From the project root, start the services:

```powershell
docker compose up --build --detach --wait
```

Open [http://localhost:3002](http://localhost:3002) and choose **Create an account**. Use a password of at least 12 characters. Choose **Incident Cases**, open **NS-001**, and run a diagnosis. Look for `INTERFACE_ADMIN_DOWN` in the rule findings. MongoDB and Redis persist in named Docker volumes.

Useful commands:

```bash
docker compose ps                 # service status
docker compose logs -f app ai-service
docker compose restart app        # restart the app service
docker compose down               # stop services; keep named volumes
docker compose down --volumes     # stop services and DELETE persisted volumes
```

Changing values in the root `.env` file requires recreating the app container:

```bash
docker compose up -d --force-recreate app
```

## Run locally without Docker

### Prerequisites

- Node.js `22.12` or later (see `.nvmrc`)
- Python 3.13 available on `PATH`
- MongoDB and Redis are optional for local development; the server supports fallback behavior when they are unavailable

Install dependencies and prepare the server environment:

```bash
npm install
npm run install-all
```

Copy `.env.example` to `backend/.env`. In a separate PowerShell terminal, start the Python API from the repository root:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r ai-service/requirements.txt
.\.venv\Scripts\python.exe -m uvicorn --app-dir ai-service main:app
```

Start the Node.js API and React frontend:

```bash
npm run dev
```

Open [http://localhost:3002](http://localhost:3002). The API listens on [http://localhost:5002](http://localhost:5002), and the Vite client proxies `/api` requests to it. You can also start each process in a separate terminal:

```bash
npm run dev:server
npm run dev:client
```

## Configure an LLM provider

Set these values in the environment file used by your run mode:

```env
GROQ_API_KEY=your_groq_api_key
GROQ_MODEL=openai/gpt-oss-120b
```

- Docker Compose reads the project-root `.env` file.
- Local backend development reads `backend/.env`.
- Keep real keys private. Never commit `.env` files or paste a key into an issue, screenshot, or public log.
- Without a key, the app can use deterministic or demo fallback analysis.
- A Groq error can also cause fallback. Check the diagnosis `mode` and app logs to distinguish the two paths.

Set `LLM_PROVIDER=demo` to use offline mode. `groq` is the default and keeps using `GROQ_API_KEY` and `GROQ_MODEL`. For `openai` or `gemini`, set `LLM_MODEL` and the matching `OPENAI_API_KEY` or `GEMINI_API_KEY`. For `ollama`, set `LLM_MODEL` to an installed local model and configure `OLLAMA_BASE_URL` when Ollama runs on another host. Choose a model that supports JSON responses. The backend masks common credential formats before sending evidence, and private production data should stay out of the lab.

See the [current architecture](docs/ARCHITECTURE.md), [API reference](docs/API_REFERENCE.md), [deployment guide](docs/DEPLOYMENT.md) and [implementation progress](docs/PROGRESS.md) for the service setup and verification status.

### Monitoring and evaluation

Open **Network Monitoring** and select **Generate simulation** to request a new seeded run. The monitoring page uses data generated by the Python service. Run `python evaluation/evaluate_telemetry.py` to repeat the baseline comparison in the [evaluation report](docs/EVALUATION_REPORT.md).

![Simulated network monitoring with CPU and bandwidth charts](docs/screenshots/network-monitoring.png)

![Related lab cases retrieved for NS-001](docs/screenshots/related-lab-cases.png)

### Hybrid RAG

Start the CPU RAG profile with `docker compose -f docker-compose.yml -f compose.rag.yml up --build --detach --wait --wait-timeout 300`. The first startup downloads the MiniLM embedding model and cross-encoder, then indexes the bundled lab cases. The profile stores vectors and model files in the local `rag-data` volume. Use **Knowledge Base** to upload documents, ask a question and optionally generate a cited answer with your configured Groq or other model provider.

Search combines BM25 and dense Qdrant results with reciprocal rank fusion. A local cross-encoder reranks the candidates. Troubleshooting follow-ups can use recent questions from the same chat, and retrieval tries at most one revised search when it lacks relevant results.

Troubleshooting Chat also runs the [LangGraph workflow](docs/LANGGRAPH_WORKFLOW.md) for lab logs, private references, supplied telemetry and before-and-after link verification.

The RAG image trains [telemetry models](docs/ML_PIPELINE.md) during the build. Open **Network Monitoring** to compare anomaly detectors and see predicted fault categories with the synthetic test scores.

Use **Run synthetic example** on the Monitoring page to compare five-minute LSTM, GRU and last-reading forecasts. Troubleshooting Chat can classify pasted lab logs and forecast from your own one-minute telemetry readings.

Run the held-out semantic versus hybrid comparison against the running Python service from PowerShell.

```powershell
docker compose cp evaluation/retrieval_cases.json ai-service:/tmp/retrieval_cases.json
Get-Content evaluation/evaluate_retrieval.py -Raw | docker compose exec -T -e RAG_EVAL_FIXTURE=/tmp/retrieval_cases.json ai-service python -
```

The API health endpoint is available at `http://localhost:3002/api/health` in Docker Compose and `http://localhost:5002/api/health` in local development.

## Use the application

### Practice a bundled case

1. Open **Incident Cases** and select a case.
2. Read the symptoms and supplied device evidence before revealing the expected fault.
3. Run a diagnosis if available.
4. Review the rule findings, evidence, and suggested commands.
5. Record an **Approve**, **Correct**, or **Reject** decision with a short note.

### Analyze a Cisco log

1. Open **Live Troubleshooter**.
2. Choose a quick preset or paste sanitized Cisco IOS output/syslog and describe the symptom.
3. Select **Analyze**.
4. Review the diagnosis mode, confidence, root cause, evidence, suggested commands, and verification commands.
5. Treat every command as a proposal. Verify it against the actual topology and vendor documentation before using it anywhere.

### Demonstrate supervised remediation

Open **Fix Approval Lab**, choose a simulated scenario, inspect the proposed change, and approve it in the lab. This updates only the simulator's state; it is not a router connection or real command execution.

## Packet Tracer workflow

Create a topology in Packet Tracer, then save Cisco IOS command output as `.txt`, `.log`, `.cfg`, or `.out` and submit it to the Live Troubleshooter.

## API overview

The web client uses the Express API under `/api`:

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Service, database, cache, and AI configuration status |
| `GET` | `/api/cases` | List practice cases |
| `GET` | `/api/cases/:id` | Read a case |
| `POST` | `/api/cases/:id/diagnose` | Diagnose a bundled case |
| `GET` | `/api/cases/:id/diagnosis` | Read a stored diagnosis when available |
| `POST` | `/api/troubleshoot` | Analyze submitted log text and optional symptom |
| `GET`, `POST` | `/api/reviews` | Read or submit engineer reviews |
| `GET` | `/api/dashboard/stats` | Read dashboard counts |
| `GET` | `/api/evaluation` | Read evaluation summary data |
| `GET` | `/api/audit` | Read review/audit history |

## Data, caching, and persistence

- **MongoDB** stores server-side application records when it is connected.
- **Redis** is an optional cache and is not the primary database.
- **Account-owned records** include diagnoses, reviews and audit entries. Dashboard and evaluation totals use the signed-in account's records. Private records require MongoDB. Existing records with no owner and old browser review data are excluded from account views and remain available for an explicit migration.
- **Browser local storage** is used for selected client-side fallback behavior.
- Docker Compose uses named volumes for MongoDB, Redis, and fallback data. `docker compose down` preserves them; `docker compose down --volumes` removes them.

## Build and checks

Compile/type-check both the API and web client:

```bash
npm run build
```

The command builds the server with TypeScript and the client with TypeScript and Vite.

## GitHub Actions and container releases

On pull requests to `main` and on runs for `main`, GitHub Actions audits Node.js dependencies and tests two isolated Docker Compose stacks. The standard stack checks the app, API contracts, ownership and PDF workflows. The AI stack checks all five phases and records the retrieval, telemetry and forecast benchmarks.

A successful push or manual run on `main` publishes the tested app, standard Python service and full AI Python service to GitHub Container Registry (GHCR). All three images share the commit SHA tag. The pipeline uses GitHub's built-in token and the integration tests use a local mock for generated answers. AWS and paid model credentials are unnecessary.

Run the same checks locally from Git Bash.

```bash
bash scripts/test-compose-ci.sh base
bash scripts/test-compose-ci.sh ai
```

To run a published version, replace `<commit-sha>` with the full SHA from the GitHub Actions run. For private packages, sign Docker in to GHCR with an account and token that can read the packages. [GitHub Container Registry authentication](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry#authenticating-to-the-container-registry)

```powershell
$tag = 'sha-<commit-sha>'
$env:NETPULSE_APP_IMAGE = "ghcr.io/prashant1014524/netpulse-ai-app:$tag"
$env:NETPULSE_RAG_IMAGE = "ghcr.io/prashant1014524/netpulse-ai-ai-service-rag:$tag"
docker compose -f docker-compose.yml -f compose.rag.yml pull app ai-service
docker compose -f docker-compose.yml -f compose.rag.yml up --no-build --detach --wait --wait-timeout 300
```

For the interview, show the passing pull-request checks and the `netpulse-ci-results` artifact on the [Actions run](https://github.com/Prashant1014524/NetPulse-AI/actions). Open the publish job on `main` to show the SHA-tagged images. Pull that version, ask a question about an uploaded PDF, and run the synthetic forecast from **Network Monitoring**.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Page does not open | Confirm Docker Compose is up, then check `docker compose ps` and `docker compose logs -f app`. For local development, confirm both npm dev processes are running. |
| API health is unavailable | Check the app logs and confirm port `3002` (Compose) or `5002` (local API) is free. |
| `aiMode` shows demo or a diagnosis uses fallback | Confirm the correct `.env` file has `GROQ_API_KEY`, recreate/restart the app, and inspect logs for Groq errors. Check the result's `mode` to know which path answered. |
| MongoDB is disconnected | In Compose, check `docker compose ps mongo` and the MongoDB service logs. Local mode needs a reachable MongoDB URI if persistence is desired. |
| Redis is unavailable | The app can continue without Redis; check `REDIS_URL` only if you want caching. |
| Port already in use | Stop the other service using that port or adjust the Compose/Vite/server port configuration. |

## Known limitations and next steps

- Self-service local accounts have the same role. Public registration controls, email verification and password recovery are future work.
- No live router/SSH/NETCONF connection and no command execution against network equipment.
- No automatic `.pkt` parsing; Packet Tracer output must be exported or copied as supported text.
- Diagnosis quality has not been measured against an independently labeled benchmark dataset. Dashboard/evaluation counts are activity summaries, not model-accuracy claims.
- Suggested next steps for a research-grade final-year submission include authentication and authorization, automated API/UI tests, a labeled networking dataset with precision/recall evaluation, model-output safety checks, and deployment hardening.

## Security notes

- Do not submit real credentials, API keys, passwords, or confidential network configurations to the AI endpoint.
- Keep `.env` out of version control. The repository `.gitignore` excludes it; use `.env.example` for non-secret configuration templates.
- The default deployment binds to localhost. For an HTTPS deployment enable `SESSION_COOKIE_SECURE=true`. Configure production database credentials and restrict registration before public access.
- Review generated commands manually. The human review workflow records decisions but does not make an unsafe command safe to run.

## Project provenance

This repository preserves attribution to the earlier NetSage AI baseline from which this working copy developed. Its recorded history includes earlier work by `ankurdotio` and later work by Prashant Uniyal, including the TypeScript migration, Redis layer, NetPulse rebrand and interface updates, offline-first diagnosis fallback, and troubleshooting/approval lab. See the upstream project's repository history for the full contribution record. This attribution is included to make the project's development history clear.

## License

This repository does not currently include a standalone `LICENSE` file. Check the upstream project's license and obtain permission before redistributing code if the applicable license is unclear.
