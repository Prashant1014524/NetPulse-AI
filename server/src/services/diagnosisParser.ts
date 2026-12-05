import { CheckerFinding, Confidence, Diagnosis, Severity } from '../types/index';

const CONFIDENCES: Confidence[] = ['high', 'medium', 'low'];
const SEVERITIES: Severity[] = ['critical', 'high', 'medium', 'low', 'info'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function cleanText(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  return text ? text.slice(0, maxLength) : undefined;
}

function stringList(value: unknown, maxItems: number, maxLength: number): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim().slice(0, maxLength))
    .filter(Boolean)
    .slice(0, maxItems);
}

function parseFindings(value: unknown): CheckerFinding[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 30).flatMap((item): CheckerFinding[] => {
    if (!isRecord(item)) return [];
    const rule = cleanText(item.rule, 100);
    const message = cleanText(item.message, 1000);
    const evidence = cleanText(item.evidence, 1000);
    const recommendation = cleanText(item.recommendation, 1000);
    const severity = typeof item.severity === 'string' ? item.severity.toLowerCase() as Severity : undefined;
    if (!rule || !message || !evidence || !recommendation || !severity || !SEVERITIES.includes(severity)) return [];
    return [{ rule, severity, message, evidence, recommendation }];
  });
}

/** Parse and constrain an untrusted model response before returning it to the UI. */
export function parseGroqDiagnosis(
  content: string,
  caseId: string,
  model: string,
  findingsOverride?: CheckerFinding[],
): Diagnosis {
  const decoded: unknown = JSON.parse(content);
  if (!isRecord(decoded)) throw new Error('Groq returned a diagnosis that was not a JSON object.');

  const rootCause = cleanText(decoded.root_cause, 4000);
  const confidenceValue = typeof decoded.confidence === 'string' ? decoded.confidence.toLowerCase() as Confidence : undefined;
  const evidence = stringList(decoded.evidence, 20, 1200);
  const fixSteps = stringList(decoded.fix_steps, 30, 1000);
  if (!rootCause || !confidenceValue || !CONFIDENCES.includes(confidenceValue) || !evidence.length || !fixSteps.length) {
    throw new Error('Groq returned an incomplete diagnosis; required cause, confidence, evidence, or fix steps were missing.');
  }

  return {
    caseId,
    root_cause: rootCause,
    confidence: confidenceValue,
    evidence,
    osi_layer: cleanText(decoded.osi_layer, 160) || 'Unknown network layer',
    concept: cleanText(decoded.concept, 240) || 'Network troubleshooting',
    next_command: cleanText(decoded.next_command, 500),
    fix_steps: fixSteps,
    verification_steps: cleanText(decoded.verification_steps, 1000),
    checkerFindings: findingsOverride || parseFindings(decoded.checkerFindings),
    mode: 'ai',
    model,
  };
}
