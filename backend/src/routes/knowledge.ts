import { createHash } from 'node:crypto';
import { Router } from 'express';
import mongoose, { Schema, isValidObjectId } from 'mongoose';
import { extractPDF, PythonServiceError, requestPython, SourcePage } from '../services/aiService';
import { generateKnowledgeAnswer } from '../services/knowledgeAnswer';

const schema = new Schema({
  ownerId: { type: String, required: true },
  title: { type: String, required: true },
  content: { type: String, required: true },
  digest: { type: String, required: true },
  pages: { type: [new Schema<SourcePage>({ page: Number, text: String }, { _id: false })], default: undefined },
}, { timestamps: true });
schema.index({ ownerId: 1, digest: 1 }, { unique: true });
schema.index({ ownerId: 1, content: 'text' }, { default_language: 'none', language_override: 'searchLanguage' });
const Document = mongoose.model('KnowledgeDocument', schema);
const router = Router();
const semanticEnabled = process.env.RAG_ENABLED === 'true';
const ragPath = '/api/v1/rag/';
export type SemanticSource = { documentId: string; title: string; excerpt: string; page?: number; retrieval?: 'hybrid' };
type SemanticResponse = { sources: SemanticSource[]; missing: string[] };

async function semanticSearch(owner: string, question: string, ids: string[],
  requestId: string, pdfOnly = false, excludeCase?: string, history: string[] = []): Promise<SemanticResponse> {
  const body = await requestPython(ragPath + 'search', {
    owner, question, ids, pdf_only: pdfOnly, exclude_case: excludeCase, history,
  }, requestId) as SemanticResponse;
  if (!Array.isArray(body?.sources) || !Array.isArray(body.missing)) throw new Error('Invalid semantic search response');
  return body;
}

async function indexDocument(ownerId: string, id: string, title: string, content: string,
  pages: SourcePage[] | undefined, requestId: string) {
  await requestPython(ragPath + 'index', {
    owner: ownerId, document_id: id, title, pages: pages?.length ? pages : [{ text: content }],
  }, requestId);
}

export async function publicKnowledge(question: string, caseId: string, requestId: string): Promise<SemanticSource[]> {
  if (!semanticEnabled) return [];
  try { return (await semanticSearch('public', question, [], requestId, false, caseId)).sources; }
  catch { return []; }
}

router.get('/documents', async (_req, res) => {
  try {
    res.json(await Document.find({ ownerId: res.locals.ownerId }).select('title createdAt').sort({ createdAt: -1 }).limit(100));
  } catch { res.sendStatus(503); }
});

router.post('/documents', async (req, res) => {
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  let content = typeof req.body?.content === 'string' ? req.body.content.trim().replace(/\r\n/g, '\n') : '';
  const pdf = req.body?.pdfBase64;
  const pdfUpload = pdf !== undefined;
  if (!title || title.length > 160 || (pdfUpload
    ? typeof pdf !== 'string' || pdf.length < 4 || pdf.length > 240_000 || content.length > 0
    : !content || Buffer.byteLength(content) > 60_000)) {
    res.status(400).json({ error: 'Provide a title and either text up to 60 KB or a PDF up to 180 KB.' });
    return;
  }
  try {
    await Document.init();
    const pages = pdfUpload ? await extractPDF(pdf, res.locals.requestId) : undefined;
    if (pages) content = pages.map(page => page.text).join('\n');
    const digest = createHash('sha256').update(pages ? JSON.stringify(pages) : content).digest('hex');
    const doc = await Document.create({ ownerId: res.locals.ownerId, title, content, digest, pages });
    if (semanticEnabled) {
      await indexDocument(res.locals.ownerId, String(doc._id), title, content, pages, res.locals.requestId)
        .catch(() => console.warn('Semantic index unavailable for upload', res.locals.requestId));
    }
    res.status(201).json({ _id: doc._id, title: doc.title });
  } catch (error) {
    if ((error as { code?: number }).code === 11000) res.status(409).json({ error: 'You already uploaded this document.' });
    else if (error instanceof PythonServiceError && error.status === 422)
      res.status(422).json({ error: 'Use an unencrypted PDF with selectable text, up to 30 pages.' });
    else res.sendStatus(503);
  }
});

router.get('/documents/:id', async (req, res) => {
  if (!isValidObjectId(req.params.id)) { res.sendStatus(404); return; }
  try {
    const doc = await Document.findOne({ _id: req.params.id, ownerId: res.locals.ownerId }).select('title content pages');
    if (!doc) { res.sendStatus(404); return; }
    if (req.query.page !== undefined) {
      const page = doc.pages?.find(item => String(item.page) === req.query.page);
      if (!page) { res.sendStatus(404); return; }
      res.json({ _id: doc._id, title: doc.title, content: page.text, page: page.page });
      return;
    }
    res.json({ _id: doc._id, title: doc.title, content: doc.content });
  } catch { res.sendStatus(503); }
});

router.delete('/documents/:id', async (req, res) => {
  if (!isValidObjectId(req.params.id)) { res.sendStatus(404); return; }
  try {
    const result = await Document.deleteOne({ _id: req.params.id, ownerId: res.locals.ownerId });
    if (result.deletedCount && semanticEnabled) {
      await requestPython(ragPath + 'delete', { owner: res.locals.ownerId, document_id: req.params.id }, res.locals.requestId)
        .catch(() => console.warn('Semantic cleanup deferred', res.locals.requestId));
    }
    res.sendStatus(result.deletedCount ? 204 : 404);
  } catch { res.sendStatus(503); }
});

const stop = new Set('what which when where how why does with from about please explain could would should this that have tell show help your can are for the and you use'.split(' '));
export const terms = (value: string) => (value.toLowerCase().match(/[a-z0-9][a-z0-9/.-]{2,}/g) || [])
  .map(word => word.replace(/[.-]+$/, '')).filter(word => !stop.has(word));

export async function findKnowledgeSources(ownerId: string, queryText: string, pdfOnly = false,
  requestId = 'knowledge', history: string[] = []): Promise<SemanticSource[]> {
  if (semanticEnabled) {
    try {
      const owned = { ownerId, ...(pdfOnly ? { 'pages.0': { $exists: true } } : {}) };
      const ids = (await Document.find(owned).select('_id').sort({ createdAt: -1 }).limit(100)).map(item => String(item._id));
      let result = await semanticSearch(ownerId, queryText, ids, requestId, pdfOnly, undefined, history);
      if (result.missing.length) {
        const missing = await Document.find({ ...owned, _id: { $in: result.missing.slice(0, 4) } }).lean();
        for (const doc of missing) {
          await indexDocument(ownerId, String(doc._id), doc.title, doc.content, doc.pages ?? undefined, requestId);
        }
        result = await semanticSearch(ownerId, queryText, ids, requestId, pdfOnly, undefined, history);
      }
      const authorized = new Set((await Document.find({ ...owned, _id: { $in: result.sources.map(source => source.documentId) } })
        .select('_id')).map(doc => String(doc._id)));
      const sources = result.sources.filter(source => authorized.has(source.documentId))
        .map(source => ({ ...source, retrieval: 'hybrid' as const }));
      return sources;
    } catch { console.warn('Semantic search unavailable, using keyword retrieval', requestId); }
  }
  const query = [...new Set(terms([queryText, ...history.slice().reverse()].join(' ')))].slice(0, 24);
    await Document.init();
    const docs = query.length ? await Document.find({
      ownerId, ...(pdfOnly ? { "pages.0": { $exists: true } } : {}), $text: { $search: query.join(' '), $language: 'none' },
    }, { score: { $meta: 'textScore' }, title: 1, content: 1, pages: 1 }).sort({ score: { $meta: 'textScore' } }).limit(8).lean() : [];
    return docs.flatMap(doc => (doc.pages?.length ? doc.pages : [{ page: undefined, text: doc.content }])
      .flatMap(({ page, text }) => text.split(/\n\s*\n|(?<=[.!?])\s+/).flatMap(part => {
      const passages = part.trim().match(/[\s\S]{1,450}/g) || [];
      return passages.map(excerpt => {
        const words = new Set(terms(excerpt));
        return { documentId: String(doc._id), title: doc.title, page, excerpt, score: query.filter(word => words.has(word)).length };
      });
    }))).filter(source => source.score >= (query.length > 1 ? 2 : 1))
      .sort((a, b) => b.score - a.score).slice(0, 3)
      .map(({ documentId, title, page, excerpt }) => ({ documentId, title, page, excerpt }));
}

router.post('/answer', async (req, res) => {
  const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
  if (!question || question.length > 500) { res.status(400).json({ error: 'Enter a question up to 500 characters.' }); return; }
  try {
    const sources = await findKnowledgeSources(res.locals.ownerId, question, false, res.locals.requestId);
    const claims = req.body?.generate === true ? await generateKnowledgeAnswer(question, sources.map(source => source.excerpt)) : undefined;
    if (claims?.length === 0) {
      res.json({ status: 'insufficient_evidence', sources: [] });
      return;
    }
    res.json({ status: sources.length ? 'supported' : 'insufficient_evidence', sources,
      ...(req.body?.generate === true && sources.length ? { mode: claims ? 'generated' : 'extractive', claims } : {}) });
  } catch { res.sendStatus(503); }
});

export default router;
