from statistics import median

from ml.telemetry import METRICS


def profile(history):
    result = {}
    for metric, floor in METRICS.items():
        values = [point[metric] for point in history]
        center = median(values)
        mad = median(abs(value - center) for value in values)
        result[metric] = (center, max(1.4826 * mad, floor))
    return result


def features(baseline, sample):
    return [max(-40.0, min(40.0, (sample[metric] - center) / scale))
            for metric, (center, scale) in baseline.items()]
