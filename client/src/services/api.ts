import axios from 'axios';
import type {
  NetworkCase,
  Diagnosis,
  DashboardStats,
  HumanReview,
  AuditLog,
  EvaluationData,
} from '../types';

import fallbackCases from '../data/cases.json';
import fallbackDiagnoses from '../data/demoDiagnoses.json';
import { analyzeCiscoLog } from './logAnalyzer';

const API_BASE_URL = '/api';

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 6000,
  headers: {
    'Content-Type': 'application/json',
  },
});

const LOCAL_REVIEWS_KEY = 'netpulse_api_reviews';

function readLocalReviews(): HumanReview[] {
  try {
    const value = JSON.parse(localStorage.getItem(LOCAL_REVIEWS_KEY) || '[]') as unknown;
    return Array.isArray(value) ? value as HumanReview[] : [];
  } catch {
    return [];
  }
}

function writeLocalReviews(reviews: HumanReview[]): void {
  try {
    localStorage.setItem(LOCAL_REVIEWS_KEY, JSON.stringify(reviews));
  } catch (error) {
    console.warn('[NetPulse AI] Could not save browser review backup:', error);
  }
}

function mergeReviews(...collections: HumanReview[][]): HumanReview[] {
  const unique = new Map<string, HumanReview>();
  for (const review of collections.flat()) {
    const key = review._id || `${review.caseId}|${review.decision}|${review.createdAt || ''}`;
    unique.set(key, review);
  }
  return [...unique.values()].sort((a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || ''));
}

export const getCases = async (): Promise<NetworkCase[]> => {
  try {
    const response = await api.get<NetworkCase[]>('/cases');
    if (Array.isArray(response.data) && response.data.length > 0) {
      return response.data;
    }
    return fallbackCases as NetworkCase[];
  } catch {
    return fallbackCases as NetworkCase[];
  }
};

export const getCaseById = async (id: string): Promise<NetworkCase> => {
  try {
    const response = await api.get<NetworkCase>(`/cases/${id}`);
    if (response.data) return response.data;
  } catch {
    // fallback
  }
  const found = (fallbackCases as NetworkCase[]).find((c) => c.caseId === id);
  if (found) return found;
  throw new Error(`Case ${id} not found`);
};

export const diagnoseCase = async (id: string): Promise<Diagnosis> => {
  try {
    const response = await api.post<Diagnosis>(`/cases/${id}/diagnose`);
    if (response.data && response.data.root_cause) {
      return response.data;
    }
  } catch (err) {
    console.warn(`[NetPulse AI] Backend API offline/timeout, using local diagnostic engine:`, err);
  }

  // Resilient fallback: use pre-generated diagnosis
  const demo = (fallbackDiagnoses as Record<string, Partial<Diagnosis>>)[id];
  const caseObj = (fallbackCases as NetworkCase[]).find((c) => c.caseId === id);

  if (demo) {
    return {
      caseId: id,
      root_cause: demo.root_cause || caseObj?.expectedFault || 'Network configuration fault detected',
      confidence: demo.confidence || 'high',
      evidence: demo.evidence || (caseObj ? [caseObj.showOutput.split('\n')[0]] : []),
      osi_layer: demo.osi_layer || caseObj?.osiLayer || 'Layer 1',
      concept: demo.concept || caseObj?.concept || 'Network Diagnostics',
      next_command: demo.next_command || 'show running-config',
      fix_steps: demo.fix_steps || ['Review interface and routing configuration'],
      verification_steps: demo.verification_steps || 'Verify end-to-end connectivity',
      checkerFindings: [
        {
          rule: 'INTERFACE_ADMIN_DOWN',
          severity: caseObj?.severity || 'critical',
          message: demo.root_cause || 'Fault signature detected from Cisco command output',
          evidence: demo.evidence?.[0] || 'Cisco CLI match',
          recommendation: demo.fix_steps?.[0] || 'Apply remediation commands',
        },
      ],
      mode: 'demo',
    };
  }

  return {
    caseId: id,
    root_cause: caseObj?.expectedFault || 'Network fault identified',
    confidence: 'high',
    evidence: caseObj ? [caseObj.showOutput.split('\n')[0]] : [],
    osi_layer: caseObj?.osiLayer || 'Layer 1',
    concept: caseObj?.concept || 'Network Diagnostics',
    next_command: 'show running-config',
    fix_steps: ['Check configuration and apply remediation'],
    verification_steps: 'Verify connectivity',
    checkerFindings: [],
    mode: 'demo',
  };
};

export const getDashboardStats = async (): Promise<DashboardStats> => {
  try {
    const response = await api.get<DashboardStats>('/dashboard/stats');
    if (response.data) return response.data;
  } catch {
    // fallback
  }

  const categoryBreakdown: Record<string, number> = {};
  const severityBreakdown: Record<string, number> = {};

  (fallbackCases as NetworkCase[]).forEach((c) => {
    categoryBreakdown[c.category] = (categoryBreakdown[c.category] || 0) + 1;
    severityBreakdown[c.severity] = (severityBreakdown[c.severity] || 0) + 1;
  });

  const reviews = readLocalReviews();
  const decisionCounts = {
    approved: reviews.filter((review) => review.decision === 'approved').length,
    corrected: reviews.filter((review) => review.decision === 'corrected').length,
    rejected: reviews.filter((review) => review.decision === 'rejected').length,
  };
  return {
    totalCases: fallbackCases.length,
    totalReviews: reviews.length,
    reviewedCases: new Set(reviews.map((review) => review.caseId)).size,
    reviewStats: { ...decisionCounts, total: reviews.length },
    responsibleAI: { totalAuditEntries: reviews.length, humanOverrides: decisionCounts.corrected + decisionCounts.rejected, overrideRate: reviews.length ? `${(((decisionCounts.corrected + decisionCounts.rejected) / reviews.length) * 100).toFixed(1)}%` : '0.0%' },
    categoryBreakdown,
    severityBreakdown,
    osiBreakdown: {},
  };
};

export const getReviews = async (): Promise<HumanReview[]> => {
  try {
    const response = await api.get<HumanReview[]>('/reviews');
    if (Array.isArray(response.data)) {
      const reviews = mergeReviews(response.data, readLocalReviews());
      writeLocalReviews(reviews);
      return reviews;
    }
  } catch {
    // Load browser backup if the API is offline.
  }
  return readLocalReviews();
};

export const submitReview = async (
  data: Omit<HumanReview, '_id' | 'createdAt'>
): Promise<HumanReview> => {
  try {
    const response = await api.post<HumanReview>('/reviews', data);
    if (response.data) {
      writeLocalReviews(mergeReviews([response.data], readLocalReviews()));
      return response.data;
    }
  } catch {
    // Keep a browser-persistent review if the API is offline.
  }
  const localReview: HumanReview = {
    ...data,
    _id: `local-${Date.now()}`,
    createdAt: new Date().toISOString(),
  };
  writeLocalReviews(mergeReviews([localReview], readLocalReviews()));
  return localReview;
};

export const getAuditLogs = async (): Promise<AuditLog[]> => {
  try {
    const response = await api.get<AuditLog[]>('/audit');
    if (Array.isArray(response.data)) return response.data;
  } catch {
    // Derive a local audit view from the saved review decisions.
  }
  return readLocalReviews().map((review) => ({
    _id: review._id,
    caseId: review.caseId,
    decision: review.decision,
    reviewerNotes: review.reviewerNotes,
    correctedDiagnosis: review.correctedDiagnosis,
    aiConfidence: review.aiConfidence,
    createdAt: review.createdAt,
  }));
};

export const getEvaluation = async (): Promise<EvaluationData> => {
  try {
    const response = await api.get<EvaluationData>('/evaluation');
    if (response.data) return response.data;
  } catch {
    // Use actual locally recorded reviews if the API is unavailable.
  }
  const reviews = readLocalReviews();
  return {
    totalReviews: reviews.length,
    reviewedCases: new Set(reviews.map((review) => review.caseId)).size,
    decisionCounts: {
      approved: reviews.filter((review) => review.decision === 'approved').length,
      corrected: reviews.filter((review) => review.decision === 'corrected').length,
      rejected: reviews.filter((review) => review.decision === 'rejected').length,
    },
    correctedExamples: reviews.filter((review) => review.decision === 'corrected'),
  };
};

export const troubleshootLog = async (log: string, symptom?: string): Promise<Diagnosis> => {
  try {
    const response = await api.post<Diagnosis>('/troubleshoot', { log, symptom });
    if (response.data && response.data.root_cause) {
      return response.data;
    }
  } catch (err) {
    console.warn('[NetPulse AI] Troubleshoot API offline, executing local diagnostic engine:', err);
  }
  return analyzeCiscoLog(log, symptom);
};

export default api;
