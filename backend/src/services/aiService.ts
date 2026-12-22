import { createHash } from 'node:crypto';
import { NetworkCase, CheckerFinding, RelatedCase } from '../types/index';
import { getCached, setCached, CHECKER_TTL } from '../redis/redisClient';

const checkerOrigin = process.env.AI_SERVICE_URL || 'http://127.0.0.1:8000';
const serviceToken = process.env.AI_SERVICE_TOKEN;
const configuredTimeout = Number(process.env.AI_SERVICE_TIMEOUT_MS);
const timeoutMs = Number.isInteger(configuredTimeout) && configuredTimeout >= 100 && configuredTimeout <= 10_000
  ? configuredTimeout : 10_000;
const transientStatuses = new Set([502, 503, 504]);

export class PythonServiceError extends Error {
  constructor(readonly status: number, path: string) {
    super(`Python API ${path} returned HTTP ${status}`);
  }
}

function isRecord(item: unknown): item is Record<string, unknown> {
  return typeof item === 'object' && item !== null;
}

function isFinding(item: unknown): item is CheckerFinding {
  return isRecord(item) && ['rule', 'severity', 'message', 'evidence', 'recommendation']
    .every((field) => typeof item[field] === 'string') &&
    ['critical', 'high', 'medium', 'low', 'info'].includes(String(item.severity));
}

function isRelatedCase(item: unknown): item is RelatedCase {
  return isRecord(item) && typeof item.caseId === 'string' &&
    typeof item.concept === 'string' && typeof item.symptom === 'string';
}

function isSimulationPoint(item: unknown): item is Record<string, unknown> {
  return isRecord(item) && item.source === 'simulated' && typeof item.timestamp === 'string' &&
    typeof item.anomalous === 'boolean' && typeof item.scenario === 'string' &&
    ['cpuPercent', 'bandwidthPercent', 'latencyMs', 'packetLossPercent'].every((metric) => Number.isFinite(item[metric]));
}

export async function requestPython(
  path: string,
  payload: object,
  requestId: string,
): Promise<unknown> {
  const headers = new Headers({ 'Content-Type': 'application/json', 'X-Request-ID': requestId });
  if (serviceToken) headers.set('Authorization', `Bearer ${serviceToken}`);
  const url = new URL(path, checkerOrigin);
  const options: RequestInit = {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(timeoutMs),
    redirect: 'error',
  };
  let response = await fetch(url, options);
  if (transientStatuses.has(response.status)) {
    await response.body?.cancel();
    response = await fetch(url, options);
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new PythonServiceError(response.status, path);
  }

  return response.json();
}

async function requestResults<T>(path: string, payload: object, requestId: string,
  validItem: (item: unknown) => item is T): Promise<T[]> {
  const findings = await requestPython(path, payload, requestId);
  if (!Array.isArray(findings) || !findings.every(validItem)) throw new Error(`Invalid response from Python API ${path}`);
  return findings;
}

export async function runRuleChecker(caseData: NetworkCase, requestId: string): Promise<CheckerFinding[]> {
  const evidence = {
    showOutput: caseData.showOutput ?? '',
    symptom: caseData.symptom ?? '',
    category: caseData.category ?? '',
  };
  const revision = createHash('sha256').update(JSON.stringify(evidence)).digest('hex');
  const cacheKey = `checker:v4:${caseData.caseId}:${revision}`;
  const cached = await getCached<CheckerFinding[]>(cacheKey);
  if (cached) return cached;

  const findings = await requestResults('/api/v1/rules/check', evidence, requestId, isFinding);
  await setCached(cacheKey, findings, CHECKER_TTL);
  return findings;
}

export interface LabEvent {
  facility: string;
  severity: number;
  event: string;
  timestamp: string | null;
  interface: string | null;
}

function isLabEvent(item: unknown): item is LabEvent {
  return isRecord(item) && typeof item.facility === 'string' && typeof item.event === 'string' &&
    typeof item.severity === 'number' && (item.timestamp === null || typeof item.timestamp === 'string') &&
    (item.interface === null || typeof item.interface === 'string');
}

export async function checkLabLog(log: string, symptom: string, requestId: string) {
  const result = await requestPython('/api/v1/logs/analyze', { showOutput: log, symptom }, requestId);
  if (!isRecord(result) || !Array.isArray(result.findings) || !result.findings.every(isFinding) ||
    !Array.isArray(result.events) || !result.events.every(isLabEvent)) throw new Error('Invalid log analysis response');
  return { findings: result.findings as CheckerFinding[], events: result.events as LabEvent[] };
}

export function findRelatedCases(caseData: NetworkCase, requestId: string): Promise<RelatedCase[]> {
  return requestResults('/api/v1/knowledge/related-cases', {
    caseId: caseData.caseId,
    symptom: caseData.symptom ?? '',
    category: caseData.category ?? '',
  }, requestId, isRelatedCase);
}

export function loadSimulation(seed: number, requestId: string) {
  return requestResults('/api/v1/monitoring/simulation', { seed }, requestId, isSimulationPoint);
}

export interface SourcePage { page: number; text: string }

export function extractPDF(base64: string, requestId: string) {
  return requestResults('/api/v1/knowledge/extract-pdf', { base64 }, requestId,
    (item): item is SourcePage => isRecord(item) && typeof item.page === 'number' &&
      Number.isInteger(item.page) && item.page > 0 && typeof item.text === 'string');
}
