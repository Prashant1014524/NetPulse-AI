import mongoose, { Schema } from 'mongoose';
import { turnSchema } from './chatTurn';

export const transitions: Record<string, string[]> = {
  open: ['investigating'],
  investigating: ['awaiting_information', 'resolved'],
  awaiting_information: ['investigating', 'resolved'],
  resolved: ['closed', 'investigating'],
  closed: ['investigating'],
};
const resolutionSchema = new Schema({
  notes: { type: String, required: true },
  evidence: { type: String, required: true },
  verifiedAt: { type: Date, required: true },
}, { _id: false });
const incidentSchema = new Schema({
  ownerId: { type: String, required: true },
  chatId: { type: String, required: true },
  title: { type: String, required: true },
  status: { type: String, enum: Object.keys(transitions), default: 'open', required: true },
  evidence: turnSchema,
  suggestions: [{ _id: false, text: String, sources: [Number] }],
  resolution: resolutionSchema,
  revision: { type: Number, default: 0, required: true },
  timeline: [{ _id: false, status: String, at: Date, resolution: resolutionSchema }],
}, { timestamps: true });
incidentSchema.index({ ownerId: 1, chatId: 1 }, { unique: true });
incidentSchema.index({ ownerId: 1, updatedAt: -1 });
export const Incident = mongoose.model('Incident', incidentSchema);
