import os
import re

from langchain_core.tools import tool

from ml.telemetry import METRICS, analyze_sample
from tools.checker import check_rules
from tools.log_parser import parse_events


@tool
def analyze_network_logs(log: str) -> list[dict]:
    """Parse Cisco syslog events from supplied text."""
    return parse_events(log)


@tool
def run_diagnostic_rules(log: str, question: str) -> list[dict]:
    """Run the existing deterministic checker on supplied evidence."""
    findings = check_rules({"showOutput": log, "symptom": question})
    return [item for item in findings if item["rule"] != "NO_DETERMINISTIC_MATCH"][:12]


@tool
def classify_network_fault(findings: list[dict]) -> dict:
    """Classify supported fault families from explicit rule matches."""
    direct_matches = {
        "INTERFACE_ADMIN_DOWN": "administrative_shutdown",
        "SHUTDOWN_CONFIGURED": "administrative_shutdown",
        "DHCP_POOL_EXHAUSTED": "dhcp_pool_exhaustion",
        "NATIVE_VLAN_MISMATCH": "native_vlan_mismatch",
        "LINE_PROTOCOL_DOWN": "link_down",
    }
    for finding in findings:
        if category := direct_matches.get(finding["rule"]):
            return {"category": category, "basis": finding["rule"], "method": "rule-based"}
    return {"category": "undetermined", "method": "rule-based"}


@tool
def get_network_metrics(sample: dict) -> dict:
    """Read the latest supplied observation without querying any device."""
    return {metric: sample[metric] for metric in METRICS}


@tool
def detect_network_anomaly(history: list[dict], sample: dict) -> dict:
    """Score the observation against its baseline with the fitted detectors when available."""
    if os.getenv("ML_ARTIFACT_DIR"):
        from ml.inference import predict
        return predict(history, [sample])[0]
    return analyze_sample(history, sample)


def log_classifier_tool(classifier):
    @tool
    def classify_network_logs(log: str) -> list[dict]:
        """Classify supplied lab log lines using regex and fitted text classifiers."""
        return classifier.classify(log)

    return classify_network_logs


@tool
def forecast_network_traffic(history: list[dict], sample: dict) -> dict:
    """Forecast the next five minutes or use the last observation when history is too short."""
    if os.getenv("PHASE5_ARTIFACT_DIR"):
        from ml.traffic_forecast import forecast
        return forecast([*history, sample])
    return {"nextBandwidthPercent": sample["bandwidthPercent"], "method": "persistence"}


INTERFACE_STATE = re.compile(
    r"\b(?:Interface\s+)?([a-z][a-z-]*\d+(?:[/.:]\d+)*),?\s+is\s+"
    r"(administratively down|down|up),\s+line protocol is (up|down)\b", re.I,
)


@tool
def verify_resolution(before: str, after: str) -> dict:
    """Check before and after link states for an identical interface name."""
    def states(log):
        return {item[1].casefold(): (item[2].lower(), item[3].lower()) for item in INTERFACE_STATE.finditer(log)}

    previous = states(before)
    current = states(after)
    affected = {name for name, state in previous.items() if state != ("up", "up")}
    if affected and any(name in current and current[name] != ("up", "up") for name in affected):
        return {"status": "still_observed", "detail": "At least one affected interface still reports a down state."}
    if affected and all(current.get(name) == ("up", "up") for name in affected):
        return {"status": "recovered", "detail": "The same affected interfaces now report up/up in the supplied output."}
    return {"status": "insufficient_evidence",
            "detail": "Provide before and after status lines for the same affected interface."}
