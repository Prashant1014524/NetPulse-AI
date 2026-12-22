# Local deployment and CI

Run `docker compose up --build --detach --wait` at the repository root. Open `http://localhost:3002` and run case NS-001. Use `docker compose logs -f app ai-service` for request traces. `docker compose down` stops the stack and retains the database volumes.

| Configuration | Purpose |
| --- | --- |
| `AI_SERVICE_TOKEN` | Shared credential for Express and Python. Compose passes the same value to both services. Keep real values in local environment configuration. |
| `AI_SERVICE_TIMEOUT_MS` | Gateway deadline for calls to Python, including a single retry for HTTP 502, 503 or 504. Defaults to 10 seconds. |
| `AI_CORS_ORIGINS` | Comma-separated browser origins for the Python API if direct browser access is needed. Empty by default. |
| `LLM_PROVIDER` and `LLM_MODEL` | Server-side provider and model selection. Providers use the corresponding key, and local Ollama uses `OLLAMA_BASE_URL`. `LLM_PROVIDER=demo` selects the offline path. |

GitHub Actions tests the standard and full AI Docker Compose stacks. The AI job summary lists checks for all five phases, and the test artifact includes benchmark reports. After both stacks pass on `main`, a separate job publishes the app, standard Python service and full AI Python service to GHCR. The local release runs without AWS or model API credentials. See the [README](../README.md#github-actions-and-container-releases) for the image commands.
