"""Compare the running RAG service against held-out troubleshooting questions."""
import json
import os
from pathlib import Path
from urllib.request import Request, urlopen


def evaluate(cases, mode):
    origin = os.getenv("AI_SERVICE_URL", "http://127.0.0.1:8000")
    headers = {"Content-Type": "application/json"}
    if token := os.getenv("AI_SERVICE_TOKEN"):
        headers["Authorization"] = f"Bearer {token}"
    ranks = []
    abstentions = []
    for case in cases:
        data = json.dumps({
            "owner": "public", "mode": mode, "question": case["question"], "history": case.get("history", []),
        }).encode()
        with urlopen(Request(f"{origin}/api/v1/rag/search", data, headers), timeout=30) as response:
            hits = list(dict.fromkeys(source["documentId"] for source in json.load(response)["sources"]))
        expected = case["expected"]
        if expected is None:
            abstentions.append(not hits)
        else:
            ranks.append(hits.index(expected) + 1 if expected in hits else 0)
    return {
        "recall_at_3": round(sum(bool(rank) for rank in ranks) / len(ranks), 3),
        "mrr_at_3": round(sum(1 / rank for rank in ranks if rank) / len(ranks), 3),
        "unrelated_abstentions": f"{sum(abstentions)}/{len(abstentions)}",
    }


if __name__ == "__main__":
    fixture = Path(os.getenv("RAG_EVAL_FIXTURE", Path(__file__).with_name("retrieval_cases.json")))
    cases = json.loads(fixture.read_text(encoding="utf-8"))
    print(json.dumps({mode: evaluate(cases, mode) for mode in ("semantic", "hybrid")}, indent=2))
