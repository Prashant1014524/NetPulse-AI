# Troubleshooting workflow

Troubleshooting Chat runs a LangGraph workflow in the Docker RAG profile. It selects diagnosis, telemetry or link verification from the question and evidence. Chat turns store the evidence, result and tool names. The authenticated chat supplies up to three earlier questions as follow-up context.

```mermaid
flowchart TD
    Input[Analyze intent] --> Observe[Parse logs, run rules or analyze supplied telemetry]
    Observe -->|Diagnosis| Search[Search owned PDFs and verified incidents]
    Search -->|Weak retrieval with extra context| Retry[Retry PDF retrieval once]
    Search --> Assess[Classify fault and assess evidence]
    Retry --> Assess
    Observe -->|Telemetry or verification| Assess
    Assess --> Respond[Recommend a check or request missing evidence]
    Respond -->|Verification| Verify[Compare before and after interface states]
```

The graph checkpoints a run in memory while Express executes its owner-scoped searches. The checkpoint is tied to the account and run ID and discarded at completion. A service restart clears pending runs. Chat history remains in MongoDB. Link verification reports the state supported by the supplied output. Human confirmation in Incidents is a separate action.

Try **Verify the fix** with `Interface Fa0/1 is administratively down, line protocol is down` in the lab log and `Interface Fa0/1 is up, line protocol is up` as the after-fix output. For telemetry, supply a JSON object with `history` and `sample`. Each reading needs an ISO timestamp and `cpuPercent`, `bandwidthPercent`, `latencyMs` and `packetLossPercent`. Supply at least 12 earlier readings in timestamp order. Anomaly detection uses the existing median/MAD baseline and the next-reading forecast uses the last observed bandwidth.

Run the Docker suite from the project directory.

```powershell
docker compose -p netpulse-rag-check -f docker-compose.yml -f .github/compose.ci.yaml -f compose.rag.yml up --build -d --wait --wait-timeout 300
Get-Content scripts/test-pdf-answers.mjs -Raw | docker compose -p netpulse-rag-check exec -T app node --input-type=module
```
