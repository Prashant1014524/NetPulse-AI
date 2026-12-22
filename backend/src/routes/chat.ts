import { Router } from 'express';
import mongoose, { Schema, isValidObjectId } from 'mongoose';
import { findKnowledgeSources } from './knowledge';
import { generateKnowledgeAnswer } from '../services/knowledgeAnswer';
import { turnSchema } from '../models/chatTurn';
import { checkLabLog, PythonServiceError } from '../services/aiService';
import { findVerifiedIncidents } from '../services/incidentSearch';
import { runTroubleshootingWorkflow } from '../services/troubleshootingWorkflow';

const chatSchema = new Schema({
  ownerId: { type: String, required: true },
  title: { type: String, required: true },
  turns: [turnSchema],
}, { timestamps: true });
chatSchema.index({ ownerId: 1, updatedAt: -1 });
const Chat = mongoose.model('TroubleshootingChat', chatSchema);
export function findOwnedChat(id: string, ownerId: string) {
  return Chat.findOne({ _id: id, ownerId }).select('title turns').lean();
}
const router = Router();

router.get('/', async (_req, res) => {
  try {
    res.json(await Chat.find({ ownerId: res.locals.ownerId }).select('title updatedAt').sort({ updatedAt: -1 }).limit(100));
  } catch { res.sendStatus(503); }
});

router.post('/', async (_req, res) => {
  try {
    const chat = await Chat.create({ title: 'New conversation', ownerId: res.locals.ownerId });
    res.status(201).json({ _id: chat._id, title: chat.title, turns: [] });
  } catch { res.sendStatus(503); }
});

router.get('/:id', async (req, res) => {
  if (!isValidObjectId(req.params.id)) { res.sendStatus(404); return; }
  try {
    const chat = await Chat.findOne({ _id: req.params.id, ownerId: res.locals.ownerId }).select('title turns');
    if (!chat) { res.sendStatus(404); return; }
    res.json(chat);
  } catch { res.sendStatus(503); }
});

router.delete('/:id', async (req, res) => {
  if (!isValidObjectId(req.params.id)) { res.sendStatus(404); return; }
  try {
    const result = await Chat.deleteOne({ _id: req.params.id, ownerId: res.locals.ownerId });
    res.sendStatus(result.deletedCount ? 204 : 404);
  } catch { res.sendStatus(503); }
});

router.post('/:id/turns', async (req, res) => {
  if (!isValidObjectId(req.params.id)) { res.sendStatus(404); return; }
  const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
  if (!question || question.length > 500) { res.status(400).json({ error: 'Enter a question up to 500 characters.' }); return; }
  const log = req.body?.log ?? '';
  const afterLog = req.body?.afterLog ?? '';
  const telemetry = req.body?.telemetry;
  if (typeof log !== 'string' || log.length > 20_000 || typeof afterLog !== 'string' || afterLog.length > 20_000) {
    res.status(400).json({ error: 'Lab logs must be text up to 20,000 characters.' }); return;
  }
  const workflowEnabled = process.env.RAG_ENABLED === 'true';
  if (!workflowEnabled && (afterLog.trim() || telemetry !== undefined)) {
    res.status(400).json({ error: 'Start the RAG profile to use verification logs or telemetry.' }); return;
  }
  const filter = { _id: req.params.id, ownerId: res.locals.ownerId };
  try {
    const chat = await Chat.findOne(filter);
    if (!chat) { res.sendStatus(404); return; }
    if (chat.turns.length >= 50) { res.status(409).json({ error: 'Start a new conversation after 50 turns.' }); return; }
    const previousQuestions = chat.turns.slice(-3).map(turn => turn.question);
    const graph = workflowEnabled ? await runTroubleshootingWorkflow(filter.ownerId,
      { question, log, afterLog, history: previousQuestions, telemetry }, res.locals.requestId) : undefined;
    const [initialSources, rules, relatedIncidents] = graph ? [
      graph.sources,
      log.trim() ? { findings: graph.ruleFindings || [], events: graph.logEvents || [] } : undefined,
      graph.relatedIncidents,
    ] : await Promise.all([
      findKnowledgeSources(filter.ownerId, question, true, res.locals.requestId, previousQuestions),
      log.trim() ? checkLabLog(log, question, res.locals.requestId).catch(() => null) : undefined,
      findVerifiedIncidents(filter.ownerId, question),
    ]);
    const ruleFindings = (rules?.findings || []).filter(finding => finding.rule !== 'NO_DETERMINISTIC_MATCH')
      .map(({ rule, message, evidence, severity }) => ({ rule, message, evidence: evidence.slice(0, 500), severity }));
    let sources = initialSources;
    const claims = req.body?.generate === true
      ? await generateKnowledgeAnswer(question, sources.map(source => source.excerpt), undefined, undefined, previousQuestions,
        ruleFindings.map(finding => finding.rule + ': ' + finding.message))
      : undefined;
    if (claims?.length === 0) sources = [];
    let workflow;
    if (graph) {
      const { sources: _, relatedIncidents: _incidents, ruleFindings: _findings, logEvents: _events, ...report } = graph;
      workflow = report;
    }
    const turn = { question, sources, claims: claims || [], ruleFindings, relatedIncidents, logEvents: rules?.events || [],
      ...(workflow ? { workflow } : {}),
      ...(rules !== undefined ? { ruleStatus: rules === null ? 'unavailable' : 'checked' } : {}),
      mode: sources.length === 0 ? 'insufficient_evidence' : claims ? 'generated' : 'extractive' };
    // Compare the turn count so simultaneous requests cannot overwrite the same conversation state.
    const updated = await Chat.findOneAndUpdate({ ...filter, turns: { $size: chat.turns.length } },
      { $push: { turns: turn }, $set: { title: chat.turns.length ? chat.title : question.slice(0, 80) } },
      { returnDocument: 'after' }).select('title turns');
    if (!updated) { res.status(409).json({ error: 'Conversation changed. Reopen it and retry.' }); return; }
    res.json(updated);
  } catch (error) {
    if (error instanceof PythonServiceError && error.status === 422) {
      res.status(400).json({ error: 'Use 12–480 earlier readings and one current reading with valid values and increasing timestamps.' });
    } else res.sendStatus(503);
  }
});

export default router;
