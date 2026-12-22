from typing import Literal
from datetime import datetime

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, model_validator


class CaseEvidence(BaseModel):
    model_config = ConfigDict(strict=True)

    showOutput: str = Field(max_length=100_000)
    symptom: str = Field(default="", max_length=2_000)
    category: str = Field(default="", max_length=200)


class Finding(BaseModel):
    rule: str
    severity: Literal["critical", "high", "medium", "low", "info"]
    message: str
    evidence: str
    recommendation: str


class CaseQuery(BaseModel):
    model_config = ConfigDict(strict=True)

    caseId: str = Field(min_length=1, max_length=100)
    symptom: str = Field(max_length=2_000)
    category: str = Field(max_length=200)


class DiagnosisRequest(CaseEvidence):
    caseId: str = Field(min_length=1, max_length=100)


class RelatedCase(BaseModel):
    caseId: str
    concept: str
    symptom: str


class DiagnosisEvidence(BaseModel):
    checkerFindings: list[Finding]
    relatedCases: list[RelatedCase]
    retrievalStatus: Literal["ready", "unavailable"]


class TelemetryPoint(BaseModel):
    timestamp: AwareDatetime
    cpuPercent: float = Field(strict=True, ge=0, le=100)
    bandwidthPercent: float = Field(strict=True, ge=0, le=100)
    latencyMs: float = Field(strict=True, ge=0, le=60_000)
    packetLossPercent: float = Field(strict=True, ge=0, le=100)


class AnomalyRequest(BaseModel):
    history: list[TelemetryPoint] = Field(min_length=12, max_length=480)
    sample: TelemetryPoint
    threshold: float = Field(default=4, strict=True, ge=2, le=20)

    @model_validator(mode="after")
    def chronological(self):
        if any(left.timestamp >= right.timestamp for left, right in zip(self.history, self.history[1:])):
            raise ValueError("History timestamps must be strictly increasing")
        if self.history[-1].timestamp >= self.sample.timestamp:
            raise ValueError("History must precede the sample")
        return self


class MetricDeviation(BaseModel):
    metric: str
    observed: float
    baseline: float
    score: float


class AnomalyResult(BaseModel):
    anomalous: bool
    score: float
    abnormalMetrics: list[MetricDeviation]
    timestamp: datetime
    modelVersion: str


class FaultPrediction(BaseModel):
    category: Literal["normal", "congestion", "cpu_spike", "packet_loss"]
    probability: float = Field(ge=0, le=1)
    modelVersion: str
    trainingDataset: str


class DetectorPrediction(BaseModel):
    anomalous: bool
    score: float


class MLPrediction(AnomalyResult):
    detectors: dict[str, DetectorPrediction]
    fault: FaultPrediction


class BandwidthPoint(BaseModel):
    timestamp: AwareDatetime
    bandwidthPercent: float = Field(strict=True, ge=0, le=100)


class ForecastRequest(BaseModel):
    readings: list[BandwidthPoint] = Field(min_length=1, max_length=480)

    @model_validator(mode="after")
    def chronological(self):
        if any(left.timestamp >= right.timestamp for left, right in zip(self.readings, self.readings[1:])):
            raise ValueError("Readings must have strictly increasing timestamps")
        return self


class LogClassificationRequest(BaseModel):
    log: str = Field(min_length=1, max_length=20_000)


class SimulationRequest(BaseModel):
    seed: int = Field(strict=True, ge=0, le=999_999, default=42)


class SimulationPoint(TelemetryPoint):
    source: Literal["simulated"]
    scenario: Literal["normal", "congestion", "cpu_spike", "packet_loss"]
    anomalous: bool
    modelVersion: str | None = None
    detectors: dict[str, DetectorPrediction] | None = None
    fault: FaultPrediction | None = None
