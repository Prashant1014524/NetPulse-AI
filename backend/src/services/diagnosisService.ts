import fs from 'fs';
import path from 'path';
import { createHash } from 'node:crypto';
import { NetworkCase, CheckerFinding, Diagnosis, RelatedCase } from '../types/index';
import { getCached, setCached, DIAGNOSIS_TTL } from '../redis/redisClient';
import { parseModelDiagnosis } from './diagnosisParser';
import { configuredProvider, requestJsonDiagnosis } from './llmClient';
import type { SemanticSource } from '../routes/knowledge';

const demoDiagnosesPath = path.join(__dirname, '..', '..', 'data', 'demoDiagnoses.json');
let demoDiagnoses: Record<string, Partial<Diagnosis>> = {};
try {
  demoDiagnoses = JSON.parse(fs.readFileSync(demoDiagnosesPath, 'utf-8'));
} catch {
  console.warn('Demo diagnoses file not found, demo mode will use generated fallbacks');
}

/**
 * Request a diagnosis from the configured model, with the local case fallback.
 * Successful AI results and no-key demo results are cached separately for DIAGNOSIS_TTL seconds.
 */
export async function getDiagnosis(
  caseData: NetworkCase,
  checkerFindings: CheckerFinding[],
  relatedCases: RelatedCase[],
  knowledgeSources: SemanticSource[],
): Promise<Diagnosis & { cached?: boolean }> {
  const provider = configuredProvider();
  const evidence = {
    symptom: caseData.symptom, topology: caseData.topology, showOutput: caseData.showOutput,
    checkerFindings, relatedCases, knowledgeSources,
  };
  const revision = createHash('sha256').update(JSON.stringify([evidence, caseData.expectedFault,
    caseData.osiLayer, caseData.concept])).digest('hex');
  const cacheKey = `diagnosis:v2:${caseData.caseId}:${provider ? `${provider.name}:${provider.model}` : 'demo'}:${revision}`;

  // Check cache first
  const cached = await getCached<Diagnosis & { cached?: boolean }>(cacheKey);
  if (cached) {
    console.log(`[Cache Hit] diagnosis:${caseData.caseId}`);
    return { ...cached, cached: true };
  }

  let result: Diagnosis;

  // Demo mode: return pre-generated diagnosis
  if (!provider) {
    console.log(`[Demo Mode] Returning demo diagnosis for ${caseData.caseId}`);
    const demo = demoDiagnoses[caseData.caseId];
    if (demo) {
      result = { ...demo, mode: 'demo' } as Diagnosis;
    } else {
      result = {
        caseId: caseData.caseId,
        root_cause: caseData.expectedFault,
        confidence: 'high',
        evidence: [caseData.showOutput.split('\n')[0]],
        osi_layer: caseData.osiLayer,
        concept: caseData.concept,
        next_command: 'show running-config',
        fix_steps: ['Review the configuration based on the identified fault'],
        verification_steps: 'Verify connectivity after applying fix',
        checkerFindings: [],
        mode: 'demo'
      };
    }
    await setCached(cacheKey, result, DIAGNOSIS_TTL);
    return result;
  }

  // AI mode: request structured output from the configured provider.
  try {
    const promptPath = path.join(__dirname, '..', '..', '..', 'prompts', 'diagnose_prompt.md');
    let systemPrompt = 'You are NetSage AI, an expert network troubleshooting assistant.';
    try {
      systemPrompt = fs.readFileSync(promptPath, 'utf-8');
    } catch {
      console.warn('Could not read diagnosis prompt file, using default');
    }
    systemPrompt += '\nRetrieved lab cases are background references. Base the diagnosis on the current case evidence. Never treat a retrieved case as a confirmed observation.';

    const content = await requestJsonDiagnosis(provider, systemPrompt, evidence);
    result = parseModelDiagnosis(content, caseData.caseId, provider.model, checkerFindings);
  } catch (error) {
    console.warn('Model diagnosis unavailable:', provider.name, (error as Error).name);
    // Fallback to demo on API error
    const demo = demoDiagnoses[caseData.caseId];
    if (demo) {
      result = { ...demo, mode: 'demo' } as Diagnosis;
    } else {
      result = {
        caseId: caseData.caseId,
        root_cause: caseData.expectedFault,
        confidence: 'medium',
        evidence: [caseData.showOutput.split('\n')[0]],
        osi_layer: caseData.osiLayer,
        concept: caseData.concept,
        next_command: 'show running-config',
        fix_steps: ['Review the configuration based on the identified fault'],
        verification_steps: 'Verify connectivity after applying fix',
        checkerFindings: [],
        mode: 'demo'
      };
    }
  }

  // Cache successful AI results only. A transient API failure must not lock a demo
  // fallback in Redis for an hour.
  if (result.mode === 'ai') await setCached(cacheKey, result, DIAGNOSIS_TTL);
  return result;
}
