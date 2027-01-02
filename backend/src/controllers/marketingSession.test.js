const { test } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { marketingSession, marketingOwner } = require('./marketingSession');

test('embedded Marketing access stays bound to an active CRM Super Admin and the original session', async (t) => {
  const secret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'test-only-marketing-session';
  t.after(() => {
    if (secret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = secret;
  });
  const user = { _id: 's1', name: 'Test', role: 'superadmin', isActive: true };
  const crm = jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: '10m' });
  const req = { user, headers: { authorization: 'Bearer ' + crm } };
  let token;
  marketingSession(req, {
    set(key, value) {
      assert.equal(key, 'Cache-Control');
      assert.equal(value, 'no-store');
      return this;
    },
    json(body) { token = body.token; },
  });
  const grant = jwt.verify(token, process.env.JWT_SECRET, { audience: 'marketing-embedded' });
  assert.equal(grant.id, undefined);
  assert.equal(grant.exp, jwt.decode(crm).exp);
  assert.equal(await marketingOwner(jwt.decode(crm)), null);
  t.mock.method(User, 'findById', (id) => {
    assert.equal(id, user._id);
    return { select: () => ({ lean: async () => user }) };
  });
  const owner = await marketingOwner(grant);
  assert.equal(owner.role, 'owner');
  assert.equal(owner._id, user._id);
  assert.equal(user.role, 'superadmin');
  assert.equal(owner.fromCrm, true);
  user.role = 'admin';
  assert.equal(await marketingOwner(grant), null);
  user.role = 'superadmin';
  user.isActive = false;
  assert.equal(await marketingOwner(grant), null);
  user.isActive = true;
  user.passwordChangedAt = new Date((grant.iat + 1) * 1000);
  assert.equal(await marketingOwner(grant), null);
});
