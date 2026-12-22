# Interview preparation

**Why keep Express and add FastAPI?** Express already serves React and owns database operations. Python gives the rules, retrieval and statistical tools a typed API. Compose service names let Express reach Python without exposing the Python port on the laptop.

**How does retrieval support a diagnosis?** TF-IDF encodes a case as a weighted vector of its words. Similar vectors give related case links. The current case is excluded, and the prompt keeps current evidence separate from related examples. Semantic embeddings and hybrid search would help when two incidents describe the same issue in different words.

**How does anomaly detection work?** It compares a new metric with the historical median and uses median absolute deviation to estimate ordinary variation. It flags significant increases and reports the affected metrics. The reproducible benchmark uses a chronological synthetic holdout.

**What happens when an optional service fails?** Python gives readiness and liveness separately. Express limits request time and can return a fallback diagnosis. A request ID links the gateway and Python logs. Redis lets repeat cases reuse recent results while revisions to the evidence produce different keys.

**How does the release work?** GitHub Actions builds and tests the standard stack and the full AI stack with isolated MongoDB and Redis. The AI checks cover PDF retrieval, hybrid ranking, LangGraph, anomaly and fault models, log classification, and LSTM/GRU forecasts. A successful run on `main` publishes the tested images to GHCR using the commit SHA as a tag. Pull those images and run them on a laptop with Docker Compose.
