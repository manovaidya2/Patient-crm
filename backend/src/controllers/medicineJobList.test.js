// The Fulfilment queue list: the queue reads only the jobs still in work, the released ones come in their own
// "Completed" list (the last one released first, a page at a time, searched in the database).
const { test, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const Patient = require('../models/Patient');
const MedicineJob = require('../models/MedicineJob');
const InventorySetting = require('../models/InventorySetting');
const closedPatients = require('../utils/closedPatients');
const { resetReadCache } = require('../utils/readCache');
const { STAGES } = require('../utils/medicineJobFlow');
const controller = require('./medicineJobController');

const databaseReady = closedPatients.db.ready;
afterEach(() => { mock.restoreAll(); resetReadCache(); closedPatients.db.ready = databaseReady; });

const admin = { _id: new mongoose.Types.ObjectId(), name: 'Admin', role: 'admin' };
const med = { _id: new mongoose.Types.ObjectId(), name: 'Meena', role: 'medicine_department' };
const pcc = { _id: new mongoose.Types.ObjectId(), name: 'Aditi', role: 'assistant_doctor' };
const otherPcc = { _id: new mongoose.Types.ObjectId(), name: 'Neha', role: 'assistant_doctor' };
const at = (key) => STAGES.findIndex((s) => s.key === key);
const day = (n) => new Date(Date.UTC(2026, 11, n, 6));
const call = (handler, req) => new Promise((resolve, reject) => {
  Promise.resolve(handler({ query: {}, params: {}, body: {}, ...req }, { status() { return this; }, json: resolve }, reject)).catch(reject);
});

let serial = 0;
const job = (fields) => {
  serial += 1;
  return {
    _id: new mongoose.Types.ObjectId(), patient: new mongoose.Types.ObjectId(), patientName: `Patient ${serial}`, patientCode: `MV-${1000 + serial}`, phase: 1,
    requestId: `r${serial}`, purchaseOrder: new mongoose.Types.ObjectId(), poNumber: `PO-${5000 + serial}`, status: 'open', currentStage: 0, stages: [],
    readyByDate: day(28), createdAt: day(1), formulation: { lines: [{ key: 'ghrit' }] }, events: [{ action: 'Opened' }], ...fields,
  };
};
const released = (releasedOn, fields = {}) => job({
  status: 'released', currentStage: STAGES.length,
  stages: [{ key: 'final', doneAt: day(releasedOn - 1), doneByName: 'Aditi', fields: { result: 'PASS' } }, { key: 'release', doneAt: day(releasedOn), doneByName: 'Meena', doneByRole: 'medicine_department' }],
  ...fields,
});

// A small stand-in for the collection: the filters, sorts and pages the list asks for.
const valuesAt = (doc, dotted) => dotted.split('.').reduce((list, key) => list.flatMap((v) => (Array.isArray(v) ? v : [v])).map((v) => v?.[key]), [doc]).flatMap((v) => (Array.isArray(v) ? v : [v]));
const matches = (doc, filter) => Object.entries(filter).every(([key, want]) => {
  if (key === '$and') return want.every((part) => matches(doc, part));
  if (key === '$or') return want.some((part) => matches(doc, part));
  const got = valuesAt(doc, key);
  if (want instanceof RegExp) return got.some((v) => want.test(String(v ?? '')));
  if (want && typeof want === 'object' && !(want instanceof mongoose.Types.ObjectId)) {
    if ('$in' in want) return got.some((v) => want.$in.map(String).includes(String(v)));
    if ('$ne' in want) return got.every((v) => (want.$ne === null ? v != null : String(v) !== String(want.$ne)));
    throw new Error(`filter not known to the test: ${key}`);
  }
  return want === null ? got.every((v) => v == null) : got.some((v) => String(v) === String(want));
});
const sortKey = (doc, key, direction) => {
  const times = valuesAt(doc, key).filter((v) => v != null).map((v) => new Date(v).getTime());
  return times.length ? (direction < 0 ? Math.max(...times) : Math.min(...times)) : -Infinity;
};
const collection = (docs) => {
  const asked = [];
  mock.method(MedicineJob, 'find', (filter = {}) => {
    const query = { filter, fields: '', skip: 0, limit: 0 };
    asked.push(query);
    let rows = docs.filter((d) => matches(d, filter));
    const chain = {
      select(fields) { query.fields = fields; return chain; },
      sort(order) { rows = [...rows].sort((a, b) => Object.entries(order).reduce((r, [k, dir]) => r || (sortKey(a, k, dir) - sortKey(b, k, dir)) * dir, 0)); return chain; },
      skip(n) { query.skip = n; return chain; },
      limit(n) { query.limit = n; return chain; },
      lean: async () => rows.slice(query.skip, query.limit ? query.skip + query.limit : undefined),
    };
    return chain;
  });
  // The Completed page: matched, ordered by the time on the release stage (newest first) and cut, as the database does.
  mock.method(MedicineJob, 'aggregate', async (pipeline) => {
    const step = (name) => pipeline.find((s) => name in s)?.[name];
    assert.deepEqual(pipeline.map((s) => Object.keys(s)[0]), ['$match', '$project', '$addFields', '$sort', '$skip', '$limit', '$project']);
    assert.deepEqual(step('$sort'), { releasedSort: -1, _id: -1 });
    asked.push({ filter: step('$match'), fields: Object.keys(step('$project')).join(' '), skip: step('$skip'), limit: step('$limit') });
    const releasedAt = (d) => new Date((d.stages || []).find((s) => s.key === 'release' && s.doneAt)?.doneAt || 0).getTime();
    return docs.filter((d) => matches(d, step('$match'))).sort((a, b) => releasedAt(b) - releasedAt(a) || String(b._id).localeCompare(String(a._id))).slice(step('$skip'), step('$skip') + step('$limit'));
  });
  mock.method(MedicineJob, 'countDocuments', async (filter = {}) => docs.filter((d) => matches(d, filter)).length);
  mock.method(Patient, 'aggregate', async () => []);
  return asked;
};
const ids = (list) => list.map((j) => String(j._id ?? j.id));

test('the queue reads only the open and ready jobs; a released job never travels with it', async () => {
  const open1 = job({ readyByDate: day(20) }); const open2 = job({ readyByDate: day(12), currentStage: at('prepare') });
  const ready = job({ status: 'ready', currentStage: at('release'), readyByDate: day(15), stages: [{ key: 'final', doneAt: day(10), doneByName: 'Aditi', fields: { result: 'PASS' } }] });
  const done = [released(5), released(9), released(7)];
  const asked = collection([open1, ...done, ready, open2, job({ status: 'cancelled' })]);
  const queue = await call(controller.listJobs, { user: med, query: { status: 'active' } });
  assert.deepEqual(queue.items.map((j) => j.id), ids([open2, ready, open1]), 'soonest ready-by date first');
  assert.deepEqual(queue.items.map((j) => j.status), ['open', 'ready', 'open']);
  assert.equal(queue.total, 3);
  // Every read of whole records was either the open + ready jobs or the released ones still waiting for their box.
  for (const query of asked) {
    const status = query.filter.status;
    const withReleased = !status || status === 'released' || Boolean(status.$in?.includes('released')) || Boolean(status.$ne);
    assert.equal(withReleased && !('boxReceipt.requestedAt' in query.filter), false, 'the queue asked for released jobs');
    assert.doesNotMatch(query.fields, /formulation|events|chits|consumption|photos|reverts/, 'only the card fields are read');
  }
  assert.deepEqual({ ...queue.counts, mine: undefined }, { open: 2, ready: 1, released: 3, all: 6, active: 3, mine: undefined });
  assert.equal(queue.counts.mine.active, queue.counts.mine.open + queue.counts.mine.ready);
  // The single tabs are the same jobs, split.
  assert.deepEqual((await call(controller.listJobs, { user: med, query: { status: 'open' } })).items.map((j) => j.id), ids([open2, open1]));
  assert.deepEqual((await call(controller.listJobs, { user: med, query: { status: 'ready' } })).items.map((j) => j.id), ids([ready]));
});

test('Completed: the last one released first, a page at a time, with the number of all of them', async () => {
  const done = Array.from({ length: 7 }, (_, i) => released(3 + i * 2));
  // The doctor's confirmation recorded long after an early release does not move that job up the list.
  done[0].stages.push({ key: 'doctor', doneAt: day(30), doneByName: 'Dr Garg', fields: { result: 'PASS' } });
  const newestFirst = ids([...done].reverse());
  collection([...done, job({})]);
  const first = await call(controller.listJobs, { user: admin, query: { status: 'released', limit: '3' } });
  assert.deepEqual(first.items.map((j) => j.id), newestFirst.slice(0, 3));
  assert.equal(first.total, 7); assert.equal(first.skip, 0);
  assert.ok(first.items.every((j) => j.status === 'released' && j.releaseRequest.releasedByName === 'Meena' && j.finalVerification.result === 'PASS'));
  const next = await call(controller.listJobs, { user: admin, query: { status: 'released', limit: '3', skip: '3' } });
  assert.deepEqual(next.items.map((j) => j.id), newestFirst.slice(3, 6));
  const more = await call(controller.listJobs, { user: admin, query: { status: 'released', limit: '6' } });
  assert.deepEqual(more.items.map((j) => j.id), newestFirst.slice(0, 6), '"Show more" is the same list, longer');
  assert.equal(more.counts.released, 7); assert.equal(more.counts.active, 1);
});

test('Completed: the search is done in the database, by name, patient ID or PO number', async () => {
  const a = released(5, { patientName: 'Aarav Sharma', patientCode: 'MV-2001', poNumber: 'PO-7001' });
  const b = released(6, { patientName: 'Riya (Aarav) Verma', patientCode: 'MV-2002', poNumber: 'PO-7002' });
  const c = released(7, { patientName: 'Kabir Khan', patientCode: 'MV-2003', poNumber: 'PO-7003' });
  collection([a, b, c, job({ patientName: 'Aarav Open' })]);
  const find = async (q) => { const r = await call(controller.listJobs, { user: admin, query: { status: 'released', q, limit: '30' } }); assert.equal(r.total, r.items.length); return r.items.map((j) => j.id); };
  assert.deepEqual(await find('aarav'), ids([b, a]), 'any case, and never a job still in work');
  assert.deepEqual(await find('aarav sharma'), ids([a]), 'every word must be there');
  assert.deepEqual(await find('mv-2003'), ids([c]));
  assert.deepEqual(await find('PO-7002'), ids([b]));
  assert.deepEqual(await find('(aarav)'), ids([b]), 'signs are read as typed');
  assert.deepEqual(await find('.*'), []);
  assert.deepEqual(await find('nobody'), []);
});

test('chip numbers: a released job waits on someone only while its box is not received', async () => {
  const boxed = released(8, { boxReceipt: { requestedAt: day(9), requestedByName: 'Meena' } });
  const received = released(6, { boxReceipt: { requestedAt: day(7), receivedAt: day(8) } });
  const waiting = job({ currentStage: at('accept') });
  collection([boxed, received, released(4), waiting]);
  mock.method(InventorySetting, 'findOne', () => ({ lean: async () => ({ value: { id: String(pcc._id), name: pcc.name } }) }));
  const asAdmin = (await call(controller.listJobs, { user: admin, query: { status: 'active' } })).counts;
  assert.equal(asAdmin.released, 3); assert.equal(asAdmin.mine.released, 1, 'the box not yet received');
  assert.equal(asAdmin.all, 4);
  const asMed = (await call(controller.listJobs, { user: med, query: { status: 'active' } })).counts;
  assert.equal(asMed.mine.released, 0); assert.equal(asMed.mine.open, 1); assert.equal(asMed.mine.active, 1); assert.equal(asMed.mine.all, 1);
  const asPcc = (await call(controller.listJobs, { user: pcc, query: { status: 'active' } })).counts;
  assert.equal(asPcc.mine.released, 1); assert.equal(asPcc.mine.all, 1);
});

test('the final-check PCC and another PCC each get their own answer', async () => {
  collection([job({ currentStage: at('final') })]);
  mock.method(InventorySetting, 'findOne', () => ({ lean: async () => ({ value: { id: String(pcc._id), name: pcc.name } }) }));
  // Asked one after the other, with nothing cleared in between.
  const mine = await call(controller.listJobs, { user: pcc, query: { status: 'active' } });
  const theirs = await call(controller.listJobs, { user: otherPcc, query: { status: 'active' } });
  assert.equal(mine.counts.mine.open, 1); assert.ok(mine.items[0].actionBy.includes('assistant_doctor'));
  assert.equal(theirs.counts.mine.open, 0); assert.equal(theirs.items[0].actionBy.includes('assistant_doctor'), false);
});

test('an inactive patient: the unfinished job leaves the queue and the numbers, the released one stays in Completed', async () => {
  const gone = new mongoose.Types.ObjectId();
  const stopped = job({ patient: gone }); const history = released(5, { patient: gone }); const working = job({});
  collection([stopped, history, working]);
  closedPatients.db.ready = () => true;
  mock.method(Patient, 'distinct', async () => [gone]);
  const queue = await call(controller.listJobs, { user: admin, query: { status: 'active' } });
  assert.deepEqual(queue.items.map((j) => j.id), ids([working]));
  assert.equal(queue.counts.open, 1); assert.equal(queue.counts.all, 2);
  const done = await call(controller.listJobs, { user: admin, query: { status: 'released', limit: '30' } });
  assert.deepEqual(done.items.map((j) => j.id), ids([history]));
  assert.equal(done.items[0].patientInactive, true);
});

test('release requests: only the ready medicine is read', async () => {
  const asked = collection([released(5), job({ status: 'ready', currentStage: at('release'), stages: [{ key: 'final', doneAt: day(10), fields: { result: 'PASS' } }] })]);
  const queue = await call(controller.listReleaseRequests, { user: med });
  assert.equal(asked[0].filter.status, 'ready');
  assert.equal(queue.items.length, 1); assert.equal(queue.items[0].releaseRequest.state, 'awaiting_request');
});
