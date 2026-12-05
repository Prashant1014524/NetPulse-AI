import { Request, Response } from 'express';
import { listReviewRecords } from './reviewController';

export async function getEvaluation(req: Request, res: Response): Promise<void> {
  try {
    const reviews = await listReviewRecords(req.app.locals.dbConnected);
    const decisionCounts = reviews.reduce<Record<string, number>>((counts, review) => {
      const decision = String(review.decision || 'unknown');
      counts[decision] = (counts[decision] || 0) + 1;
      return counts;
    }, {});
    const correctedExamples = reviews.filter((review) => review.decision === 'corrected');
    res.json({
      totalReviews: reviews.length,
      reviewedCases: new Set(reviews.map((review) => String(review.caseId || '')).filter(Boolean)).size,
      decisionCounts: {
        approved: decisionCounts.approved || 0,
        corrected: decisionCounts.corrected || 0,
        rejected: decisionCounts.rejected || 0,
      },
      correctedExamples,
    });
  } catch (error) {
    console.error('getEvaluation error:', (error as Error).message);
    res.status(500).json({ error: 'Failed to load review evaluation.' });
  }
}
