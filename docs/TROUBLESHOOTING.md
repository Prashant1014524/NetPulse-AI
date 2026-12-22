# Troubleshooting the local stack

| Symptom | What to inspect |
| --- | --- |
| The page does not open | Check `docker compose ps` and `docker compose logs app`. Open `http://localhost:3002` or the port configured with `NETPULSE_PORT`. |
| Related cases are missing | Check `docker compose logs ai-service` for a corpus load error. The Python `/ready` endpoint reports retrieval availability. |
| The Python API returns 401 | Verify that `AI_SERVICE_TOKEN` matches in Express and FastAPI. Restart both containers after changing their environment. |
| A diagnosis shows demo mode | Check `/api/health` for the configured provider, then check the app log using the request's `X-Request-ID`. Confirm the selected model and its credentials. |
| Monitoring is unavailable | Inspect the gateway and Python logs. The monitoring page depends on the Python simulation endpoint. |

Run `docker compose down` and then `docker compose up --build --detach --wait` to recreate the services while retaining the existing app data volumes.
