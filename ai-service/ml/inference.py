import json
import os
from functools import lru_cache
from pathlib import Path

from ml.features import features, profile
from ml.synthetic import BASELINE_LENGTH, DATASET, LABELS, session
from ml.telemetry import analyze_sample


@lru_cache(maxsize=1)
def models():
    import joblib

    # Load only artifacts produced by the image build.
    return joblib.load(Path(os.environ["ML_ARTIFACT_DIR"]) / "models.joblib")


def report():
    return json.loads((Path(os.environ["ML_ARTIFACT_DIR"]) / "evaluation.json").read_text(encoding="utf8"))


def predict(history, points, threshold=4.0):
    bundle = models()
    baseline = profile(history)
    rows = [features(baseline, point) for point in points]
    scores = {name: -model.score_samples(rows) for name, model in bundle["anomaly"].items()}
    classifier = bundle["classifiers"][bundle["selectedClassifier"]]
    probabilities = classifier.predict_proba(rows)
    selected = bundle["selectedAnomaly"]
    results = []
    for index, point in enumerate(points):
        statistical = analyze_sample(history, point, threshold)
        detectors = {name: {"anomalous": bool(values[index] >= bundle["thresholds"][name]), "score": float(values[index])}
                     for name, values in scores.items()}
        detectors[statistical["modelVersion"]] = {"anomalous": statistical["anomalous"], "score": statistical["score"]}
        distribution = {LABELS[int(label)]: float(probability)
                        for label, probability in zip(classifier.classes_, probabilities[index], strict=True)}
        category = max(distribution, key=distribution.get)
        results.append({
            **statistical,
            "anomalous": detectors[selected]["anomalous"],
            "score": detectors[selected]["score"],
            "modelVersion": selected,
            "detectors": detectors,
            "fault": {"category": category, "probability": distribution[category],
                      "modelVersion": bundle["selectedClassifier"], "trainingDataset": DATASET},
        })
    return results


def simulate_predictions(seed):
    readings = session(seed)
    history, points = readings[:BASELINE_LENGTH], readings[BASELINE_LENGTH:]
    return [{**point, **result} for point, result in zip(points, predict(history, points), strict=True)]
