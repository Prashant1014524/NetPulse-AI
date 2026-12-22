import { Router } from 'express';
import { isValidObjectId } from 'mongoose';
import { findOwnedChat } from './chat';
import { Incident, transitions } from '../models/Incident';
import { generateKnowledgeAnswer } from '../services/knowledgeAnswer';

const router = Router();

router.get('/', async (_req, res) => {
  try {
    res.json(await Incident.find({ ownerId: res.locals.ownerId }).select('title status updatedAt').sort({ updatedAt: -1 }).limit(100));
  } catch { res.sendStatus(503); }
});

router.post('/', async (req, res) => {
  const { chatId } = req.body || {};
  if (typeof chatId !== 'string' || !isValidObjectId(chatId)) { res.sendStatus(404); return; }
  const ownerId = res.locals.ownerId;
  try {
    const chat = await findOwnedChat(chatId, ownerId);
    if (!chat) { res.sendStatus(404); return; }
    const latest = chat.turns[chat.turns.length - 1];
    if (!latest) { res.status(400).json({ error: 'Send a troubleshooting question before creating an incident.' }); return; }
    const evidence = chat.turns.slice().reverse().find(turn => turn.sources.length > 0) ?? latest;
    await Incident.init();
    const incident = await Incident.findOneAndUpdate({ ownerId, chatId }, {
      $setOnInsert: { ownerId, chatId, title: chat.title, evidence,
        timeline: [{ status: 'open', at: new Date() }] },
    }, { returnDocument: 'after', upsert: true });
    res.json({ _id: incident?._id });
  } catch (error) {
    if ((error as { code?: number }).code === 11000) {
      const existing = await Incident.findOne({ ownerId, chatId }).select('_id').catch(() => null);
      if (existing) { res.json({ _id: existing._id }); return; }
    }
    res.sendStatus(503);
  }
});

router.get('/:id', async (req, res) => {
  if (!isValidObjectId(req.params.id)) { res.sendStatus(404); return; }
  try {
    const incident = await Incident.findOne({ _id: req.params.id, ownerId: res.locals.ownerId }).select('-ownerId');
    if (!incident) { res.sendStatus(404); return; }
    res.json(incident);
  } catch { res.sendStatus(503); }
});

router.patch('/:id/status', async (req, res) => {
  if (!isValidObjectId(req.params.id)) { res.sendStatus(404); return; }
  const filter = { _id: req.params.id, ownerId: res.locals.ownerId };
  const { status } = req.body || {};
  try {
    const incident = await Incident.findOne(filter);
    if (!incident) { res.sendStatus(404); return; }
    if (typeof status !== 'string' || !transitions[incident.status].includes(status)) {
      res.status(409).json({ error: 'This status change is unavailable.' }); return;
    }
    const now = new Date();
    let resolution;
    if (status === 'resolved') {
      const notes = typeof req.body.notes === 'string' ? req.body.notes.trim() : '';
      const evidence = typeof req.body.verificationEvidence === 'string' ? req.body.verificationEvidence.trim() : '';
      if (req.body.verified !== true || !notes || !evidence || notes.length > 4000 || evidence.length > 4000) {
        res.status(400).json({ error: 'Enter resolution notes and verification evidence, then confirm verification.' }); return;
      }
      resolution = { notes, evidence, verifiedAt: now };
    }
    const updated = await Incident.findOneAndUpdate({ ...filter, revision: incident.revision }, {
      $set: { status, ...(resolution ? { resolution } : {}) },
      ...(status === 'investigating' ? { $unset: { resolution: 1 } } : {}),
      $inc: { revision: 1 },
      $push: { timeline: { status, at: now, ...(resolution ? { resolution } : {}) } },
    }, { returnDocument: 'after', runValidators: true }).select('-ownerId');
    if (!updated) { res.status(409).json({ error: 'The incident changed. Reopen it and try again.' }); return; }
    res.json(updated);
  } catch { res.sendStatus(503); }
});

router.post('/:id/suggestions', async (req, res) => {
  if (!isValidObjectId(req.params.id)) { res.sendStatus(404); return; }
  const filter = { _id: req.params.id, ownerId: res.locals.ownerId };
  try {
    const incident = await Incident.findOne(filter);
    if (!incident) { res.sendStatus(404); return; }
    const excerpts = incident.evidence?.sources.map(source => source.excerpt) || [];
    const suggestions = await generateKnowledgeAnswer(
      `Suggest non-invasive verification checks for this lab incident: ${incident.title}`, excerpts,
    );
    if (!suggestions?.length) {
      res.status(422).json({ error: 'No AI suggestions available. Check the model settings and the cited evidence.' }); return;
    }
    const updated = await Incident.findOneAndUpdate({ ...filter, revision: incident.revision }, {
      $set: { suggestions }, $inc: { revision: 1 },
    }, { returnDocument: 'after' }).select('-ownerId');
    if (!updated) { res.status(409).json({ error: 'The incident changed. Reopen it and try again.' }); return; }
    res.json(updated);
  } catch { res.sendStatus(503); }
});

export default router;
