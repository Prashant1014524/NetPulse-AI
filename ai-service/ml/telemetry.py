from datetime import datetime, timedelta, timezone
from random import Random
from statistics import median


MODEL_VERSION = "median-mad-v1"
METRICS = {"cpuPercent": 1.0, "bandwidthPercent": 1.0, "latencyMs": 0.5, "packetLossPercent": 0.1}


def analyze_sample(history, sample, threshold=4.0):
    deviations = []
    for metric, floor in METRICS.items():
        values = [item[metric] for item in history]
        center = median(values)
        mad = median(abs(value - center) for value in values)
        scale = max(1.4826 * mad, floor)
        score = (sample[metric] - center) / scale
        deviations.append({"metric": metric, "observed": sample[metric], "baseline": center, "score": score})

    score = max(0.0, *(item["score"] for item in deviations))
    return {
        "anomalous": score >= threshold,
        "score": score,
        "abnormalMetrics": [item for item in deviations if item["score"] >= threshold],
        "timestamp": sample["timestamp"],
        "modelVersion": MODEL_VERSION,
    }


def simulate(seed: int, count: int = 120):
    random = Random(seed)
    origin = datetime(2026, 1, 1, tzinfo=timezone.utc)
    samples = []
    for index in range(count):
        phase = index % 40
        scenario = "congestion" if phase in range(25, 30) else "cpu_spike" if phase in range(35, 38) else "normal"
        congested = scenario == "congestion"
        samples.append({
            "timestamp": (origin + timedelta(minutes=index)).isoformat(),
            "cpuPercent": random.uniform(29, 35) + (45 if scenario == "cpu_spike" else 0),
            "bandwidthPercent": random.uniform(36, 48) + (43 if congested else 0),
            "latencyMs": random.uniform(9, 15) + (40 if congested else 0),
            "packetLossPercent": random.uniform(0, 0.25) + (3 if congested else 0),
            "scenario": scenario,
            "source": "simulated",
        })
    return samples


def monitor_simulation(seed: int):
    samples = simulate(seed)
    baseline = samples[:25]
    return [
        {**sample, "anomalous": analyze_sample(baseline, sample)["anomalous"]}
        for sample in samples[25:]
    ]
