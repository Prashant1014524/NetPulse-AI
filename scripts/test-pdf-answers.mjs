import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';

const aiEnabled = process.env.RAG_ENABLED === 'true';
if (process.argv.includes('--require-ai')) {
  assert(aiEnabled, 'This test run requires the full AI Compose profile');
}

function twoPagePDF() {
  const stream = text => {
    const data = `BT /F1 16 Tf 50 700 Td (${text}) Tj ET\n`;
    return `<< /Length ${data.length} >>\nstream\n${data}endstream`;
  };
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
    ...[6, 7].map(id => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents ${id} 0 R >>`),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    stream('VLAN tagging notes for lab switches.'),
    stream('OSPF hello intervals must match on both routers.'),
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = pdf.length;
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` +
    offsets.map(offset => String(offset).padStart(10, '0') + ' 00000 n \n').join('') +
    `trailer\n<< /Root 1 0 R /Size ${objects.length + 1} >>\nstartxref\n${pdf.length}\n%%EOF\n`;
  return Buffer.from(pdf).toString('base64');
}

let modelCalls = 0;
let badCitation = false;
let evidence;
const model = createServer(async (req, res) => {
  let body = '';
  for await (const data of req) body += data;
  modelCalls++;
  evidence = JSON.parse(JSON.parse(body).messages[1].content);
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ claims: [
    { text: 'Set matching OSPF hello intervals.', sources: [badCitation ? 99 : 1] },
  ] }) } }] }));
});
await new Promise(resolve => model.listen(0, '127.0.0.1', resolve));
const child = spawn(process.execPath, ['backend/dist/index.js'], {
  env: { ...process.env, PORT: '5003', LLM_PROVIDER: 'ollama', LLM_MODEL: 'mock',
    OLLAMA_BASE_URL: `http://127.0.0.1:${model.address().port}` },
  stdio: 'inherit',
});
const origin = 'http://127.0.0.1:5003/api';
async function request(path, expected, method = 'GET', cookie, body) {
  const res = await fetch(origin + path, {
    method, headers: { ...(cookie && { Cookie: cookie }), ...(body && { 'Content-Type': 'application/json' }) },
    body: body && JSON.stringify(body), signal: AbortSignal.timeout(15_000),
  });
  assert.equal(res.status, expected, path);
  return res;
}
try {
  for (let attempt = 0; ; attempt++) {
    const health = await fetch(origin + '/health').then(res => res.json()).catch(() => null);
    if (health?.db === 'connected') break;
    assert(attempt < 40, 'Test instance did not connect to MongoDB');
    await delay(250);
  }
  const accounts = await Promise.all(['alice', 'bob'].map(async name => {
    const res = await request('/auth/register', 201, 'POST', undefined,
      { email: name + randomUUID() + '@example.test', password: randomUUID() });
    return { cookie: res.headers.get('set-cookie').split(';')[0], owner: (await res.json()).id };
  }));
  const [{ cookie: alice, owner: aliceOwner }, { cookie: bob, owner: bobOwner }] = accounts;
  const documents = '/knowledge/documents';
  const upload = await request(documents, 201, 'POST', alice, { title: 'Lab notes.pdf', pdfBase64: twoPagePDF() });
  const id = (await upload.json())._id;
  if (aiEnabled) {
    const runId = randomUUID();
    const step = (owner, payload) => fetch(process.env.AI_SERVICE_URL + '/api/v1/workflow/step', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (process.env.AI_SERVICE_TOKEN || '') },
      body: JSON.stringify({ owner, runId, ...payload }),
    });
    const paused = await step(aliceOwner, { start: { question: 'Why is my gateway unreachable?' } });
    assert.equal(paused.status, 200);
    assert.deepEqual((await paused.json()).pending.tools, ['search_knowledge_base', 'search_previous_incidents']);
    assert.equal((await step(bobOwner, { resume: {} })).status, 409);
    assert.equal((await step(aliceOwner, { resume: {} })).status, 200);
    assert.equal((await step(aliceOwner, { resume: {} })).status, 409);
    const search = owner => fetch(process.env.AI_SERVICE_URL + '/api/v1/rag/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (process.env.AI_SERVICE_TOKEN || '') },
      body: JSON.stringify({ owner, question: 'What should the OSPF hello timers be?', ids: [id], pdf_only: true }),
    });
    const semantic = await search(aliceOwner);
    assert.equal(semantic.status, 200);
    const vector = await semantic.json();
    assert.deepEqual(vector.missing, []);
    assert.equal(vector.sources[0].page, 2);
    assert.equal(vector.sources[0].documentId, id);
    assert.deepEqual((await (await search(bobOwner)).json()).sources, []);
    const paraphrase = await (await request('/knowledge/answer', 200, 'POST', alice,
      { question: 'What are the OSPF neighbor timing values?' })).json();
    assert.equal(paraphrase.sources[0].retrieval, 'hybrid');
    assert.equal(paraphrase.sources[0].documentId, id);
    const unrelated = await (await request('/knowledge/answer', 200, 'POST', alice,
      { question: 'What is the recipe for strawberry cheesecake?' })).json();
    assert.equal(unrelated.status, 'insufficient_evidence');
    const lab = await fetch(process.env.AI_SERVICE_URL + '/api/v1/rag/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (process.env.AI_SERVICE_TOKEN || '') },
      body: JSON.stringify({ owner: 'public', question: 'Clients cannot get an IP address because DHCP ran out of leases.' }),
    });
    assert.equal(lab.status, 200);
    assert((await lab.json()).sources.some(source => source.documentId === 'NS-012'));
  }
  await request(documents, 422, 'POST', alice, { title: 'Fake.pdf', pdfBase64: 'YWJjZA==' });
  const page = documents + '/' + id + '?page=2';
  await request(page, 404, 'GET', bob);
  assert.equal((await (await request(page, 200, 'GET', alice)).json()).content, 'OSPF hello intervals must match on both routers.');
  const question = { question: 'How should OSPF hello intervals match?', generate: true };
  const ask = async cookie => (await request('/knowledge/answer', 200, 'POST', cookie, question)).json();
  assert.equal((await ask(bob)).status, 'insufficient_evidence');
  assert.equal(modelCalls, 0);
  const answer = await ask(alice);
  assert.equal(answer.mode, 'generated');
  assert.deepEqual(answer.claims[0].sources, [1]);
  assert.equal(answer.sources[0].page, 2);
  assert.equal(answer.sources[0].documentId, id);
  assert.deepEqual(evidence.passages, [{ id: 1, excerpt: answer.sources[0].excerpt }]);

  await request('/chats', 401);
  const chat = await (await request('/chats', 201, 'POST', alice)).json();
  const chatPath = '/chats/' + chat._id;
  assert.deepEqual(await (await request('/chats', 200, 'GET', bob)).json(), []);
  await request(chatPath, 404, 'GET', bob);
  await request(chatPath, 404, 'DELETE', bob);
  await request(chatPath + '/turns', 404, 'POST', bob, question);
  assert.equal(modelCalls, 1);
  const first = await (await request(chatPath + '/turns', 200, 'POST', alice, question)).json();
  assert.equal(first.turns[0].mode, 'generated');
  const followUp = { question: 'Why is that required?', generate: true };
  const second = await (await request(chatPath + '/turns', 200, 'POST', alice, followUp)).json();
  assert.equal(second.turns.length, 2);
  assert.equal(second.turns[1].sources[0].page, 2);
  assert.equal(second.turns[1].mode, 'generated');
  assert.deepEqual(evidence.previousQuestions, [question.question]);
  assert.deepEqual((await (await request(chatPath, 200, 'GET', alice)).json()).turns, second.turns);
  await request('/incidents', 401);
  await request('/incidents', 404, 'POST', bob, { chatId: chat._id });
  const incidentId = (await (await request('/incidents', 200, 'POST', alice, { chatId: chat._id })).json())._id;
  assert.equal((await (await request('/incidents', 200, 'POST', alice, { chatId: chat._id })).json())._id, incidentId);
  const incidentPath = '/incidents/' + incidentId;
  await request(incidentPath, 404, 'GET', bob);
  await request(incidentPath + '/status', 404, 'PATCH', bob, { status: 'investigating' });
  await request(incidentPath + '/suggestions', 404, 'POST', bob, {});
  assert.deepEqual(await (await request('/incidents', 200, 'GET', bob)).json(), []);
  const suggested = await (await request(incidentPath + '/suggestions', 200, 'POST', alice, {})).json();
  assert.equal(suggested.evidence.sources[0].page, 2);
  assert.deepEqual(suggested.suggestions[0].sources, [1]);
  assert.equal(suggested.status, 'open');
  assert.equal(suggested.resolution, undefined);
  const changeStatus = (status, expected, extras = {}) =>
    request(incidentPath + '/status', expected, 'PATCH', alice, { status, ...extras });
  await changeStatus('resolved', 409);
  await changeStatus('investigating', 200);
  await changeStatus('awaiting_information', 200);
  await changeStatus('resolved', 400, { notes: 'Changed the interval', verificationEvidence: 'Neighbor reached FULL' });
  const resolved = await (await changeStatus('resolved', 200, {
    notes: 'Matched hello intervals in the lab', verificationEvidence: 'Neighbor reached FULL', verified: true,
  })).json();
  assert.equal(resolved.resolution.evidence, 'Neighbor reached FULL');
  assert.deepEqual(resolved.timeline.map(event => event.status), ['open', 'investigating', 'awaiting_information', 'resolved']);
  await changeStatus('closed', 200);
  const hybridQuestion = { question: 'How should OSPF hello intervals match?',
    log: 'Dec 21 10:10:00: %LINK-3-UPDOWN: Interface Fa0/1 is administratively down, line protocol is down', generate: true };
  const hybrid = await (await request(chatPath + '/turns', 200, 'POST', alice, hybridQuestion)).json();
  const researched = hybrid.turns[hybrid.turns.length - 1];
  assert.equal(researched.ruleStatus, 'checked');
  assert(researched.ruleFindings.some(finding => finding.rule === 'INTERFACE_ADMIN_DOWN'));
  assert.equal(researched.logEvents[0].interface, 'Fa0/1');
  assert.equal(researched.logEvents[0].severity, 3);
  assert.equal(researched.relatedIncidents[0].incidentId, incidentId);
  assert.equal(researched.sources[0].page, 2);
  if (aiEnabled) {
    assert.equal(researched.workflow.fault.category, 'administrative_shutdown');
    assert.deepEqual(researched.workflow.trace, [
      'analyze_network_logs', 'run_diagnostic_rules', 'classify_network_logs', 'search_knowledge_base',
      'search_previous_incidents', 'classify_network_fault',
    ]);
    assert.equal(researched.workflow.logPredictions[0].models.regex.category, 'link');
    assert.equal(researched.workflow.retrievalAttempts, 1);
    const afterLog = 'Interface Fa0/1 is up, line protocol is up';
    const observe = async (log, after, status) => {
      const result = await (await request(chatPath + '/turns', 200, 'POST', alice,
        { question: 'Verify the fix', log, afterLog: after })).json();
      const report = result.turns.at(-1).workflow;
      assert.equal(report.verification.status, status);
      assert(report.trace.includes('verify_resolution'));
      assert(!report.trace.includes('search_previous_incidents'));
    };
    await observe(hybridQuestion.log, afterLog, 'recovered');
    await observe(hybridQuestion.log, afterLog.replace('Fa0/1', 'Fa0/2'), 'insufficient_evidence');
    await observe(hybridQuestion.log, 'Interface Fa0/1 is down, line protocol is down', 'still_observed');

    const metric = (minute, bandwidthPercent) => ({
      timestamp: new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString(),
      bandwidthPercent, cpuPercent: 30, latencyMs: 10, packetLossPercent: 0,
    });
    const telemetry = { history: Array.from({ length: 12 }, (_, minute) => metric(minute, 40)), sample: metric(12, 80) };
    const measured = await (await request(chatPath + '/turns', 200, 'POST', alice,
      { question: 'Forecast the next bandwidth reading', telemetry })).json();
    const report = measured.turns.at(-1).workflow;
    assert.deepEqual(report.trace, ['get_network_metrics', 'detect_network_anomaly', 'forecast_network_traffic']);
    assert.equal(report.metrics.bandwidthPercent, 80);
    assert.equal(report.anomaly.anomalous, true);
    assert.equal(report.anomaly.abnormalMetrics[0].baseline, 40);
    assert.equal(report.forecast.nextBandwidthPercent, 80);
    assert.equal(report.forecast.method, 'persistence');
    assert(report.forecast.reason.includes('24 consecutive'));
    assert.deepEqual(Object.keys(report.anomaly.detectors).sort(),
      ['isolation-forest', 'local-outlier-factor', 'median-mad-v1']);
    assert(report.telemetryFault.trainingDataset.startsWith('synthetic-'));
    assert(report.telemetryFault.probability >= 0 && report.telemetryFault.probability <= 1);
    const simulation = await (await request('/monitoring/simulation?seed=42', 200, 'GET', alice)).json();
    const modelReport = await (await request('/monitoring/models', 200, 'GET', alice)).json();
    assert.equal(modelReport.source, 'synthetic');
    assert(modelReport.samples.test > 0);
    assert.deepEqual(Object.keys(modelReport.classification).sort(), ['logistic-regression', 'random-forest', 'xgboost']);
    assert(simulation.some(point => point.anomalous));
    assert(simulation.some(point => !point.anomalous));
    assert.equal(new Set(simulation.map(point => point.fault.modelVersion)).size, 1);
    assert.equal(simulation[0].fault.modelVersion, modelReport.selectedClassifier);
    assert.equal(simulation[0].modelVersion, modelReport.selectedAnomaly);
    assert(new Set(simulation.map(point => point.fault.category)).size > 1);
    const infer = async sample => {
      const response = await fetch(process.env.AI_SERVICE_URL + '/api/v1/ml/infer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (process.env.AI_SERVICE_TOKEN || '') },
        body: JSON.stringify({ history: telemetry.history, sample }),
      });
      assert.equal(response.status, 200);
      return response.json();
    };
    const healthy = await infer(metric(12, 40));
    const cpuFault = await infer({ ...metric(12, 40), cpuPercent: 75, latencyMs: 20 });
    assert.equal(healthy.fault.category, 'normal');
    assert.equal(healthy.anomalous, false);
    assert.equal(cpuFault.fault.category, 'cpu_spike');
    assert.equal(cpuFault.anomalous, true);
    const pythonPost = (path, body) => fetch(process.env.AI_SERVICE_URL + '/api/v1/ml/' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (process.env.AI_SERVICE_TOKEN || '') },
      body: JSON.stringify(body),
    });
    const textResults = await pythonPost('logs/classify', {
      log: 'DHCP client timed out after requesting a new address lease\n\nBGP neighbor changed state to idle\nButterflies and pineapples',
    });
    assert.equal(textResults.status, 200);
    const logs = await textResults.json();
    assert.equal(logs.evaluation.samples.test, 18);
    assert.deepEqual(logs.predictions.map(item => item.line), [1, 3, 4]);
    assert.equal(logs.predictions[0].models['tfidf-logistic'].category, 'dhcp');
    assert.equal(logs.predictions[1].models['minilm-logistic'].category, 'routing');
    assert.equal(logs.predictions[2].models[logs.evaluation.selected].category, 'unknown');
    const readings = Array.from({ length: 24 }, (_, minute) => metric(minute, 38 + minute * .5));
    const forecastResponse = await pythonPost('traffic/forecast', { readings });
    assert.equal(forecastResponse.status, 200);
    const forecast = await forecastResponse.json();
    assert.equal(forecast.predictions.length, 5);
    assert.equal(new Date(forecast.predictions[0].timestamp).getTime(), Date.UTC(2026, 0, 1, 0, 24));
    assert.equal(forecast.predictions[0].persistence, readings.at(-1).bandwidthPercent);
    assert(forecast.predictions.some(item => Math.abs(item.gru - item.lstm) > .01));
    const invalidForecast = await pythonPost('traffic/forecast', { readings: readings.slice().reverse() });
    assert.equal(invalidForecast.status, 422);
    const irregular = await (await pythonPost('traffic/forecast', {
      readings: [...readings.slice(0, -1), metric(25, 58)],
    })).json();
    assert.equal(irregular.method, 'persistence');
    assert.equal(irregular.nextBandwidthPercent, 58);
    const demo = await (await request('/monitoring/forecast', 200, 'GET', alice)).json();
    assert.equal(demo.forecast.predictions.length, 5);
    assert.deepEqual(Object.keys(demo.evaluation.models).sort(), ['gru', 'lstm', 'persistence']);
    const regularChat = await (await request(chatPath + '/turns', 200, 'POST', alice, {
      question: 'Forecast the next five minutes',
      telemetry: { history: readings.slice(0, -1), sample: readings.at(-1) },
    })).json();
    assert.deepEqual(regularChat.turns.at(-1).workflow.forecast, forecast);
    await request(chatPath + '/turns', 400, 'POST', alice, {
      question: 'Forecast bandwidth', telemetry: { ...telemetry, sample: metric(10, 80) },
    });
  }
  assert(evidence.currentLogRuleObservations[0].includes('INTERFACE_ADMIN_DOWN'));
  assert(!JSON.stringify(evidence).includes(hybridQuestion.log));
  const bobChat = await (await request('/chats', 201, 'POST', bob)).json();
  const bobDiagnosis = await (await request('/chats/' + bobChat._id + '/turns', 200, 'POST', bob, hybridQuestion)).json();
  assert.deepEqual(bobDiagnosis.turns[0].relatedIncidents, []);
  assert.deepEqual(bobDiagnosis.turns[0].sources, []);
  if (aiEnabled) {
    assert.equal(bobDiagnosis.turns[0].workflow.retrievalAttempts, 2);
    const empty = await (await request('/chats/' + bobChat._id + '/turns', 200, 'POST', bob,
      { question: 'What is wrong?' })).json();
    assert(empty.turns.at(-1).workflow.missingInformation);
  }
  const reopened = await (await changeStatus('investigating', 200)).json();
  assert.equal(reopened.resolution, undefined);
  assert.equal(reopened.timeline[3].resolution.evidence, 'Neighbor reached FULL');
  await request(chatPath, 204, 'DELETE', alice);
  await request(chatPath, 404, 'GET', alice);

  badCitation = true;
  assert.equal((await ask(alice)).mode, 'extractive');
  await request(documents + '/' + id, 204, 'DELETE', alice);
  assert.equal((await ask(alice)).status, 'insufficient_evidence');
  if (aiEnabled) {
    const diagnosis = await (await request('/cases/NS-001/diagnose', 200, 'POST', alice)).json();
    assert(diagnosis.knowledgeSources.length > 0);
    assert(diagnosis.knowledgeSources.every(source => source.documentId !== 'NS-001'));
    assert(evidence.knowledgeSources.length > 0);
  }
  console.log('PDF citations, follow-up history, incident verification, and cross-user isolation passed');
  if (aiEnabled) {
    console.log('Phases 1–2: MiniLM/Qdrant retrieval, hybrid search, exact PDF pages, and owner isolation passed');
    console.log('Phase 3: LangGraph checkpoints, tool routing, bounded retry, and link verification passed');
    console.log('Phase 4: learned anomaly detectors, fault classification, and telemetry through LangGraph passed');
    console.log('Phase 5: log classification, LSTM/GRU forecasts, and forecasting input checks passed');
  }
} finally {
  child.kill();
  model.close();
}
