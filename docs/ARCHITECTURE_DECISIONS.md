# Architecture decisions

## Keep Express as the application gateway

Express already owns browser routes, MongoDB writes, review records and browser-facing fallback behavior. FastAPI owns Python rules and retrieval. This avoids duplicating application authorization and persistence across two services. Use internal JSON endpoints and version contracts as new capabilities are introduced.

## Separate liveness from retrieval readiness

Liveness describes whether the Python process can respond. Readiness also checks that the case corpus initialized. The Compose app can still start when optional retrieval is unavailable, and Express can continue a diagnosis when the Python service fails.

## Treat the lab corpus as reference material

Similarity matches supply background and links. They do not establish the cause of a new incident. A future evaluation set must hold out the test cases and answers from retrieval. Compare lightweight retrieval and model baselines before incurring the cost of a larger model or vector database.

## Establish identity before private ingestion

Shared bundled examples can be queried by the loopback demo. Private uploaded documents, chat history and verified incidents require an authenticated owner and scoped storage and retrieval. A user-supplied reviewer label is insufficient as an identity boundary.
