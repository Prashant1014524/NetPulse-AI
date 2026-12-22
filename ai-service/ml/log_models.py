import re
from functools import lru_cache
from pathlib import Path
import os

import joblib
import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, f1_score
from sklearn.pipeline import make_pipeline

from ml.log_samples import DATASET, EXAMPLES, split


PATTERNS = {
    "dhcp": r"\bdhcp(?:d|discover|offer|request)?\b|\blease(?:s| database)?\b",
    "authentication": r"\b(?:radius|tacacs|dot1x|802\.1x|eap|authentication)\b",
    "routing": r"\b(?:ospf|bgp|eigrp|routing|next[- ]hop|route withdrawn)\b",
    "vlan": r"\b(?:vlan|vtp|802\.1q|native_vlan_mismatch)\b",
    "link": r"%link-|%lineproto-|\b(?:carrier|line protocol|link state|loss of signal)\b",
    "normal": r"\b(?:backup|inventory scan|synchronized|saved|completed successfully)\b",
}
SIGNATURES = [(label, re.compile(pattern, re.I)) for label, pattern in PATTERNS.items()]
WORD_SHAPES = re.compile(r"\b(?:\d{1,3}\.){3}\d{1,3}\b|\b(?:fa|gi|te|eth)\d+(?:[/.:]\d+)*\b", re.I)


def regex_label(line):
    return next((label for label, pattern in SIGNATURES if pattern.search(line)), "unknown")


def normalize(line):
    return WORD_SHAPES.sub(" ", line).strip().lower()


def fit_lexical(path):
    lines, labels = zip(*split(0))
    model = make_pipeline(TfidfVectorizer(ngram_range=(1, 2), sublinear_tf=True),
                          LogisticRegression(C=8, random_state=7))
    model.fit([normalize(line) for line in lines], labels)
    joblib.dump(model, path / "log-tfidf.joblib", compress=3)


@lru_cache(maxsize=1)
def lexical():
    return joblib.load(Path(os.environ["PHASE5_ARTIFACT_DIR"]) / "log-tfidf.joblib")


def scored(model, features, allowed, minimum):
    probabilities = model.predict_proba(features)
    results = []
    for row, relevant in zip(probabilities, allowed, strict=True):
        index = int(row.argmax())
        probability = float(row[index])
        results.append({"category": str(model.classes_[index]) if relevant and probability >= minimum else "unknown",
                        "probability": probability if relevant and probability >= minimum else None})
    return results


class LogClassifier:
    def __init__(self, embeddings, lock):
        self.embeddings = embeddings
        self.lock = lock
        lines, labels = zip(*split(0))
        self.training_vectors = np.asarray(embeddings.embed_documents([normalize(line) for line in lines]), dtype=np.float32)
        self.dense = LogisticRegression(C=12, random_state=7).fit(self.training_vectors, labels)
        validation = self.evaluate_split(1)
        test = self.evaluate_split(2)
        self.selected = max(("tfidf-logistic", "minilm-logistic"), key=lambda name: validation[name]["macroF1"])
        self.report = {"dataset": DATASET, "samples": {"train": len(lines), "validation": len(split(1)), "test": len(split(2))},
                       "selected": self.selected, "validation": validation, "test": test}

    def predict(self, lines):
        cleaned = [normalize(line) for line in lines]
        regex = [regex_label(line) for line in lines]
        lexical_features = lexical()[0].transform(cleaned)
        with self.lock:
            dense_features = np.asarray(self.embeddings.embed_documents(cleaned), dtype=np.float32)
        similarities = (dense_features @ self.training_vectors.T).max(axis=1)
        return {
            "regex": [{"category": category, "probability": None} for category in regex],
            "tfidf-logistic": scored(lexical()[1], lexical_features, lexical_features.getnnz(axis=1) > 0, .32),
            "minilm-logistic": scored(self.dense, dense_features, similarities >= .46, .38),
        }

    def evaluate_split(self, index):
        lines, labels = zip(*split(index))
        results = {}
        for name, predictions in self.predict(lines).items():
            categories = [item["category"] for item in predictions]
            results[name] = {"accuracy": accuracy_score(labels, categories),
                             "macroF1": f1_score(labels, categories, labels=list(EXAMPLES), average="macro", zero_division=0),
                             "abstained": categories.count("unknown")}
        return results

    def classify(self, log):
        lines = [(index, line.strip()) for index, line in enumerate(log.splitlines(), start=1) if line.strip()]
        if not lines:
            return []
        lines = lines[:8]
        predictions = self.predict([line[:700] for _, line in lines])
        return [{"line": number, "selected": self.selected,
                 "models": {name: results[index] for name, results in predictions.items()}}
                for index, (number, _) in enumerate(lines)]
