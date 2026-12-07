const { test, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const StockItem = require('../models/StockItem');
const StockTransaction = require('../models/StockTransaction');
const MedicineJob = require('../models/MedicineJob');
const MedicineUseCheck = require('../models/MedicineUseCheck');
const controller = require('./medicineUseController');
const { dayOf, addDays } = require('../utils/medicineUse');

afterEach(() => mock.restoreAll());
const chain = (rows) => { const p = Promise.resolve(rows); ['select', 'sort', 'lean'].forEach((k) => { p[k] = () => p; }); return p; };
const med = { _id: new mongoose.Types.ObjectId(), name: 'Meena', role: 'medicine_department' };
const doctor = { _id: new mongoose.Types.ObjectId(), name: 'Dr Garg', role: 'doctor' };
const manager = { _id: new mongoose.Types.ObjectId(), name: 'Manager', role: 'manager' };
const today = dayOf(new Date());
const item = { _id: new mongoose.Types.ObjectId(), code: 'WEDS', name: 'weds', kind: 'medicine', unit: 'g', currentStock: 177 };
const job = { _id: new mongoose.Types.ObjectId(), patientName: 'Aarav', patientCode: 'A-1', poNumber: 'PO-1', phase: 1 };
const setup = () => {
  const txs = [{ _id: new mongoose.Types.ObjectId(), item: item._id, code: 'WEDS', type: 'consume', quantity: 500, before: 677, after: 177, job: job._id, createdAt: new Date(Date.now() - 60000), byName: 'Meena' }];
  const checks = [];
  mock.method(StockTransaction, 'find', (filter) => chain(txs.filter((t) => t.createdAt >= filter.createdAt.$gte && t.createdAt < filter.createdAt.$lt && (!filter.item || String(filter.item) === String(t.item)))));
  mock.method(StockItem, 'find', () => chain([item]));
  mock.method(StockItem, 'findById', () => chain(item));
  mock.method(MedicineJob, 'find', () => chain([job]));
  mock.method(MedicineUseCheck, 'find', (filter) => chain(checks.filter((c) => filter.day.$in.includes(c.day)).map((c) => c.toObject())));
  mock.method(MedicineUseCheck, 'findOne', async (filter) => checks.find((c) => c.day === filter.day) || null);
  mock.method(MedicineUseCheck.prototype, 'save', async function save() { await this.validate(); if (!checks.includes(this)) checks.push(this); return this; });
  return { txs, checks };
};
const call = async (handler, { user = med, query = {}, params = {}, body = {} } = {}) => {
  let payload; let failure;
  await handler({ user, query, params, body }, { status() { return this; }, json(v) { payload = v; } }, (e) => { failure = e; });
  if (failure) throw failure;
  return payload;
};

test('the sheet of today is read from the ledger and says who may check it', async () => {
  setup();
  const data = await call(controller.getSheet, { user: med });
  assert.equal(data.sheet.day, today);
  assert.deepEqual(data.sheet.rows.map((r) => [r.code, r.used, r.net, r.patients, r.inStock]), [['WEDS', 500, 500, 1, 177]]);
  assert.equal(data.sheet.days[0].status, 'pending');
  assert.deepEqual([data.canVerify, data.canReverify], [true, false]);
  const forDoctor = await call(controller.getSheet, { user: doctor, query: { period: 'month', date: today } });
  assert.deepEqual([forDoctor.canVerify, forDoctor.canReverify], [false, true]);
  assert.equal(forDoctor.sheet.days.length >= 28, true);
  const history = await call(controller.getHistory, { query: { item: String(item._id), period: 'day', date: today } });
  assert.deepEqual(history.rows.map((r) => [r.type, r.quantity, r.patientName, r.poNumber]), [['consume', 500, 'Aarav', 'PO-1']]);
  await assert.rejects(call(controller.getHistory, { query: { item: 'x' } }), /Choose the item/);
});

test('the Medicine Department verifies the day, then the doctor re-verifies it; a new stock entry asks for both again', async () => {
  const { txs, checks } = setup();
  const day = { day: today };
  await assert.rejects(call(controller.reverifyDay, { user: doctor, params: day }), /has to verify this day first/);
  await assert.rejects(call(controller.verifyDay, { user: doctor, params: day }), /Medicine Department verifies/);
  const verified = await call(controller.verifyDay, { user: med, params: day, body: { note: 'Checked with the shelf' } });
  assert.deepEqual([verified.day.status, verified.day.verified.byName, verified.day.verified.note, verified.day.verified.entries], ['verified', 'Meena', 'Checked with the shelf', 1]);
  await assert.rejects(call(controller.verifyDay, { user: med, params: day }), /already verified/);
  await assert.rejects(call(controller.reverifyDay, { user: med, params: day }), /doctor re-verifies/);
  const done = await call(controller.reverifyDay, { user: doctor, params: day });
  assert.deepEqual([done.day.status, done.day.reverified.byName], ['reverified', 'Dr Garg']);
  await assert.rejects(call(controller.reverifyDay, { user: doctor, params: day }), /already re-verified/);
  // More medicine is prepared the same day.
  const pause = () => new Promise((resolve) => { setTimeout(resolve, 5); });
  await pause();
  txs.push({ _id: new mongoose.Types.ObjectId(), item: item._id, code: 'WEDS', type: 'consume', quantity: 50, job: job._id, createdAt: new Date() });
  await pause();
  await assert.rejects(call(controller.reverifyDay, { user: doctor, params: day }), /has to verify again first/);
  // The Manager covers the Medicine Department.
  const again = await call(controller.verifyDay, { user: manager, params: day });
  assert.deepEqual([again.day.status, again.day.verified.byName, again.day.verified.entries], ['verified', 'Manager', 2]);
  assert.equal((await call(controller.reverifyDay, { user: doctor, params: day })).day.status, 'reverified');
  // Every check stays in the log.
  assert.deepEqual(checks[0].log.map((l) => [l.action, l.byName]), [['verified', 'Meena'], ['reverified', 'Dr Garg'], ['verified', 'Manager'], ['reverified', 'Dr Garg']]);
  await assert.rejects(call(controller.verifyDay, { user: med, params: { day: addDays(today, 1) } }), /has not come yet/);
  await assert.rejects(call(controller.verifyDay, { user: med, params: { day: 'today' } }), /valid date/);
});
