# Telemetry models

`POST /api/v1/anomalies/detect` accepts at least 12 preceding samples and one new sample. Each sample has a timezone-aware timestamp, CPU and bandwidth percentages, latency in milliseconds and packet loss percentage. The service rejects invalid ranges and out-of-order history.

For each metric, the detector measures how far a new value exceeds the historical median. It uses median absolute deviation to estimate usual variation. A per-metric minimum scale handles flat sensors. The default threshold is four scaled deviations. The response identifies the metrics that crossed the threshold and their observed and baseline values. A flag identifies a deviation and is evidence to investigate.

The fixed-threshold and median-based baselines can be evaluated with `python evaluation/evaluate_telemetry.py`. The simulator uses a repeatable seed and labels its normal, congestion and CPU-spike samples. The first 25 samples establish the normal baseline. Only later samples contribute to the test metrics. No training dependencies or model downloads are needed for this baseline.

## Learned models in the RAG profile

The Docker build fits Isolation Forest and novelty-mode Local Outlier Factor on normal readings. Logistic regression, random forest and XGBoost predict normal behavior, congestion, a CPU spike or packet loss. Each input uses the reading's deviations from the preceding baseline for CPU, bandwidth, latency and packet loss.

The split holds out entire synthetic device sessions. Training uses 2,280 readings, validation uses 760, and testing uses 760. Validation selects the learned detectors' thresholds and the default models. The build saves the fitted estimators and the independent test report in `/app/ml-artifacts`.

| Task | Model | Test score |
| --- | --- | ---: |
| Anomaly detection | Median/MAD baseline | 0.987 F1 |
| Anomaly detection | Local Outlier Factor (default learned detector) | 0.975 F1 |
| Anomaly detection | Isolation Forest | 0.942 F1 |
| Fault classification | Logistic regression (active) | 0.987 macro F1 |
| Fault classification | Random forest | 0.982 macro F1 |
| Fault classification | XGBoost | 0.986 macro F1 |

These scores describe the simulator's generated patterns. Real-network accuracy is unmeasured. The Monitoring page shows simulator labels alongside model predictions. Troubleshooting Chat runs the same inference on supplied telemetry and displays model probabilities as estimates.

```powershell
docker compose -f docker-compose.yml -f compose.rag.yml up --build -d --wait --wait-timeout 300
docker compose exec -T ai-service cat /app/ml-artifacts/evaluation.json
docker compose exec -T ai-service python -m ml.train_models --output /tmp/ml-retrain
```

The [Docker integration suite](LANGGRAPH_WORKFLOW.md) also checks normal and CPU-spike inference, monitoring responses, and predictions returned by the graph.

## Log classification and traffic forecasting

Troubleshooting Chat classifies up to eight nonblank lines using regex, TF-IDF with logistic regression, and MiniLM embeddings with logistic regression. The RAG image builds the TF-IDF model, and the AI service fits the small MiniLM classification head with its existing embedding model at startup. The log benchmark uses 36 training, 12 validation and 18 held-out hand-written lab examples. Test macro F1 was 1.000 for regex, 0.767 for TF-IDF and 0.967 for MiniLM. TF-IDF is the highlighted learned classifier based on validation macro F1. DistilBERT fine-tuning requires a larger labelled log corpus.

The LSTM and GRU use 24 consecutive one-minute bandwidth readings to predict the next five. Training uses sliding windows, chronological train/validation/test segments, training-only normalization and validation early stopping. The Docker image stores both best validation checkpoints. With fewer than 24 readings or a gap in the latest window, the app gives the last-reading baseline and explains the input requirement.

| Forecast | Test MAE | Test RMSE |
| --- | ---: | ---: |
| Last reading | 3.68 | 4.76 |
| LSTM | 4.39 | 5.48 |
| GRU | 4.52 | 5.72 |

Errors are in bandwidth percentage points across five horizons and 572 held-out synthetic windows. In **Network Monitoring**, choose **Run synthetic example** to see all three forecasts. In **Troubleshooting Chat**, ask for a forecast and provide a telemetry sample plus at least 23 earlier one-minute readings.

```powershell
docker compose exec -T ai-service cat /app/phase5-artifacts/forecast.json
docker compose exec -T ai-service python -m ml.traffic_forecast --output /tmp/phase5-retrain
```
