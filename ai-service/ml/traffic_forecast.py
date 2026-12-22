import argparse
import json
import os
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from math import exp, sin, tau
from pathlib import Path
from random import Random

import numpy as np
import torch
from torch import nn


DATASET = "synthetic-minute-bandwidth-v1"
WINDOW = 24
HORIZON = 5
MODEL_NAMES = ("lstm", "gru")


def traffic(seed, size):
    rng = Random(seed)
    phase = rng.uniform(0, tau)
    center = rng.uniform(36, 58)
    error = 0.0
    boost = 0.0
    readings = []
    for index in range(size):
        error = .65 * error + rng.gauss(0, 1.6)
        if rng.random() < .028:
            boost += rng.uniform(8, 18)
        boost *= exp(-1 / 6)
        center = max(28, min(70, center + rng.gauss(0, .2)))
        utilization = center + 11 * sin(index * tau / 48 + phase) + 5 * sin(index * tau / 107) + boost + error
        readings.append(max(0.0, min(100.0, utilization)))
    return readings


class RecurrentForecaster(nn.Module):
    def __init__(self, name):
        super().__init__()
        recurrent = {"lstm": nn.LSTM, "gru": nn.GRU}[name]
        self.encoder = recurrent(input_size=1, hidden_size=24, batch_first=True)
        self.output = nn.Linear(24, HORIZON)

    def forward(self, windows):
        sequence, _ = self.encoder(windows)
        return self.output(sequence[:, -1, :])


def windows(values, mean, scale):
    normalized = (np.asarray(values, dtype=np.float32) - mean) / scale
    samples = np.lib.stride_tricks.sliding_window_view(normalized, WINDOW + HORIZON).copy()
    return torch.from_numpy(samples[:, :WINDOW, None]), torch.from_numpy(samples[:, WINDOW:])


def metrics(actual, predicted):
    error = predicted - actual
    return {"mae": float(np.abs(error).mean()), "rmse": float(np.sqrt(np.square(error).mean()))}


def train(path):
    torch.set_num_threads(1)
    torch.manual_seed(42)
    readings = traffic(1042, 3000)
    train_values, validation_values, test_values = readings[:1950], readings[1950:2400], readings[2400:]
    mean, scale = float(np.mean(train_values)), float(np.std(train_values))
    train_x, train_y = windows(train_values, mean, scale)
    validation_x, validation_y = windows(validation_values, mean, scale)
    test_x, test_y = windows(test_values, mean, scale)
    actual = test_y.numpy() * scale + mean
    report = {"dataset": DATASET, "window": WINDOW, "horizon": HORIZON,
              "splitReadings": {"train": len(train_values), "validation": len(validation_values), "test": len(test_values)},
              "testWindows": len(test_y),
              "models": {"persistence": {"test": metrics(actual, test_x[:, -1, :].numpy() * scale + mean)}}}
    for name in MODEL_NAMES:
        model = RecurrentForecaster(name)
        optimizer = torch.optim.Adam(model.parameters(), lr=.004)
        loss = nn.MSELoss()
        best, best_epoch, stale = float("inf"), 0, 0
        checkpoint = path / f"{name}.pt"
        for epoch in range(1, 41):
            model.train()
            for batch in torch.randperm(len(train_x)).split(128):
                optimizer.zero_grad()
                error = loss(model(train_x[batch]), train_y[batch])
                error.backward()
                optimizer.step()
            model.eval()
            with torch.inference_mode():
                validation = float(loss(model(validation_x), validation_y))
            if validation < best - .0001:
                torch.save(model.state_dict(), checkpoint)
                best, best_epoch, stale = validation, epoch, 0
            else:
                stale += 1
                if stale >= 6:
                    break
        model.load_state_dict(torch.load(checkpoint, map_location="cpu", weights_only=True))
        with torch.inference_mode():
            predicted = (model(test_x).numpy() * scale + mean).clip(0, 100)
        report["models"][name] = {"bestEpoch": best_epoch, "epochsTrained": epoch,
                                  "validationMSE": best, "test": metrics(actual, predicted)}
    report["selected"] = min(MODEL_NAMES, key=lambda name: report["models"][name]["validationMSE"])
    (path / "forecast.json").write_text(json.dumps({"mean": mean, "scale": scale, "evaluation": report}, indent=2) + "\n",
                                        encoding="utf8")


@lru_cache(maxsize=1)
def load():
    path = Path(os.environ["PHASE5_ARTIFACT_DIR"])
    params = json.loads((path / "forecast.json").read_text(encoding="utf8"))
    models = {}
    for name in MODEL_NAMES:
        model = RecurrentForecaster(name)
        model.load_state_dict(torch.load(path / f"{name}.pt", map_location="cpu", weights_only=True))
        models[name] = model.eval()
    return params, models


def forecast(history):
    latest = history[-1]["bandwidthPercent"]
    recent = history[-WINDOW:]
    times = [datetime.fromisoformat(point["timestamp"]) for point in recent]
    regular = len(times) == WINDOW and all(right - left == timedelta(minutes=1)
                                           for left, right in zip(times, times[1:]))
    if not regular:
        return {"method": "persistence", "nextBandwidthPercent": latest,
                "reason": f"Learned forecasts require {WINDOW} consecutive readings one minute apart."}
    params, models = load()
    values = torch.tensor([point["bandwidthPercent"] for point in recent], dtype=torch.float32)[None, :, None]
    values = (values - params["mean"]) / params["scale"]
    predictions = {"persistence": [latest] * HORIZON}
    with torch.inference_mode():
        for name, model in models.items():
            predictions[name] = (model(values)[0] * params["scale"] + params["mean"]).clamp(0, 100).tolist()
    selected = params["evaluation"]["selected"]
    return {"method": selected, "nextBandwidthPercent": predictions[selected][0],
            "predictions": [{"timestamp": (times[-1] + timedelta(minutes=index + 1)).isoformat(),
                             **{name: row[index] for name, row in predictions.items()}}
                            for index in range(HORIZON)]}


def demo():
    origin = datetime(2026, 1, 1, tzinfo=timezone.utc)
    readings = [{"timestamp": (origin + timedelta(minutes=index)).isoformat(), "bandwidthPercent": value}
                for index, value in enumerate(traffic(2059, WINDOW))]
    return {"source": "synthetic", "forecast": forecast(readings), "evaluation": load()[0]["evaluation"]}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    from ml.log_models import fit_lexical
    fit_lexical(args.output)
    train(args.output)
