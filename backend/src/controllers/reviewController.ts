import { Request, Response } from 'express';
import HumanReview from '../models/HumanReview';
import ResponsibleAILog from '../models/ResponsibleAILog';
import Diagnosis from '../models/Diagnosis';
import { isValidObjectId } from 'mongoose';

export function listReviewRecords(ownerId: string) {
  return HumanReview.find({ ownerId }).sort({ createdAt: -1 }).lean();
}

export function listAuditRecords(ownerId: string) {
  return ResponsibleAILog.find({ ownerId }).sort({ createdAt: -1 }).lean();
}

export async function submitReview(req: Request, res: Response): Promise<void> {
  try {
    const body = (req.body || {}) as Record<string, unknown>;
    const caseId = typeof body.caseId === 'string' ? body.caseId.trim() : '';
    const decision = body.decision;
    if (!caseId || typeof decision !== 'string' || !['approved', 'corrected', 'rejected'].includes(decision)) {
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

    const ownerId = res.locals.ownerId;
    if (body.diagnosisId !== undefined && (typeof body.diagnosisId !== 'string' ||
        !isValidObjectId(body.diagnosisId) ||
        !await Diagnosis.exists({ _id: body.diagnosisId, ownerId, caseId }))) {
      res.status(404).json({ error: 'Diagnosis not found.' });
      return;
    }
    const reviewData = {
      ownerId,
      caseId,
      diagnosisId: typeof body.diagnosisId === 'string' ? body.diagnosisId : undefined,
      decision: decision as 'approved' | 'corrected' | 'rejected',
      reviewerNotes: typeof body.reviewerNotes === 'string' ? body.reviewerNotes.trim() : '',
      correctedDiagnosis: typeof body.correctedDiagnosis === 'string' ? body.correctedDiagnosis.trim() : '',
      reviewerName: typeof body.reviewerName === 'string' && body.reviewerName.trim() ? body.reviewerName.trim().slice(0, 120) : 'Anonymous Reviewer',
      createdAt: new Date(),
    };

    const savedReview = await HumanReview.create(reviewData);
    const auditData = {
      ownerId,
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
    await ResponsibleAILog.create(auditData);
    res.status(201).json(savedReview);
  } catch (error) {
    console.error('submitReview error:', (error as Error).message);
    res.status(500).json({ error: 'Failed to save review.' });
  }
}

export async function getAllReviews(req: Request, res: Response): Promise<void> {
  try {
    res.json(await listReviewRecords(res.locals.ownerId));
  } catch (error) {
    console.error('getAllReviews error:', (error as Error).message);
    res.status(500).json({ error: 'Could not load reviews.' });
  }
}

export async function getAuditLog(req: Request, res: Response): Promise<void> {
  try {
    res.json(await listAuditRecords(res.locals.ownerId));
  } catch (error) {
    console.error('getAuditLog error:', (error as Error).message);
    res.status(500).json({ error: 'Could not load audit history.' });
  }
}
