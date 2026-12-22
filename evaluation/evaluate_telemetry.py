import csv
import json
import platform
from pathlib import Path
import sys


sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "ai-service"))
from ml.telemetry import MODEL_VERSION, analyze_sample, simulate


def evaluate(labels, predictions):
    pairs = list(zip(labels, predictions, strict=True))
    tp = sum(label and prediction for label, prediction in pairs)
    fp = sum(not label and prediction for label, prediction in pairs)
    tn = sum(not label and not prediction for label, prediction in pairs)
    fn = sum(label and not prediction for label, prediction in pairs)
    return {
        "true_positive": tp, "false_positive": fp, "true_negative": tn, "false_negative": fn,
        "precision": tp / (tp + fp) if tp + fp else 0,
        "recall": tp / (tp + fn) if tp + fn else 0,
        "f1": 2 * tp / (2 * tp + fp + fn) if 2 * tp + fp + fn else 0,
    }


def main():
    seed = 42
    timeline = simulate(seed)
    history, test = timeline[:25], timeline[25:]
    labels = [sample["scenario"] != "normal" for sample in test]
    baseline = [sample["cpuPercent"] >= 80 or sample["bandwidthPercent"] >= 85 for sample in test]
    adaptive = [analyze_sample(history, sample)["anomalous"] for sample in test]
    metrics = {"fixed-threshold-v1": evaluate(labels, baseline), MODEL_VERSION: evaluate(labels, adaptive)}
    report = {
        "source": "simulated", "dataset_version": "netpulse-telemetry-sim-v1", "seed": seed,
        "history_samples": len(history), "test_samples": len(test), "score_threshold": 4,
        "environment": {"python": platform.python_version(), "architecture": platform.machine()},
        "metrics": metrics,
    }
    directory = Path(__file__).resolve().parent
    (directory / "results.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    with (directory / "model_comparison.csv").open("w", newline="", encoding="utf-8") as output:
        writer = csv.DictWriter(output, fieldnames=["model", "source", *next(iter(metrics.values()))])
        writer.writeheader()
        writer.writerows({"model": model, "source": "simulated", **result} for model, result in metrics.items())
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
