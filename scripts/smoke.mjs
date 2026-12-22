import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

const origin = process.env.SMOKE_BASE_URL || 'http://127.0.0.1:5002';
const requireServices = process.argv.includes('--require-services');
let cookie;

async function get(path, method = 'GET') {
  const response = await fetch(new URL(path, origin), {
    method,
    headers: { 'X-Request-ID': 'netpulse-smoke-test', ...(cookie ? { Cookie: cookie } : {}) },
    signal: AbortSignal.timeout(12_000),
  });
  assert(response.ok, `${method} ${path} returned ${response.status}`);
  assert.equal(response.headers.get('X-Request-ID'), 'netpulse-smoke-test');
  return response;
}

const deadline = Date.now() + 45_000;
for (;;) {
  try {
    const health = await (await get('/api/health')).json();
    assert.equal(health.status, 'ok');
    if (requireServices) {
      assert.equal(health.db, 'connected', 'MongoDB must be connected');
      assert.equal(health.redis, 'connected', 'Redis must be connected');
    }
    break;
  } catch (error) {
    if (Date.now() >= deadline) throw error;
    await delay(1_000);
  }
}

const home = await (await get('/')).text();
assert.match(home, /<title>NetPulse AI/);
const asset = home.match(/<script[^>]+src="([^"\s]+\.js)"/);
assert(asset, 'Built web page must reference a JavaScript bundle');
const bundle = await get(asset[1]);
assert.match(bundle.headers.get('content-type') || '', /javascript/);
await bundle.body.cancel();

if (!process.argv.includes('--diagnose') && !process.argv.includes('--monitoring')) {
  console.log('NetPulse smoke check passed');
  process.exit(0);
}

const auth = await fetch(new URL('/api/auth/register', origin), {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: `smoke-${crypto.randomUUID()}@example.test`, password: crypto.randomUUID() }),
});
assert.equal(auth.status, 201);
cookie = auth.headers.get('set-cookie').split(';')[0];

const practiceCase = await (await get('/api/cases/NS-001')).json();
assert.equal(practiceCase.caseId, 'NS-001');

if (process.argv.includes('--monitoring')) {
  const telemetry = await (await get('/api/monitoring/simulation?seed=42')).json();
  assert.equal(telemetry.length, 95);
  assert(telemetry.every((point) => point.source === 'simulated'));
  assert(telemetry.some((point) => point.anomalous && point.scenario === 'congestion'));
}

// This path writes a diagnosis, so run it only against disposable demo data.
if (process.argv.includes('--diagnose')) {
  const diagnosis = await (await get('/api/cases/NS-001/diagnose', 'POST')).json();
  assert.equal(diagnosis.caseId, 'NS-001');
  assert.equal(diagnosis.mode, 'demo');
  assert(diagnosis.checkerFindings?.some(({ rule }) => rule === 'INTERFACE_ADMIN_DOWN'),
    'Expected the Python API to detect an administratively disabled interface in NS-001');
  assert(diagnosis.relatedCases?.some(({ caseId }) => caseId === 'NS-002'),
    'Expected retrieval to find the related default gateway case');
  assert(diagnosis.relatedCases.length <= 3 && diagnosis.relatedCases.every(({ caseId }) => caseId !== 'NS-001'),
    'References should contain up to three other cases');
  assert.match(diagnosis._id || '', /^[0-9a-f]{24}$/, 'MongoDB must assign the diagnosis an ID');
  const stored = await (await get('/api/cases/NS-001/diagnosis')).json();
  assert.equal(stored.caseId, 'NS-001');
  assert.equal(stored._id, diagnosis._id);
  assert.deepEqual(stored.relatedCases, diagnosis.relatedCases);
}

console.log('NetPulse smoke check passed');
