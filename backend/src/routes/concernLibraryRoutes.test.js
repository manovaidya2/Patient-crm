const { test } = require('node:test');
const assert = require('node:assert/strict');
const router = require('./concernLibraryRoutes');
const Entry = require('../models/ConcernLibraryEntry');

test('library validates content and ignores client-provided attribution', () => {
  assert.deepEqual(router.validatePayload({ kind: 'concern', title: ' Question ', body: ' Answer ', updatedByName: 'Fake' }), { kind: 'concern', title: 'Question', body: 'Answer', category: '' });
  for (const body of [null, {}, { kind: 'other' }, { kind: 'concern', title: ' ', body: 'answer' }, { kind: 'whatsapp', title: 'Title', body: {} }, { kind: 'concern', title: 'x'.repeat(201), body: 'answer' }]) {
    assert.throws(() => router.validatePayload(body), { statusCode: 400 });
  }
});

test('PCC can read but only manager/admin can mutate every route', () => {
  const guard = router.stack.find(layer => layer.name === '<anonymous>' && !layer.route).handle;
  for (const role of ['admin', 'manager', 'assistant_doctor', 'receptionist']) {
    let allowed = false;
    const res = { status(code) { this.code = code; return this; }, json() {} };
    guard({ user: { role }, method: 'GET' }, res, () => { allowed = true; });
    assert.equal(allowed, ['admin', 'manager', 'assistant_doctor'].includes(role));
  }
  for (const method of ['post', 'put', 'delete']) {
    const route = router.stack.find(layer => layer.route?.methods[method]).route;
    for (const role of ['admin', 'manager', 'assistant_doctor', 'receptionist']) {
      let allowed = false;
      const res = { status(code) { this.code = code; return this; }, json() {} };
      route.stack[0].handle({ user: { role }, method: method.toUpperCase() }, res, () => { allowed = true; });
      assert.equal(allowed, ['admin', 'manager'].includes(role), `${role} ${method}`);
      if (!allowed) assert.equal(res.code, 403);
    }
  }
});

test('create persists content; edit and delete return 404 for missing entries', async t => {
  const res = { code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; } };
  t.mock.method(Entry, 'create', async data => ({ _id: 'entry', ...data }));
  const handler = method => router.stack.find(layer => layer.route?.methods[method]).route.stack.at(-1).handle;
  const fail = err => { throw err; };
  const req = { user: { name: 'Manager' }, params: { id: 'missing' }, body: { kind: 'whatsapp', title: 'Title', body: 'Message' } };
  await handler('post')(req, res, fail);
  assert.equal(res.code, 201);
  assert.equal(res.body.entry.updatedByName, 'Manager');
  assert.equal(res.body.entry.body, 'Message');
  t.mock.method(Entry, 'findByIdAndUpdate', async () => null);
  t.mock.method(Entry, 'findByIdAndDelete', async () => null);
  for (const method of ['put', 'delete']) {
    await handler(method)(req, res, fail);
    assert.equal(res.code, 404);
  }
});
