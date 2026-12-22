const assert = require('node:assert/strict');
const { test } = require('node:test');
const path = require('node:path');
const { configuredProvider, requestJsonDiagnosis } = require(path.resolve('backend/dist/services/llmClient'));
const { parseModelDiagnosis } = require(path.resolve('backend/dist/services/diagnosisParser'));

test('provider selection uses only the selected credentials and keeps the Groq default', () => {
  assert.equal(configuredProvider({ GROQ_API_KEY: 'test' }).name, 'groq');
  assert.equal(configuredProvider({ LLM_PROVIDER: 'demo', GROQ_API_KEY: 'test' }), undefined);
  assert.equal(configuredProvider({ LLM_PROVIDER: 'openai', GROQ_API_KEY: 'test', LLM_MODEL: 'test-model' }), undefined);
  assert.equal(configuredProvider({ LLM_PROVIDER: 'gemini', GEMINI_API_KEY: 'test', LLM_MODEL: 'test-model' }).name, 'gemini');
  assert.equal(configuredProvider({ LLM_PROVIDER: 'ollama', LLM_MODEL: 'test-model' }).apiKey, undefined);
});

test('model requests redact common credentials and parse the returned diagnosis', async () => {
  const provider = configuredProvider({ LLM_PROVIDER: 'openai', OPENAI_API_KEY: 'test', LLM_MODEL: 'test-model' });
  const mockFetch = async (url, options) => {
    assert.equal(url, 'https://api.openai.com/v1/chat/completions');
    assert.equal(options.headers.get('authorization'), 'Bearer test');
    const payload = JSON.parse(options.body);
    assert.equal(payload.response_format.type, 'json_object');
    const evidence = JSON.parse(payload.messages[1].content);
    assert.match(evidence.log, /Interface Fa0\/1 is down/);
    assert.equal((evidence.log.match(/\[redacted\]/g) || []).length, 3);
    assert.doesNotMatch(evidence.log, /sample-login|sample-token|sample-community/);
    return Response.json({ choices: [{ message: { content: JSON.stringify({
      root_cause: 'Interface down', confidence: 'medium', evidence: ['Interface Fa0/1 is down'], fix_steps: ['Inspect the interface'],
    }) } }] });
  };
  const content = await requestJsonDiagnosis(provider, 'Return a diagnosis', {
    log: 'Interface Fa0/1 is down\nusername demo privilege 15 secret 7 sample-login\nAuthorization: Bearer sample-token\nsnmp-server community sample-community RO',
  }, mockFetch);
  assert.equal(parseModelDiagnosis(content, 'NS-001', provider.model).root_cause, 'Interface down');
});

test('provider errors omit response bodies and malformed diagnoses are rejected', async () => {
  const provider = configuredProvider({ LLM_PROVIDER: 'ollama', LLM_MODEL: 'test-model' });
  const mockFetch = async () => new Response('private provider details', { status: 503 });
  await assert.rejects(() => requestJsonDiagnosis(provider, 'Return JSON', {}, mockFetch), { message: 'ollama returned HTTP 503' });
  assert.throws(() => parseModelDiagnosis('{"confidence":"high"}', 'NS-001', 'test-model'));
});
