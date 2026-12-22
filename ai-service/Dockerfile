FROM python:3.13-slim-bookworm AS base
WORKDIR /app/ai-service
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1

COPY ai-service/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

FROM base AS runtime

COPY ai-service/main.py ai-service/config.py ai-service/schemas.py ./
COPY ai-service/tools/ ./tools/
COPY ai-service/embeddings/ ./embeddings/
COPY ai-service/rag/ ./rag/
COPY ai-service/ml/ ./ml/
COPY ai-service/agents/ ./agents/
COPY data/cases.json /app/data/cases.json
USER 10001:10001

EXPOSE 8000
CMD ["python", "-m", "uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000", "--no-access-log"]

FROM base AS rag
COPY ai-service/requirements-rag.txt .
RUN pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu torch==2.9.1+cpu \
    && pip install --no-cache-dir -r requirements-rag.txt
COPY ai-service/requirements-ml.txt .
RUN pip install --no-cache-dir -r requirements-ml.txt
ENV RAG_ENABLED=true HF_HOME=/app/rag-data/models HF_HUB_DISABLE_XET=1 TOKENIZERS_PARALLELISM=false OMP_NUM_THREADS=2 OPENBLAS_NUM_THREADS=1
RUN mkdir -p /app/rag-data && chown 10001:10001 /app/rag-data
COPY --from=runtime /app/ai-service /app/ai-service
COPY --from=runtime /app/data /app/data
RUN python -m ml.train_models --output /app/ml-artifacts
RUN python -m ml.traffic_forecast --output /app/phase5-artifacts
ENV ML_ARTIFACT_DIR=/app/ml-artifacts PHASE5_ARTIFACT_DIR=/app/phase5-artifacts
USER 10001:10001
EXPOSE 8000
CMD ["python", "-m", "uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000", "--no-access-log"]
