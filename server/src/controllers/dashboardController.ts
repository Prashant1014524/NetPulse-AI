import { Request, Response } from 'express';
import fs from 'fs/promises';
import path from 'path';
import Case from '../models/Case';
import { NetworkCase } from '../types/index';
import { listAuditRecords, listReviewRecords } from './reviewController';

async function loadCases(databaseConnected: boolean): Promise<NetworkCase[]> {
  if (databaseConnected) {
    try {
      const stored = await Case.find().sort({ caseId: 1 }).lean();
      if (stored.length) return stored as unknown as NetworkCase[];
    } catch (error) {
      console.warn('Could not read cases from MongoDB:', (error as Error).message);
    }
  }
  const casesPath = path.join(__dirname, '..', '..', '..', 'data', 'cases.json');
  const content = await fs.readFile(casesPath, 'utf8');
  return JSON.parse(content) as NetworkCase[];
}

export async function getDashboardStats(req: Request, res: Response): Promise<void> {
  try {
    const [cases, reviews, auditLogs] = await Promise.all([
      loadCases(req.app.locals.dbConnected),
      listReviewRecords(req.app.locals.dbConnected),
      listAuditRecords(req.app.locals.dbConnected),
    ]);
    const countBy = (values: string[]) => values.reduce<Record<string, number>>((counts, value) => {
      counts[value] = (counts[value] || 0) + 1;
      return counts;
    }, {});
    const reviewStats = countBy(reviews.map((review) => String(review.decision || 'unknown')));
    const humanOverrides = auditLogs.filter((entry) => entry.humanOverride === true).length;
    const reviewedCases = new Set(reviews.map((review) => String(review.caseId || '')).filter(Boolean)).size;

    res.json({
      totalCases: cases.length,
      totalReviews: reviews.length,
      reviewedCases,
      severityBreakdown: countBy(cases.map((item) => item.severity)),
      categoryBreakdown: countBy(cases.map((item) => item.category || 'Other')),
      osiBreakdown: countBy(cases.map((item) => item.osiLayer || 'Unknown')),
      reviewStats: {
        approved: reviewStats.approved || 0,
        corrected: reviewStats.corrected || 0,
        rejected: reviewStats.rejected || 0,
        total: reviews.length,
      },
      responsibleAI: {
        totalAuditEntries: auditLogs.length,
        humanOverrides,
        overrideRate: auditLogs.length ? `${((humanOverrides / auditLogs.length) * 100).toFixed(1)}%` : '0.0%',
      },
    });
  } catch (error) {
    console.error('getDashboardStats error:', (error as Error).message);
    res.status(500).json({ error: 'Failed to load dashboard statistics.' });
  }
}
