# Evaluation report

## Simulated telemetry

Run `python evaluation/evaluate_telemetry.py` from the repository root. This produces `evaluation/results.json` and `evaluation/model_comparison.csv`.

The recorded run used generator seed 42 and Python 3.14.6 on AMD64. The first 25 normal samples establish the baseline. The next 95 samples contain 24 seeded anomaly events. The simulator injects relatively large signals and clean labels, so the measured results describe this scenario only.

| Detector | Detected / labelled anomalies | False positives | Precision | Recall | F1 |
| --- | --- | --- | --- | --- | --- |
| Fixed thresholds | 12 / 24 | 0 | 1.00 | 0.50 | 0.67 |
| Median and MAD | 24 / 24 | 0 | 1.00 | 1.00 | 1.00 |

The static rule flags CPU at 80% or bandwidth at 85%. The median/MAD detector also measures latency and packet loss against historical noise. This comparison uses different feature sets. It measures the full detection rules and does not isolate the effect of the statistic itself. Real telemetry, independent incident labels, variation in workload and subtler anomalies are needed before comparing production performance.

Retrieval relevance, provider answer quality, forecasting, agent workflows and service latency benchmarks are pending.
