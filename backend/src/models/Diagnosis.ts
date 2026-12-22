import mongoose, { Schema } from 'mongoose';
import type { RelatedCase } from '../types';
import type { SemanticSource } from '../routes/knowledge';

export interface IDiagnosis {
  ownerId: string;
  caseId: string;
  root_cause: string;
  confidence: 'high' | 'medium' | 'low';
  evidence: string[];
  osi_layer?: string;
  concept?: string;
  next_command?: string;
  fix_steps: string[];
  verification_steps?: string;
  checkerFindings: Record<string, unknown>[];
  relatedCases?: RelatedCase[];
  knowledgeSources?: SemanticSource[];
  mode: 'ai' | 'demo';
  model?: string;
}

const relatedCaseSchema = new Schema<RelatedCase>({
  caseId: { type: String, required: true },
  concept: { type: String, required: true },
  symptom: { type: String, required: true },
}, { _id: false });

const diagnosisSchema = new Schema<IDiagnosis>({
  ownerId: { type: String, required: true, index: true },
  caseId: { type: String, required: true },
  root_cause: { type: String, required: true },
  confidence: { type: String, enum: ['high', 'medium', 'low'], required: true },
  evidence: [String],
  osi_layer: String,
  concept: String,
  next_command: String,
  fix_steps: [String],
  verification_steps: String,
  checkerFindings: [Object],
  relatedCases: { type: [relatedCaseSchema], default: undefined },
  knowledgeSources: [{ _id: false, documentId: String, title: String, excerpt: String, page: Number }],
  mode: { type: String, enum: ['ai', 'demo'], default: 'demo' },
  model: String
}, { timestamps: true });

export default mongoose.models.Diagnosis || mongoose.model<IDiagnosis>('Diagnosis', diagnosisSchema);
