export type Severity = 'critical' | 'high' | 'medium' | 'low';
export type Confidence = 'high' | 'medium' | 'low';
export type ReviewDecision = 'approved' | 'corrected' | 'rejected';

export interface NetworkCase {
  caseId: string;
  symptom: string;
  topology: string;
  showOutput: string;
  category: string;
  severity: Severity;
  osiLayer: string;
  concept: string;
  expectedFault: string;
}

export interface CheckerFinding {
  rule: string;
  severity: string;
  message: string;
  evidence: string;
  recommendation: string;
}

export interface Diagnosis {
  _id?: string;
  caseId: string;
  root_cause: string;
  confidence: Confidence;
  evidence: string[];
  osi_layer: string;
  concept: string;
  next_command?: string;
  fix_steps: string[];
  verification_steps?: string;
  checkerFindings: CheckerFinding[];
  relatedCases?: { caseId: string; concept: string; symptom: string }[];
  knowledgeSources?: { documentId: string; title: string; excerpt: string }[];
  mode: 'ai' | 'demo';
  model?: string;
  cached?: boolean;
}

export interface HumanReview {
  _id?: string;
  caseId: string;
  diagnosisId?: string;
  decision: ReviewDecision;
  reviewerNotes?: string;
  correctedDiagnosis?: string;
  aiConfidence?: Confidence;
  createdAt?: string;
}

export interface DashboardStats {
  totalCases: number;
  totalReviews: number;
  reviewedCases: number;
  reviewStats: { approved: number; corrected: number; rejected: number; total: number };
  responsibleAI: { totalAuditEntries: number; humanOverrides: number; overrideRate: string };
  categoryBreakdown: Record<string, number>;
  severityBreakdown: Record<string, number>;
  osiBreakdown: Record<string, number>;
}

export interface AuditLog {
  _id?: string;
  caseId: string;
  action?: ReviewDecision;
  decision: ReviewDecision;
  reviewerNotes?: string;
  correctedDiagnosis?: string;
  aiConfidence?: Confidence;
  humanOverride?: boolean;
  details?: string;
  createdAt?: string;
}

export interface EvaluationData {
  totalReviews: number;
  reviewedCases: number;
  decisionCounts: { approved: number; corrected: number; rejected: number };
  correctedExamples: HumanReview[];
}
