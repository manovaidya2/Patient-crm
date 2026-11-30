const { test } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const BusinessSystem = require('../models/BusinessSystem');
const platform = require('./platformController');
const userController = require('./userController');
const authController = require('./authController');
const { protect, authorize } = require('../middleware/auth');
const { requireSuperAdmin } = require('../middleware/superAdmin');
const { isSuperAdmin, accountRole, actAsOperationAdmin } = require('../constants/platform');

const res = () => ({ statusCode: 200, body: null, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } });
const run = async (handler, req) => { const r = res(); let error = null; await handler(req, r, (e) => { error = e; }); if (error) throw error; return r; };
const stub = async (pairs, fn) => {
  const saved = pairs.map(([t, k, v]) => { const old = t[k]; t[k] = v; return [t, k, old]; });
  try { return await fn(); } finally { saved.forEach(([t, k, old]) => { t[k] = old; }); }
};
const superAdmin = { _id: 's1', name: 'Owner', role: 'admin', $locals: { isSuperAdmin: true } };
const listOf = (docs) => () => ({ sort: () => ({ lean: async () => docs }) });

test('the Super Admin works as the Operation Admin, but the stored role stays superadmin', async () => {
  const secret = process.env.JWT_SECRET; process.env.JWT_SECRET = 'test-secret';
  try {
    const doc = new User({ name: 'Owner', email: 'owner@crm.com', password: 'secret123', role: 'superadmin' });
    assert.equal(doc.validateSync(), undefined, 'the role is allowed on the account');
    const token = jwt.sign({ id: String(doc._id) }, 'test-secret');
    await stub([[User, 'findById', async () => doc]], async () => {
      const req = { headers: { authorization: `Bearer ${token}` }, method: 'GET' };
      let passed = false;
      await protect(req, res(), () => { passed = true; });
      assert.equal(passed, true);
      assert.equal(req.user.role, 'admin', 'every Admin check lets the Super Admin through');
      assert.equal(doc.isModified('role'), false, 'a save of this document never writes the Admin role');
      assert.equal(isSuperAdmin(req.user), true);
      assert.equal(accountRole(req.user), 'superadmin', 'the history records the Super Admin');
      let allowed = false;
      authorize('admin')(req, res(), () => { allowed = true; });
      assert.equal(allowed, true);
      const me = await run(authController.getMe, req);
      assert.equal(me.body.user.role, 'superadmin');
      assert.equal(me.body.user.isSuperAdmin, true);
      assert.equal(me.body.user.roleLabel, 'Super Admin');
    });
  } finally { process.env.JWT_SECRET = secret; }
  assert.equal(actAsOperationAdmin(null), null);
  const admin = { role: 'admin' };
  assert.equal(actAsOperationAdmin(admin), admin);
  assert.equal(isSuperAdmin(admin), false, 'the Operation Admin is not the Super Admin');
});

test('only the Super Admin opens the business systems', async () => {
  const run1 = (user) => { const r = res(); let passed = false; requireSuperAdmin({ user }, r, () => { passed = true; }); return passed ? 'next' : r.statusCode; };
  assert.equal(run1(superAdmin), 'next');
  assert.equal(run1({ role: 'admin' }), 403);
  assert.equal(run1({ role: 'manager' }), 403);
  assert.equal(run1(undefined), 403);
});

test('Operation is always the first system; added systems follow in their order', async () => {
  const docs = [{ _id: 'm1', key: 'marketing', name: 'Marketing', order: 0, isActive: true }, { _id: 'f1', key: 'finance', name: 'Finance', order: 1, isActive: false }];
  await stub([[BusinessSystem, 'find', listOf(docs)]], async () => {
    const r = await run(platform.listSystems, { user: superAdmin });
    assert.deepEqual(r.body.systems.map((s) => s.key), ['operation', 'marketing', 'finance']);
    assert.equal(r.body.systems[0].builtIn, true);
    assert.equal(r.body.systems[2].isActive, false);
  });
});

test('adding a system: the code name comes from the name; names are unique', async () => {
  const created = [];
  const taken = new Set(['marketing']);
  await stub([
    [BusinessSystem, 'find', listOf([])],
    [BusinessSystem, 'exists', async (filter) => (filter.key ? taken.has(filter.key) : String(filter.name?.$regex || '').toLowerCase() === '^marketing$')],
    [BusinessSystem, 'findOne', () => ({ sort: () => ({ select: () => ({ lean: async () => ({ order: 3 }) }) }) })],
    [BusinessSystem, 'create', async (data) => { created.push(data); return { _id: 'n1', ...data }; }],
  ], async () => {
    const ok = await run(platform.createSystem, { body: { name: '  Digital   Marketing ', description: 'Ads & leads' }, user: superAdmin });
    assert.equal(ok.statusCode, 201);
    assert.equal(created[0].key, 'digital-marketing');
    assert.equal(created[0].name, 'Digital Marketing');
    assert.equal(created[0].order, 4, 'a new system goes last');
    assert.equal(created[0].createdByName, 'Owner');
    const dup = await run(platform.createSystem, { body: { name: 'marketing' }, user: superAdmin });
    assert.equal(dup.statusCode, 400);
    const builtIn = await run(platform.createSystem, { body: { name: 'Operation' }, user: superAdmin });
    assert.equal(builtIn.statusCode, 400, 'Operation already exists');
    const reserved = await run(platform.createSystem, { body: { name: 'Settings' }, user: superAdmin });
    assert.equal(created[1].key, 'settings-2', 'a reserved code name gets a number');
    assert.equal(reserved.statusCode, 201);
    const hindi = await run(platform.createSystem, { body: { name: 'मार्केटिंग' }, user: superAdmin });
    assert.equal(hindi.statusCode, 400);
  });
  assert.equal(platform.keyFromName('123 Sales & CRM!'), 'sales-crm');
});

test('Operation cannot be renamed or removed; another system can be renamed, hidden and removed', async () => {
  for (const handler of [platform.updateSystem, platform.deleteSystem]) {
    const r = await run(handler, { params: { id: 'operation' }, body: { name: 'Ops' }, user: superAdmin });
    assert.equal(r.statusCode, 400);
  }
  const doc = { _id: '64b000000000000000000001', key: 'marketing', name: 'Marketing', isActive: true, async save() { return this; }, deleted: false, async deleteOne() { this.deleted = true; } };
  await stub([[BusinessSystem, 'findById', async () => doc], [BusinessSystem, 'exists', async () => false], [BusinessSystem, 'find', listOf([])]], async () => {
    const r = await run(platform.updateSystem, { params: { id: doc._id }, body: { name: 'Growth', isActive: false, key: 'hacked' }, user: superAdmin });
    assert.equal(r.statusCode, 200);
    assert.equal(doc.name, 'Growth');
    assert.equal(doc.isActive, false);
    assert.equal(doc.key, 'marketing', 'the code name never changes');
    const d = await run(platform.deleteSystem, { params: { id: doc._id }, user: superAdmin });
    assert.equal(d.statusCode, 200);
    assert.equal(doc.deleted, true);
  });
  const missing = await run(platform.updateSystem, { params: { id: 'not-an-id' }, body: {}, user: superAdmin });
  assert.equal(missing.statusCode, 404);
});

test('reordering needs every added system once', async () => {
  const ids = ['64b000000000000000000001', '64b000000000000000000002'];
  let writes = null;
  await stub([
    [BusinessSystem, 'find', () => ({ select: () => ({ lean: async () => ids.map((_id) => ({ _id })) }), sort: () => ({ lean: async () => [] }) })],
    [BusinessSystem, 'bulkWrite', async (ops) => { writes = ops; }],
  ], async () => {
    const short = await run(platform.reorderSystems, { body: { ids: [ids[0]] }, user: superAdmin });
    assert.equal(short.statusCode, 409);
    const ok = await run(platform.reorderSystems, { body: { ids: ['operation', ids[1], ids[0]] }, user: superAdmin });
    assert.equal(ok.statusCode, 200);
    assert.deepEqual(writes.map((w) => [w.updateOne.filter._id, w.updateOne.update.$set.order]), [[ids[1], 0], [ids[0], 1]]);
  });
});

test('Team Members never changes or deletes the Super Admin account', async () => {
  const target = { _id: 's1', name: 'Owner', role: 'superadmin', save: async function save() { return this; }, deleteOne: async () => { throw new Error('must not delete'); } };
  await stub([[User, 'findById', async () => target]], async () => {
    const edit = await run(userController.updateUser, { params: { id: 's1' }, body: { password: 'taken-over' }, user: { _id: 'a1', role: 'admin' } });
    assert.equal(edit.statusCode, 403);
    assert.equal(target.password, undefined);
    const del = await run(userController.deleteUser, { params: { id: 's1' }, user: { _id: 'a1', role: 'admin' } });
    assert.equal(del.statusCode, 403);
  });
});
