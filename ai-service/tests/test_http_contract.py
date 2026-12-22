import json
import os
import unittest
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from ml.telemetry import simulate


ORIGIN = os.environ.get("NETPULSE_TEST_AI_ORIGIN", "http://127.0.0.1:8000")
TOKEN = os.environ["AI_SERVICE_TOKEN"]
EVIDENCE = {"caseId": "NS-001", "symptom": "cannot ping default gateway", "category": "Interface Failure",
            "showOutput": "Interface Fa0/1 is administratively down"}


def request(path, payload=None, token=None, request_id=None):
    headers = {"Content-Type": "application/json"}
    if token is not None:
        headers["Authorization"] = f"Bearer {token}"
    if request_id:
        headers["X-Request-ID"] = request_id
    body = None if payload is None else json.dumps(payload).encode()
    try:
        response = urlopen(Request(ORIGIN + path, body, headers), timeout=5)
    except HTTPError as error:
        response = error
    with response:
        return response.code, response.headers, json.load(response)


class ServiceContractTest(unittest.TestCase):
    def test_health_and_readiness(self):
        self.assertEqual(request("/health")[2], {"status": "ok"})
        status, _, body = request("/ready")
        self.assertEqual((status, body["retrieval"]), (200, "ready"))

    def test_service_token_required_on_all_diagnostic_routes(self):
        for path in ("/check", "/related-cases", "/api/v1/rules/check",
                     "/api/v1/knowledge/related-cases", "/api/v1/diagnose"):
            with self.subTest(path=path):
                self.assertEqual(request(path, EVIDENCE)[0], 401)
                self.assertEqual(request(path, EVIDENCE, "invalid")[0], 401)

    def test_versioned_diagnose_returns_findings_and_related_cases(self):
        status, headers, body = request("/api/v1/diagnose", EVIDENCE, TOKEN, "contract-test-1")
        self.assertEqual(status, 200)
        self.assertEqual(headers["X-Request-ID"], "contract-test-1")
        self.assertIn("INTERFACE_ADMIN_DOWN", {finding["rule"] for finding in body["checkerFindings"]})
        ids = {case["caseId"] for case in body["relatedCases"]}
        self.assertIn("NS-002", ids)
        self.assertNotIn("NS-001", ids)

    def test_validation_errors_omit_submitted_data(self):
        sensitive = "private example value"
        invalid = {**EVIDENCE, "showOutput": [sensitive]}
        status, headers, body = request("/api/v1/diagnose", invalid, TOKEN, "bad request id")
        self.assertEqual(status, 422)
        self.assertNotIn(sensitive, json.dumps(body))
        self.assertNotEqual(headers["X-Request-ID"], "bad request id")
        self.assertEqual(headers["X-Request-ID"], body["requestId"])

    def test_request_body_limit(self):
        oversized = {**EVIDENCE, "showOutput": "a" * (512 * 1024)}
        self.assertEqual(request("/api/v1/diagnose", oversized, TOKEN)[0], 413)

    def test_anomaly_detection_with_forward_only_baseline(self):
        timeline = simulate(42)
        payload = {"history": timeline[:25], "sample": timeline[25]}
        status, _, body = request("/api/v1/anomalies/detect", payload, TOKEN)
        self.assertEqual(status, 200)
        self.assertTrue(body["anomalous"])
        self.assertIn("latencyMs", {value["metric"] for value in body["abnormalMetrics"]})
        payload["sample"] = timeline[30]
        self.assertFalse(request("/api/v1/anomalies/detect", payload, TOKEN)[2]["anomalous"])

    def test_anomaly_detection_rejects_future_history(self):
        timeline = simulate(42)
        payload = {"history": timeline[:25], "sample": timeline[12]}
        self.assertEqual(request("/api/v1/anomalies/detect", payload, TOKEN)[0], 422)


if __name__ == "__main__":
    unittest.main()
