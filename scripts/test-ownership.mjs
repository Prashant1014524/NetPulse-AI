import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const origin = process.env.SMOKE_BASE_URL || 'http://127.0.0.1:5002';
async function request(path, status, { method = 'GET', cookie, body } = {}) {
  const response = await fetch(origin + '/api' + path, {
    method,
    headers: { ...(cookie && { Cookie: cookie }), ...(body && { 'Content-Type': 'application/json' }) },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  assert.equal(response.status, status, path);
  return response;
}
const password = randomUUID();
async function account(name) {
  const email = `${name}-${randomUUID()}@example.test`;
  const response = await request('/auth/register', 201, { method: 'POST', body: { email, password } });
  const header = response.headers.get('set-cookie');
  assert.match(header, /HttpOnly/i);
  assert.match(header, /SameSite=Strict/i);
  return { email, cookie: header.split(';')[0] };
}

await request('/reviews', 401);
await request('/knowledge/documents', 401);
await request('/cases/NS-001/diagnosis', 401);
const { email, cookie: alice } = await account('alice');
const { cookie: bob } = await account('bob');
await request('/auth/login', 401, { method: 'POST', body: { email, password: randomUUID() } });
const path = '/cases/NS-001';
const diagnosis = await (await request(path + '/diagnose', 200, { method: 'POST', cookie: alice })).json();
assert(diagnosis._id);
await request(path + '/diagnosis', 404, { cookie: bob });
const review = { caseId: 'NS-001', decision: 'corrected', correctedDiagnosis: 'Private Alice review', diagnosisId: diagnosis._id };
await request('/reviews', 404, { method: 'POST', cookie: bob, body: review });
await request('/reviews', 201, { method: 'POST', cookie: alice, body: review });
for (const endpoint of ['/reviews', '/audit']) {
  assert.equal((await (await request(endpoint, 200, { cookie: alice })).json()).length, 1);
  assert.deepEqual(await (await request(endpoint, 200, { cookie: bob })).json(), []);
}
for (const endpoint of ['/dashboard/stats', '/evaluation']) {
  assert.equal((await (await request(endpoint, 200, { cookie: bob })).json()).totalReviews, 0);
}
const other = await (await request(path + '/diagnose', 200, { method: 'POST', cookie: bob })).json();
assert.notEqual(other._id, diagnosis._id);
assert.equal((await (await request(path + '/diagnosis', 200, { cookie: alice })).json())._id, diagnosis._id);

const documents = '/knowledge/documents';
const answer = '/knowledge/answer';
const aliceDocument = { title: 'Alice lab.txt', content: 'For OSPF adjacency, both routers must use matching hello and dead intervals.' };
const bobDocument = { title: 'Bob lab.txt', content: 'A DHCP relay forwards DHCP client broadcasts to a configured server.' };
const uploaded = await (await request(documents, 201, { method: 'POST', cookie: alice, body: aliceDocument })).json();
await request(documents, 409, { method: 'POST', cookie: alice, body: aliceDocument });
await request(documents, 201, { method: 'POST', cookie: bob, body: bobDocument });
assert.deepEqual((await (await request(documents, 200, { cookie: bob })).json()).map(doc => doc.title), [bobDocument.title]);
await request(documents + '/' + uploaded._id, 404, { cookie: bob });
await request(documents + '/' + uploaded._id, 404, { method: 'DELETE', cookie: bob });
const question = { question: 'What hello intervals are required for OSPF adjacency?' };
const ask = async (cookie) => (await request(answer, 200, { method: 'POST', cookie, body: question })).json();
assert.deepEqual(await ask(bob), { status: 'insufficient_evidence', sources: [] });
const grounded = await ask(alice);
assert.equal(grounded.status, 'supported');
assert.deepEqual(grounded.sources[0], { documentId: uploaded._id, title: aliceDocument.title, excerpt: aliceDocument.content });
assert.equal((await (await request(documents + '/' + uploaded._id, 200, { cookie: alice })).json()).content, aliceDocument.content);
await request(documents + '/' + uploaded._id, 204, { method: 'DELETE', cookie: alice });
assert.deepEqual(await ask(alice), { status: 'insufficient_evidence', sources: [] });

const login = await request('/auth/login', 200, { method: 'POST', body: { email, password }, cookie: alice });
const current = login.headers.get('set-cookie').split(';')[0];
await request('/auth/me', 401, { cookie: alice });
assert.equal((await (await request('/auth/me', 200, { cookie: current })).json()).email, email);
await request('/auth/logout', 204, { method: 'POST', cookie: current });
await request('/auth/me', 401, { cookie: current });
console.log('Account session and two-user data isolation checks passed');
