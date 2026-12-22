import argparse
import json
from pathlib import Path

import joblib
import numpy as np
from sklearn.ensemble import IsolationForest, RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, average_precision_score, confusion_matrix, f1_score, precision_score, recall_score
from sklearn.neighbors import LocalOutlierFactor
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from xgboost import XGBClassifier

from ml.features import features, profile
from ml.synthetic import BASELINE_LENGTH, DATASET, LABELS, TEST_SEEDS, TRAIN_SEEDS, VALIDATION_SEEDS, session
from ml.telemetry import MODEL_VERSION, analyze_sample


def dataset(seeds):
    rows, labels, baseline_scores = [], [], []
    for seed in seeds:
        points = session(seed)
        history = points[:BASELINE_LENGTH]
        baseline = profile(history)
        for point in points[BASELINE_LENGTH:]:
            rows.append(features(baseline, point))
            labels.append(LABELS.index(point["scenario"]))
            baseline_scores.append(analyze_sample(history, point)["score"])
    return np.asarray(rows), np.asarray(labels), np.asarray(baseline_scores)


def anomaly_metrics(labels, scores, threshold):
    predicted = scores >= threshold
    return {
        "f1": f1_score(labels, predicted, zero_division=0),
        "precision": precision_score(labels, predicted, zero_division=0),
        "recall": recall_score(labels, predicted, zero_division=0),
        "averagePrecision": average_precision_score(labels, scores),
        "threshold": float(threshold),
    }


def main(output):
    train_x, train_y, _ = dataset(TRAIN_SEEDS)
    validation_x, validation_y, _ = dataset(VALIDATION_SEEDS)
    test_x, test_y, test_baseline = dataset(TEST_SEEDS)
    anomalies = {
        "isolation-forest": IsolationForest(n_estimators=100, random_state=42, n_jobs=1),
        "local-outlier-factor": make_pipeline(StandardScaler(), LocalOutlierFactor(novelty=True, n_neighbors=30)),
    }
    classifiers = {
        "logistic-regression": make_pipeline(StandardScaler(), LogisticRegression(max_iter=500, random_state=42)),
        "random-forest": RandomForestClassifier(n_estimators=120, max_depth=8, min_samples_leaf=4, random_state=42, n_jobs=1),
        "xgboost": XGBClassifier(n_estimators=100, max_depth=4, learning_rate=.1, tree_method="hist", random_state=42, n_jobs=1),
    }
    anomaly_eval = {MODEL_VERSION: {"test": anomaly_metrics(test_y != 0, test_baseline, 4.0)}}
    thresholds = {}
    for name, model in anomalies.items():
        model.fit(train_x[train_y == 0])
        validation_scores = -model.score_samples(validation_x)
        candidates = np.quantile(validation_scores, np.linspace(.35, .99, 65))
        threshold = max(candidates, key=lambda t: f1_score(validation_y != 0, validation_scores >= t))
        thresholds[name] = float(threshold)
        anomaly_eval[name] = {
            "validationF1": f1_score(validation_y != 0, validation_scores >= threshold),
            "test": anomaly_metrics(test_y != 0, -model.score_samples(test_x), threshold),
        }
    classification_eval = {}
    for name, model in classifiers.items():
        model.fit(train_x, train_y)
        predicted = model.predict(test_x)
        classification_eval[name] = {
            "validationMacroF1": f1_score(validation_y, model.predict(validation_x), average="macro"),
            "test": {
                "macroF1": f1_score(test_y, predicted, average="macro"),
                "accuracy": accuracy_score(test_y, predicted),
                "confusionMatrix": confusion_matrix(test_y, predicted, labels=range(len(LABELS))).tolist(),
            },
        }
    selected_anomaly = max(anomalies, key=lambda name: anomaly_eval[name]["validationF1"])
    selected_classifier = max(classifiers, key=lambda name: classification_eval[name]["validationMacroF1"])
    report = {
        "dataset": DATASET, "source": "synthetic", "labels": LABELS,
        "samples": {"train": len(train_y), "validation": len(validation_y), "test": len(test_y)},
        "selectedAnomaly": selected_anomaly, "selectedClassifier": selected_classifier,
        "anomaly": anomaly_eval, "classification": classification_eval,
    }
    output.mkdir(parents=True, exist_ok=True)
    joblib.dump({
        "anomaly": anomalies, "thresholds": thresholds, "classifiers": classifiers,
        "selectedAnomaly": selected_anomaly, "selectedClassifier": selected_classifier,
    }, output / "models.joblib", compress=3)
    (output / "evaluation.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Train and evaluate models using disjoint synthetic device sessions")
    parser.add_argument("--output", type=Path, required=True)
    main(parser.parse_args().output)
