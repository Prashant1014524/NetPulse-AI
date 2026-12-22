import { randomUUID } from 'node:crypto';
import { findKnowledgeSources } from '../routes/knowledge';
import { requestPython } from './aiService';
import { findVerifiedIncidents } from './incidentSearch';

type WorkflowInput = { question: string; log: string; afterLog: string; history: string[]; telemetry?: unknown };
type WorkflowResult = {
  sources: Awaited<ReturnType<typeof findKnowledgeSources>>;
  relatedIncidents: Awaited<ReturnType<typeof findVerifiedIncidents>>;
  ruleFindings?: { rule: string; message: string; evidence: string; severity: string }[];
  logEvents?: object[];
  intent: string;
  trace: string[];
  retrievalAttempts: number;
  evidenceStatus: string;
  fault?: { category: string; basis?: string; method: string };
  recommendation?: string;
  missingInformation?: string;
  metrics?: Record<string, number>;
  anomaly?: { anomalous: boolean; abnormalMetrics: { metric: string; observed: number; baseline: number }[] };
  telemetryFault?: { category: string; probability: number; modelVersion: string; trainingDataset: string };
  forecast?: { nextBandwidthPercent: number; method: string; reason?: string;
    predictions?: { timestamp: string; lstm: number; gru: number; persistence: number }[] };
  logPredictions?: { line: number; selected: string;
    models: Record<string, { category: string; probability: number | null }> }[];
  verification?: { status: string; detail: string };
};
type WorkflowStep = {
  pending?: { tools: string[]; question: string; history: string[] };
  result?: WorkflowResult;
};

export async function runTroubleshootingWorkflow(owner: string, input: WorkflowInput, requestId: string) {
  const address = { owner, runId: randomUUID() };
  const step = (body: object) =>
    requestPython('/api/v1/workflow/step', { ...address, ...body }, requestId) as Promise<WorkflowStep>;
  let state = await step({ start: input });
  for (let attempt = 0; state.pending && attempt < 2; attempt++) {
    const { tools, question, history } = state.pending;
    if (!tools.every(name => name === 'search_knowledge_base' || name === 'search_previous_incidents')) {
      throw new Error('Unknown troubleshooting tool');
    }
    const [sources, relatedIncidents] = await Promise.all([
      tools.includes('search_knowledge_base') ? findKnowledgeSources(owner, question, true, requestId, history) : [],
      tools.includes('search_previous_incidents') ? findVerifiedIncidents(owner, question) : [],
    ]);
    state = await step({ resume: { sources, relatedIncidents } });
  }
  if (!state.result || !Array.isArray(state.result.trace)) throw new Error('Incomplete troubleshooting workflow');
  return state.result;
}
