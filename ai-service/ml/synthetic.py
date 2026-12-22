from datetime import datetime, timedelta, timezone
from random import Random

from ml.telemetry import METRICS


DATASET = "synthetic-device-sessions-v2"
LABELS = ("normal", "congestion", "cpu_spike", "packet_loss")
BASELINE_LENGTH = 25
SESSION_LENGTH = 120
TRAIN_SEEDS = range(1_000_000, 1_000_024)
VALIDATION_SEEDS = range(1_001_000, 1_001_008)
TEST_SEEDS = range(1_002_000, 1_002_008)


def session(seed):
    rng = Random(seed)
    origin = datetime(2026, 1, 1, tzinfo=timezone.utc)
    center = (rng.uniform(22, 52), rng.uniform(25, 60), rng.uniform(8, 27), rng.uniform(.05, .4))
    noise = (rng.uniform(2, 5), rng.uniform(2, 6), rng.uniform(1, 4), rng.uniform(.03, .15))
    # Draw durations and arrival times independently for each device session.
    events = {}
    for slot in range(BASELINE_LENGTH, SESSION_LENGTH - 8, 12):
        start = slot + rng.randrange(5)
        label = rng.choice(LABELS[1:])
        intensity = rng.uniform(.25, 1.25)
        for index in range(start, start + rng.randrange(3, 8)):
            events[index] = (label, intensity)
    effects = {
        "normal": (0, 0, 0, 0),
        "congestion": (5, 32, 26, 1.8),
        "cpu_spike": (40, 3, 11, .25),
        "packet_loss": (3, 7, 13, 3.8),
    }
    points = []
    for index in range(SESSION_LENGTH):
        label, intensity = events.get(index, ("normal", 0))
        values = [max(0.0, min(100.0, rng.gauss(midpoint, spread) + gain * intensity))
                  for midpoint, spread, gain in zip(center, noise, effects[label], strict=True)]
        points.append({
            "timestamp": (origin + timedelta(minutes=index)).isoformat(),
            **dict(zip(METRICS, values, strict=True)),
            "scenario": label,
            "source": "simulated",
        })
    return points
