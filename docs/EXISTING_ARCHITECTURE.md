# Existing NetPulse AI architecture

## Applications and infrastructure

| Component | Baseline |
| --- | --- |
| Frontend | React, TypeScript, Vite, Tailwind, Recharts. Dashboard, cases, case details and reviews, live troubleshooting, simulator, responsible AI and evaluation. Some screens use browser fallbacks. |
| Backend | Express and TypeScript serve the frontend and `/api`. Express applies an origin allowlist, security headers, a 256 KB JSON body limit and an in-memory per-IP limiter. |
| Python service | FastAPI exposes health, deterministic checks and related-case retrieval on the Compose network. The CLI-compatible Python checker processes lab evidence. Related-case retrieval uses TF-IDF over bundled case symptoms, categories and concepts. |
| LLM | Express calls Groq when a key is configured and validates the structured output. Bundled diagnoses and local rules support demo mode. Case diagnosis and live troubleshooting each have their own provider call. |
| Deployment | Docker Compose runs the app, Python, MongoDB and Redis. Only the app publishes a loopback port. GitHub Actions builds both images, runs the Compose smoke test and publishes successful main builds to GHCR. |

## API and persistence

| Routes | Storage and behavior |
| --- | --- |
| `GET /api/cases`, `GET /api/cases/:id` | `Case` documents keyed by unique `caseId`, with bundled JSON for seeding and fallback. |
| `POST /api/cases/:id/diagnose`, `GET /api/cases/:id/diagnosis` | `Diagnosis` records store evidence, rules, related cases, output mode and model. In-memory fallback covers unavailable MongoDB. |
| `GET` and `POST /api/reviews`, `GET /api/audit` | `HumanReview` and `ResponsibleAILog` track review decisions. JSON-backed fallback preserves local review and audit records. |
| `GET /api/dashboard/stats`, `GET /api/evaluation` | Aggregate case, diagnosis and review activity. Counts measure activity rather than model quality. |
| `POST /api/troubleshoot` | Validates pasted logs and returns a deterministic or Groq diagnosis. |
| `GET /api/health` | Express health, MongoDB and Redis state, and configured AI mode. |
| `GET /health`, `POST /check`, `POST /related-cases` | Internal Python health, findings and up to three related lab examples. |

Redis caches rule findings for 30 minutes and eligible diagnoses for one hour. The initial keys identify cases by ID and can outlive a change in case evidence.

## Authentication and scope

The starting application is a single-user loopback demo. Reviews accept a display name. User accounts, sessions, route authorization and per-user record ownership are absent. CORS controls browser access to responses. The simulator changes browser state and real network devices stay outside the application workflow.

## Scenario inventory

| Cases | Scenarios |
| --- | --- |
| NS-001–NS-008 | Administrative shutdown, wrong gateway, VLAN assignment, trunk allowances, DHCP relay/scope, DNS ACL, NAT/PAT wildcard and missing static route. |
| NS-009–NS-016 | OSPF area, guest isolation, duplicate address, exhausted DHCP pool, next hop, native VLAN, NAT ACL and RADIUS failure. |
| NS-017–NS-024 | Web ACL, BGP authentication, STP root conflict, access/trunk mismatch, voice VLAN, flapping interface, firewall port and EIGRP AS mismatch. |
| NS-025–NS-034 | DHCP outage, DNS unreachable, IPsec lifetime mismatch, VTP propagation, port security, QoS marking, ACL return traffic, HSRP preemption, split-horizon DNS and a trunk configured as access. |

## Reuse and gaps

Reuse the Express gateway, database models, rule checker, related-case search, response parser and Compose smoke flow. The starter has no dedicated unit suite, no authenticated document or conversation storage, no model-training or evaluation pipeline and no operational telemetry. The Python client initially validates arrays at the top level only. Endpoints and UI labels currently describe a lab demo.

The pre-change Compose check passed for NS-001 against disposable MongoDB and Redis. It retrieved NS-002, confirmed the expected Python finding and read the persisted diagnosis. See `PROGRESS.md` for the command and subsequent checks.
