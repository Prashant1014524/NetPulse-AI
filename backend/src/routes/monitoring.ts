import { Router } from 'express';
import { loadSimulation, requestPython } from '../services/aiService';

const router = Router();

router.get('/forecast', async (_req, res) => {
  if (process.env.RAG_ENABLED !== 'true') { res.sendStatus(404); return; }
  try {
    res.json(await requestPython('/api/v1/ml/traffic/demo', {}, res.locals.requestId));
  } catch {
    res.status(503).json({ error: 'The example forecast is temporarily unavailable.' });
  }
});

router.get('/models', async (_req, res) => {
  if (process.env.RAG_ENABLED !== 'true') { res.sendStatus(404); return; }
  try {
    res.json(await requestPython('/api/v1/ml/evaluation', {}, res.locals.requestId));
  } catch {
    res.status(503).json({ error: 'Model evaluation is temporarily unavailable.' });
  }
});

router.get('/simulation', async (req, res) => {
  const seed = req.query.seed ?? '42';
  if (typeof seed !== 'string' || !/^\d{1,6}$/.test(seed)) {
    res.status(400).json({ error: 'Seed must be a whole number from 0 to 999999.' });
    return;
  }

  try {
    res.json(await loadSimulation(Number(seed), res.locals.requestId));
  } catch (error) {
    console.warn('Monitoring simulation unavailable:', res.locals.requestId, (error as Error).name);
    res.status(503).json({ error: 'Simulated telemetry is temporarily unavailable.', requestId: res.locals.requestId });
  }
});

export default router;
