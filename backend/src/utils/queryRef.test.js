const { test, mock, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const AdviceRequest = require('../models/AdviceRequest');
const Patient = require('../models/Patient');
const { formatRef, parseRef } = require('./queryRef');
const controller = require('../controllers/adviceController');

afterEach(() => mock.restoreAll());
const id = () => new mongoose.Types.ObjectId();

test('Query ID: Q-000123; typed any common way it is found again', () => {
  assert.equal(formatRef(1), 'Q-000001');
  assert.equal(formatRef(123), 'Q-000123');
  for (const typed of ['Q-000123', 'q-123', 'Q123', '123', ' 000123 ', 'q 123']) assert.equal(parseRef(typed), 'Q-000123', typed);
  for (const typed of ['', 'Aarav', 'Q-', 'Q-0', 'QF-01', '12a']) assert.equal(parseRef(typed), '', typed);
});

const run = async (handler, user, query = {}) => {
  let out = null; let status = 200; let failure = null;
  await handler({ params: {}, body: {}, user, query, app: { get: () => null } }, { status(c) { status = c; return this; }, json(b) { out = b; } }, (e) => { failure = e; });
  return { status, failure, ...out };
};
const chain = (rows) => { const q = { populate: () => q, sort: () => q, limit: () => q, lean: async () => rows }; return q; };

test('Patient Queries: a PCC sees the queries they raised and those of their own patients; any query is found by its ID', async () => {
  const pcc = { _id: id(), name: 'Paridhi', role: 'assistant_doctor' };
  const other = { _id: id(), name: 'Aditi', role: 'assistant_doctor' };
  const admin = { _id: id(), name: 'Admin', role: 'admin' };
  const mine = { _id: id(), patientName: 'Pragyan', patientCode: 'P-1', assignedDoctor: pcc._id, approvalStatus: 'approved' };
  const theirs = { _id: id(), patientName: 'Saisha', patientCode: 'S-1', assignedDoctor: other._id, approvalStatus: 'approved' };
  const rows = [
    { _id: id(), ref: 'Q-000007', patient: mine, query: 'Non-veg?', requestedBy: admin._id, status: 'advice_given', createdAt: new Date() },
    { _id: id(), ref: 'Q-000008', patient: theirs, query: 'Toilet training?', requestedBy: other._id, status: 'requested', createdAt: new Date(), resolvedAt: new Date() },
  ];
  let asked = null;
  mock.method(Patient, 'find', () => ({ distinct: async () => [mine._id] }));
  mock.method(AdviceRequest, 'find', (filter) => { asked = filter; return chain(filter.ref ? rows.filter((r) => r.ref === filter.ref) : [rows[0]]); });
  // The number of solved ones comes with the open list (the Solved tab shows it before its list is opened).
  let counted = null;
  mock.method(AdviceRequest, 'countDocuments', async (filter) => { counted = filter; return 3; });
  const list = await run(controller.listPatientQueries, pcc);
  assert.deepEqual(asked.$or, [{ requestedBy: pcc._id }, { patient: { $in: [mine._id] } }]);
  assert.equal(asked.resolvedAt, null);
  assert.equal(list.solvedCount, 3);
  assert.deepEqual([counted.$or, counted.resolvedAt], [asked.$or, { $ne: null }], 'counted among the same queries');
  assert.deepEqual(list.rows.map((r) => [r.ref, r.canAct]), [['Q-000007', true]], 'their patient\'s query, raised by the Admin: theirs to act on');
  // By ID: a solved query of another PCC's patient is shown (its status), but not theirs to act on.
  const found = await run(controller.listPatientQueries, pcc, { ref: 'q8' });
  assert.deepEqual(asked, { ref: 'Q-000008' });
  assert.deepEqual(found.rows.map((r) => [r.ref, r.progress, r.canAct]), [['Q-000008', 'solved', false]]);
  assert.match((await run(controller.listPatientQueries, pcc, { ref: 'abc' })).failure.message, /Query ID like Q-000123/);
  // The Admin sees everyone's and acts on all.
  await run(controller.listPatientQueries, admin);
  assert.equal(asked.$or, undefined);
});
