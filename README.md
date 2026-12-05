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
- [Configure Groq](#configure-groq)
- [Use the application](#use-the-application)
- [Packet Tracer workflow](#packet-tracer-workflow)
- [API overview](#api-overview)
- [Data, caching, and persistence](#data-caching-and-persistence)
- [Build and checks](#build-and-checks)
- [Troubleshooting](#troubleshooting)
- [Known limitations and next steps](#known-limitations-and-next-steps)
- [Security notes](#security-notes)
- [Project provenance](#project-provenance)
- [License](#license)

## What it does

- **Practice Cases:** Explore 34 bundled Cisco networking scenarios, read the symptom and device evidence, and compare your reasoning with the expected fault.
- **Case Diagnosis:** Run deterministic Python rule checks against case evidence. When configured, Groq can produce a structured diagnosis grounded in those findings.
- **Live Troubleshooter:** Paste Cisco CLI output, syslog text, or a symptom. The app reports likely causes, evidence, networking concepts, suggested IOS commands, and verification steps.
- **Human Review:** Approve, correct, or reject a proposed diagnosis and save a review note for the case history.
- **Fix Approval Lab:** Practice reviewing and approving simulated remediations for isolated lab faults. The simulator is local to the application and never sends commands to a router.
- **Dashboard and Evaluation:** Review case and decision activity. These counts are not a validated measure of diagnostic accuracy.
- **Responsible AI views:** Inspect recorded review and audit activity and see whether a diagnosis used the AI path or an offline fallback.
- **Optional Redis cache:** Cache eligible case-analysis results when Redis is available; the app can run without Redis.

Supported manual log uploads are `.txt`, `.log`, `.cfg`, and `.out`. The application does not read Packet Tracer `.pkt` project files. For a Packet Tracer lab workflow, see [`docs/packet-tracer-lab.md`](docs/packet-tracer-lab.md).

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
| Deterministic analyzer | Python 3 rule checker |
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
   ├── Python deterministic rule checker
   ├── Groq API (optional; offline fallback is available)
   ├── MongoDB (reviews and application data)
   ├── Redis (optional cache)
   └── local JSON fallback for review/audit storage
```

The browser also includes bundled case data and limited client-side fallback behavior. In Docker Compose, the `app`, `mongo`, and `redis` services run on an internal Compose network. Only the web/API app is published to host port `3002` by default.

## Repository layout

```text
client/             React and TypeScript web application
server/             Express API, controllers, services, models, and routes
rule-engine/        Python deterministic diagnostics
prompts/            AI prompt material
data/               Bundled practice case data
docs/               Packet Tracer lab and final-year project guides
compose.yaml        App, MongoDB, and Redis services
Dockerfile          Container build for the app
```

## Run with Docker (recommended)

### Prerequisites

- Docker Desktop with Docker Compose enabled
- A Groq API key only if you want live AI responses; the app has a fallback mode without one

### Start

From the project root, create the Compose environment file and start the services:

```powershell
Copy-Item .env.example .env
# Edit .env and set GROQ_API_KEY if you want live Groq analysis.
docker compose up --build
```

Open [http://localhost:3002](http://localhost:3002). The default Compose configuration starts the app, MongoDB, and Redis. MongoDB, Redis, and fallback review data use named Docker volumes so they persist across ordinary container restarts.

Useful commands:

```bash
docker compose ps                 # service status
docker compose logs -f app        # app logs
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
- Python 3 available on `PATH`
- MongoDB and Redis are optional for local development; the server supports fallback behavior when they are unavailable

Install dependencies and prepare the server environment:

```bash
npm install
npm run install-all
```

Copy `.env.example` to `server/.env` for the backend's local environment. Set a Groq key there only if you want live AI responses. Then start both the API and client:

```bash
npm run dev
```

Open [http://localhost:3002](http://localhost:3002). The API listens on [http://localhost:5002](http://localhost:5002), and the Vite client proxies `/api` requests to it. You can also start each process in a separate terminal:

```bash
npm run dev:server
npm run dev:client
```

## Configure Groq

Set these values in the environment file used by your run mode:

```env
GROQ_API_KEY=your_groq_api_key
GROQ_MODEL=openai/gpt-oss-120b
```

- Docker Compose reads the project-root `.env` file.
- Local backend development reads `server/.env`.
- Keep real keys private. Never commit `.env` files or paste a key into an issue, screenshot, or public log.
- Without a key, the app can use deterministic or demo fallback analysis.
- A Groq error can also cause fallback. Check the diagnosis `mode` and app logs to distinguish the two paths.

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

Packet Tracer is used manually to create a topology and generate Cisco IOS command output. Save or copy relevant output as `.txt`, `.log`, `.cfg`, or `.out`, then submit that text to the Live Troubleshooter. `.pkt` files are binary Packet Tracer projects and are not automatically imported or parsed by this application. See [`docs/packet-tracer-lab.md`](docs/packet-tracer-lab.md) for a guided OSPF exercise.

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
- **Local JSON fallback** stores review/audit data under `server/data/runtime/` when MongoDB is unavailable. Docker Compose mounts a named volume for this directory.
- **Browser local storage** is used for selected client-side fallback behavior.
- Docker Compose uses named volumes for MongoDB, Redis, and fallback data. `docker compose down` preserves them; `docker compose down --volumes` removes them.

## Build and checks

Compile/type-check both the API and web client:

```bash
npm run build
```

The command builds the server with TypeScript and the client with TypeScript and Vite.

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

- No login, role-based access control, or multi-user tenant isolation.
- No live router/SSH/NETCONF connection and no command execution against network equipment.
- No automatic `.pkt` parsing; Packet Tracer output must be exported or copied as supported text.
- Diagnosis quality has not been measured against an independently labeled benchmark dataset. Dashboard/evaluation counts are activity summaries, not model-accuracy claims.
- Suggested next steps for a research-grade final-year submission include authentication and authorization, automated API/UI tests, a labeled networking dataset with precision/recall evaluation, model-output safety checks, and deployment hardening.

## Security notes

- Do not submit real credentials, API keys, passwords, or confidential network configurations to the AI endpoint.
- Keep `.env` out of version control. The repository `.gitignore` excludes it; use `.env.example` for non-secret configuration templates.
- The project has no authentication and is not intended to be exposed as a public network-management service. Add authentication, TLS, production database credentials, monitoring, and backups before any public deployment.
- Review generated commands manually. The human review workflow records decisions but does not make an unsafe command safe to run.

## Project provenance

This repository preserves attribution to the earlier NetSage AI baseline from which this working copy developed. Its recorded history includes earlier work by `ankurdotio` and later work by Prashant Uniyal, including the TypeScript migration, Redis layer, NetPulse rebrand and interface updates, offline-first diagnosis fallback, and troubleshooting/approval lab. See the upstream project's repository history for the full contribution record. This attribution is included to make the project's development history clear.

## License

This repository does not currently include a standalone `LICENSE` file. Check the upstream project's license and obtain permission before redistributing code if the applicable license is unclear.
