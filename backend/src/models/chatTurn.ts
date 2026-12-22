import { Schema } from 'mongoose';

export const turnSchema = new Schema({
  question: { type: String, required: true },
  mode: { type: String, enum: ['generated', 'extractive', 'insufficient_evidence'], required: true },
  claims: [{ _id: false, text: String, sources: [Number] }],
  sources: [{ _id: false, documentId: String, title: String, page: Number, excerpt: { type: String, required: true } }],
  ruleStatus: { type: String, enum: ['checked', 'unavailable'] },
  ruleFindings: [{ _id: false, rule: String, severity: String, message: String, evidence: String }],
  logEvents: [{ _id: false, facility: String, severity: Number, event: String, timestamp: String, interface: String }],
  relatedIncidents: [{ _id: false, incidentId: String, title: String, resolution: String }],
  workflow: Schema.Types.Mixed,
}, { _id: false });
