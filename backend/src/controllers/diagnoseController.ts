import { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import Case from '../models/Case';
import DiagnosisModel from '../models/Diagnosis';
import { findRelatedCases, runRuleChecker } from '../services/aiService';
import { getDiagnosis } from '../services/diagnosisService';
import { NetworkCase } from '../types/index';
import { publicKnowledge } from '../routes/knowledge';


/**
 * POST /api/cases/:id/diagnose — run diagnosis on a case
 */
export async function diagnoseCase(req: Request, res: Response): Promise<void> {
  try {
    const { id } = req.params;

    // Get the case data
    let caseData: NetworkCase | null = null;
    if (req.app.locals.dbConnected) {
      caseData = await Case.findOne({ caseId: id });
    }
    if (!caseData) {
      const casesPath = path.join(__dirname, '..', '..', '..', 'data', 'cases.json');
      const cases: NetworkCase[] = JSON.parse(fs.readFileSync(casesPath, 'utf-8'));
      caseData = cases.find(c => c.caseId === id) ?? null;
    }
    if (!caseData) {
      res.status(404).json({ error: 'Case not found' });
      return;
    }

    const [checkerFindings, relatedCases, knowledgeSources] = await Promise.all([
      runRuleChecker(caseData, res.locals.requestId).catch((error: Error) => {
        console.warn('Rule checker unavailable:', res.locals.requestId, error.message);
        return [];
      }),
      findRelatedCases(caseData, res.locals.requestId).catch((error: Error) => {
        console.warn('Lab case retrieval unavailable:', res.locals.requestId, error.message);
        return [];
      }),
      publicKnowledge(caseData.symptom, id, res.locals.requestId),
    ]);

    // Step 2: Get AI diagnosis (or demo fallback)
    const diagnosis = await getDiagnosis(caseData, checkerFindings, relatedCases, knowledgeSources);
    diagnosis.caseId = id;
    diagnosis.checkerFindings = checkerFindings;
    diagnosis.relatedCases = relatedCases;

    res.json(await DiagnosisModel.create({ ...diagnosis, knowledgeSources, ownerId: res.locals.ownerId }));
  } catch {
    res.status(500).json({ error: 'Diagnosis could not be saved.' });
  }
}

export async function getDiagnosisForCase(req: Request, res: Response): Promise<void> {
  try {
    const record = await DiagnosisModel.findOne({ caseId: req.params.id, ownerId: res.locals.ownerId }).sort({ createdAt: -1 });
    if (!record) { res.sendStatus(404); return; }
    res.json(record);
  } catch { res.sendStatus(503); }
}
