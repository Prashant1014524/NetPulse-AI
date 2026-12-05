import { Request, Response } from 'express';
import HumanReview from '../models/HumanReview';
import ResponsibleAILog from '../models/ResponsibleAILog';
import { appendRecord, auditFile, readRecords, reviewFile } from '../storage/fileStore';

export const inMemoryReviews: Record<string, unknown>[] = [];
export const inMemoryAuditLog: Record<string, unknown>[] = [];

function mergeRecords(primary: Record<string, unknown>[], fallback: Record<string, unknown>[]): Record<string, unknown>[] {
  const merged = new Map<string, Record<string, unknown>>();
  for (const record of [...primary, ...fallback]) {
    const key = String(record._id || `${record.caseId}|${record.decision || record.action}|${record.createdAt || ''}`);
    merged.set(key, record);
  }
  return [...merged.values()].sort((a, b) => Date.parse(String(b.createdAt || '')) - Date.parse(String(a.createdAt || '')));
}

export async function listReviewRecords(databaseConnected: boolean): Promise<Record<string, unknown>[]> {
  if (databaseConnected) {
    try {
      const databaseRecords = await HumanReview.find().sort({ createdAt: -1 }).lean() as Record<string, unknown>[];
      return mergeRecords(databaseRecords, await readRecords<Record<string, unknown>>(reviewFile));
    } catch (error) {
      console.warn('Could not read review history from MongoDB:', (error as Error).message);
    }
  }
  try {
    const records = await readRecords<Record<string, unknown>>(reviewFile);
    return records.length ? records : inMemoryReviews;
  } catch (error) {
    console.warn('Could not read review history from file:', (error as Error).message);
    return inMemoryReviews;
  }
}

export async function listAuditRecords(databaseConnected: boolean): Promise<Record<string, unknown>[]> {
  if (databaseConnected) {
    try {
      const databaseRecords = await ResponsibleAILog.find().sort({ createdAt: -1 }).lean() as Record<string, unknown>[];
      return mergeRecords(databaseRecords, await readRecords<Record<string, unknown>>(auditFile));
    } catch (error) {
      console.warn('Could not read audit history from MongoDB:', (error as Error).message);
    }
  }
  try {
    const records = await readRecords<Record<string, unknown>>(auditFile);
    return records.length ? records : inMemoryAuditLog;
  } catch (error) {
    console.warn('Could not read audit history from file:', (error as Error).message);
    return inMemoryAuditLog;
  }
}

async function saveWithFallback<T extends Record<string, unknown>>(
  databaseConnected: boolean,
  saveToDatabase: (record: T) => Promise<Record<string, unknown>>,
  record: T,
  filePath: string,
  memory: Record<string, unknown>[],
): Promise<Record<string, unknown>> {
  if (databaseConnected) {
    try {
      return await saveToDatabase(record);
    } catch (error) {
      console.warn('MongoDB write failed; saving record to disk:', (error as Error).message);
    }
  }
  try {
    await appendRecord(filePath, record);
  } catch (error) {
    console.error('Persistent review fallback failed:', (error as Error).message);
    memory.unshift(record);
  }
  return record;
}

export async function submitReview(req: Request, res: Response): Promise<void> {
  try {
    const body = req.body as Record<string, unknown>;
    const caseId = typeof body.caseId === 'string' ? body.caseId.trim() : '';
    const decision = body.decision;
    if (!caseId || !['approved', 'corrected', 'rejected'].includes(String(decision))) {
      res.status(400).json({ error: 'A caseId and decision (approved, corrected, or rejected) are required.' });
      return;
    }
    if (typeof body.reviewerNotes === 'string' && body.reviewerNotes.length > 4000) {
      res.status(400).json({ error: 'Reviewer notes must be 4,000 characters or fewer.' });
      return;
    }
    if (typeof body.correctedDiagnosis === 'string' && body.correctedDiagnosis.length > 4000) {
      res.status(400).json({ error: 'Corrected diagnosis must be 4,000 characters or fewer.' });
      return;
    }

    const reviewData = {
      caseId,
      diagnosisId: typeof body.diagnosisId === 'string' ? body.diagnosisId : undefined,
      decision: decision as 'approved' | 'corrected' | 'rejected',
      reviewerNotes: typeof body.reviewerNotes === 'string' ? body.reviewerNotes.trim() : '',
      correctedDiagnosis: typeof body.correctedDiagnosis === 'string' ? body.correctedDiagnosis.trim() : '',
      reviewerName: typeof body.reviewerName === 'string' && body.reviewerName.trim() ? body.reviewerName.trim().slice(0, 120) : 'Anonymous Reviewer',
      createdAt: new Date(),
    };

    const savedReview = await saveWithFallback(
      req.app.locals.dbConnected,
      async (record) => (await new HumanReview(record).save()).toObject() as Record<string, unknown>,
      reviewData,
      reviewFile,
      inMemoryReviews,
    );
    const auditData = {
      caseId,
      diagnosisId: reviewData.diagnosisId,
      reviewId: String(savedReview._id || `local-${Date.now()}`),
      action: reviewData.decision,
      aiConfidence: typeof body.aiConfidence === 'string' ? body.aiConfidence : 'unknown',
      humanOverride: reviewData.decision !== 'approved',
      reviewerName: reviewData.reviewerName,
      details: reviewData.decision === 'corrected'
        ? `Human corrected AI diagnosis: ${reviewData.correctedDiagnosis}`
        : reviewData.decision === 'rejected'
          ? `Human rejected AI diagnosis: ${reviewData.reviewerNotes}`
          : 'Human approved AI diagnosis',
      createdAt: new Date(),
    };
    await saveWithFallback(
      req.app.locals.dbConnected,
      async (record) => (await new ResponsibleAILog(record).save()).toObject() as Record<string, unknown>,
      auditData,
      auditFile,
      inMemoryAuditLog,
    );
    res.status(201).json(savedReview);
  } catch (error) {
    console.error('submitReview error:', (error as Error).message);
    res.status(500).json({ error: 'Failed to save review.' });
  }
}

export async function getAllReviews(req: Request, res: Response): Promise<void> {
  try {
    res.json(await listReviewRecords(req.app.locals.dbConnected));
  } catch (error) {
    console.error('getAllReviews error:', (error as Error).message);
    res.status(500).json({ error: 'Could not load reviews.' });
  }
}

export async function getAuditLog(req: Request, res: Response): Promise<void> {
  try {
    res.json(await listAuditRecords(req.app.locals.dbConnected));
  } catch (error) {
    console.error('getAuditLog error:', (error as Error).message);
    res.status(500).json({ error: 'Could not load audit history.' });
  }
}
