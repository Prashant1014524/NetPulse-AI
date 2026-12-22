# Current application architecture

```mermaid
flowchart LR
    Browser[React browser client] --> Gateway[Express gateway]
    Gateway --> Mongo[(MongoDB)]
    Gateway --> Redis[(Redis)]
    Gateway -->|Internal HTTP and request ID| Python[FastAPI]
    Python --> Rules[Deterministic checker]
    Python --> Retrieval[Bundled case retrieval]
    Gateway --> Model[Selected optional LLM]
```

Express owns the UI API, persistence and fallback. FastAPI owns local rule execution and case retrieval. Requests share a bounded correlation ID. A shared service token can protect diagnostic routes inside the Compose network. The browser uses the Express port and the Python port stays inside Compose.

On an uncached diagnosis, Express requests rules and references concurrently. A missing Python response can degrade that part of the result while Express continues. The optional model receives the current evidence and related examples as separate fields. MongoDB stores the resulting diagnosis and keeps lab reviews and audit history. Redis caches by evidence revision so updates to a case do not reuse a previous diagnosis.
