const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { serve, whyNot, forget, forgetAll, recordCacheStats, resetRecordCache, sweep, plan, warm, keepWarm } = require('./recordCache');

// A stand-in for a Mongoose model over an in-memory "database": it counts what is asked of it.
const database = (rows) => {
  const db = { rows, heads: 0, loads: [], gate: null };
  const pick = (doc, fields) => {
    if (!fields || !Object.keys(fields).length) return structuredClone(doc);
    const out = { _id: doc._id };
    for (const key of Object.keys(fields)) if (fields[key] && key in doc) out[key] = structuredClone(doc[key]);
    return out;
  };
  db.Model = {
    modelName: 'Thing',
    find(filter) {
      const q = { fields: null, sort: null, skip: 0, limit: 0 };
      const api = {
        select(fields) { q.fields = fields; return api; },
        lean() { return api; },
        sort(sort) { q.sort = sort; return api; },
        skip(n) { q.skip = n; return api; },
        limit(n) { q.limit = n; return api; },
        async exec() {
          const byId = Boolean(filter._id?.$in);
          // "Which of these records, and when was each changed" (the warm-up's light question) is not a load.
          const isLoad = byId && !(q.fields && Object.keys(q.fields).sort().join() === '_id,updatedAt');
          if (isLoad) { db.loads.push(filter._id.$in.map(String)); if (db.gate) await db.gate; } else db.heads += 1;
          if (db.down) throw new Error('database down');
          let list = db.rows.filter((row) => (byId ? filter._id.$in.map(String).includes(String(row._id)) : Object.keys(filter).every((k) => row[k] === filter[k])));
          if (q.sort) { const [[key, dir]] = Object.entries(q.sort); list = [...list].sort((a, b) => (a[key] > b[key] ? 1 : a[key] < b[key] ? -1 : 0) * dir); }
          if (q.skip) list = list.slice(q.skip);
          if (q.limit) list = list.slice(0, q.limit);
          return list.map((row) => pick(row, q.fields));
        },
      };
      return api;
    },
  };
  db.query = (filter = {}, { fields, op = 'find', ...options } = {}) => ({ op, model: db.Model, options, _fields: fields, getFilter: () => filter });
  return db;
};
const at = (n) => new Date(Date.UTC(2026, 11, 30, 10, 0, n));
const three = () => database([
  { _id: 'a', name: 'Asha', kind: 'x', big: 'A'.repeat(500), updatedAt: at(1) },
  { _id: 'b', name: 'Bala', kind: 'x', big: 'B'.repeat(500), updatedAt: at(2) },
  { _id: 'c', name: 'Chand', kind: 'y', big: 'C'.repeat(500), updatedAt: at(3) },
]);

test('an unchanged record is read from the database once; every reader gets its own copy', async () => {
  resetRecordCache();
  const db = three();
  const first = await serve(db.query());
  assert.deepEqual(first.map((d) => d.name), ['Asha', 'Bala', 'Chand']);
  assert.deepEqual(db.loads, [['a', 'b', 'c']]);
  first[0].name = 'changed by a reader';
  first[0].extra = true;
  const second = await serve(db.query());
  assert.equal(db.loads.length, 1, 'no record is pulled again');
  assert.equal(db.heads, 2, 'the database is still asked which records match');
  assert.deepEqual(second, [db.rows[0], db.rows[1], db.rows[2]]);
  assert.ok(second[0].updatedAt instanceof Date);
  assert.notEqual(second[0], first[0]);
});

test('a saved record (new updatedAt) is read again - only that one - and never served old', async () => {
  resetRecordCache();
  const db = three();
  await serve(db.query());
  db.rows[1] = { ...db.rows[1], name: 'Bala (edited)', updatedAt: at(9) };
  const again = await serve(db.query());
  assert.deepEqual(again.map((d) => d.name), ['Asha', 'Bala (edited)', 'Chand']);
  assert.deepEqual(db.loads, [['a', 'b', 'c'], ['b']]);
  // A new record and a deleted one.
  db.rows.push({ _id: 'd', name: 'Dev', kind: 'x', updatedAt: at(10) });
  db.rows.splice(0, 1);
  assert.deepEqual((await serve(db.query())).map((d) => d.name), ['Bala (edited)', 'Chand', 'Dev']);
  assert.deepEqual(db.loads[2], ['d']);
});

test('the database decides which records, their order, skip and limit', async () => {
  resetRecordCache();
  const db = three();
  await serve(db.query());
  const sorted = await serve(db.query({}, { sort: { name: -1 }, skip: 1, limit: 1 }));
  assert.deepEqual(sorted.map((d) => d.name), ['Bala']);
  const some = await serve(db.query({ kind: 'x' }));
  assert.deepEqual(some.map((d) => d.name), ['Asha', 'Bala']);
  db.rows[0].kind = 'y'; // filter no longer matches; the record itself is not asked for
  assert.deepEqual((await serve(db.query({ kind: 'x' }))).map((d) => d.name), ['Bala']);
  assert.equal(db.loads.length, 1);
  assert.deepEqual(await serve(db.query({ kind: 'none' })), []);
});

test('findOne gives one record or null', async () => {
  resetRecordCache();
  const db = three();
  const one = await serve(db.query({ kind: 'x' }, { op: 'findOne', sort: { name: -1 } }));
  assert.equal(one.name, 'Bala');
  assert.equal(await serve(db.query({ kind: 'none' }, { op: 'findOne' })), null);
  await serve(db.query({ kind: 'x' }, { op: 'findOne', sort: { name: -1 } }));
  assert.deepEqual(db.loads, [['b']]);
});

test('each field list is kept apart', async () => {
  resetRecordCache();
  const db = three();
  const names = await serve(db.query({}, { fields: { name: 1 } }));
  assert.deepEqual(names[0], { _id: 'a', name: 'Asha' });
  const whole = await serve(db.query());
  assert.equal(whole[0].big.length, 500);
  assert.deepEqual((await serve(db.query({}, { fields: { name: 1 } })))[2], { _id: 'c', name: 'Chand' });
  assert.equal(db.loads.length, 2);
});

test('a record without updatedAt cannot be checked, so it is read every time', async () => {
  resetRecordCache();
  const db = database([{ _id: 'a', name: 'Old', big: 'x' }, { _id: 'b', name: 'New', updatedAt: at(1) }]);
  await serve(db.query());
  db.rows[0].name = 'Old (edited by hand)';
  const again = await serve(db.query());
  assert.equal(again[0].name, 'Old (edited by hand)');
  assert.deepEqual(db.loads, [['a', 'b'], ['a']]);
});

test('a change the database reports drops the record even when updatedAt did not move', async () => {
  resetRecordCache();
  const db = three();
  await serve(db.query());
  db.rows[0].name = 'Asha (direct write)'; // updatedAt untouched
  assert.equal((await serve(db.query()))[0].name, 'Asha', 'not known yet');
  forget('Thing', 'a');
  assert.equal((await serve(db.query()))[0].name, 'Asha (direct write)');
  assert.deepEqual(db.loads, [['a', 'b', 'c'], ['a']]);
  db.rows[2].name = 'Chand (direct write)';
  forgetAll('Thing');
  assert.deepEqual((await serve(db.query())).map((d) => d.name), ['Asha (direct write)', 'Bala', 'Chand (direct write)']);
});

test('a record that changed while it was being read is not kept', async () => {
  resetRecordCache();
  const db = three();
  let open;
  db.gate = new Promise((resolve) => { open = resolve; });
  const reading = serve(db.query());
  await new Promise((resolve) => setImmediate(resolve));
  forget('Thing', 'b'); // reported by the database while the read is on its way
  open();
  db.gate = null;
  await reading;
  await serve(db.query());
  assert.deepEqual(db.loads, [['a', 'b', 'c'], ['b']]);
});

test('two readers asking at the same moment pull the records once', async () => {
  resetRecordCache();
  const db = three();
  let open;
  db.gate = new Promise((resolve) => { open = resolve; });
  const one = serve(db.query());
  await new Promise((resolve) => setImmediate(resolve));
  const two = serve(db.query({ kind: 'x' }));
  await new Promise((resolve) => setImmediate(resolve));
  open();
  db.gate = null;
  const [all, some] = await Promise.all([one, two]);
  assert.deepEqual(all.map((d) => d.name), ['Asha', 'Bala', 'Chand']);
  assert.deepEqual(some.map((d) => d.name), ['Asha', 'Bala']);
  assert.notEqual(all[0], some[0]);
  assert.deepEqual(db.loads, [['a', 'b', 'c']]);
});

test('over the memory limit the field list unused the longest is emptied', async () => {
  resetRecordCache();
  const before = process.env.RECORD_CACHE_MB;
  process.env.RECORD_CACHE_MB = '1';
  try {
    const rows = Array.from({ length: 30 }, (_, i) => ({ _id: `r${i}`, name: `n${i}`, big: 'z'.repeat(30 * 1024), updatedAt: at(i) }));
    const db = database(rows);
    await serve(db.query({}, { fields: { big: 1 } }));
    await new Promise((resolve) => setTimeout(resolve, 5));
    await serve(db.query());
    const s = recordCacheStats();
    assert.ok(s.bytes <= 1024 * 1024, `kept ${s.bytes} bytes`);
    assert.equal((await serve(db.query())).length, 30);
  } finally {
    if (before === undefined) delete process.env.RECORD_CACHE_MB; else process.env.RECORD_CACHE_MB = before;
  }
});

test('reads this cache is not sure about are left to the database', () => {
  const Patient = require('../models/Patient');
  const id = '64b000000000000000000000';
  assert.equal(whyNot(Patient.find({}).lean()), null);
  assert.equal(whyNot(Patient.find({}).select('patientName stages.payments').sort({ createdAt: -1 }).skip(2).limit(5).lean()), null);
  assert.equal(whyNot(Patient.findById(id).select('-activityLog').lean()), null);
  assert.equal(whyNot(Patient.findById(id)), 'not a plain read', 'a record loaded to be saved always comes from the database');
  assert.equal(whyNot(Patient.find({})), 'not a plain read');
  assert.equal(whyNot(Patient.find({}).lean({ virtuals: true })), 'not a plain read');
  assert.equal(whyNot(Patient.find({}).populate('assignedDoctor', 'name').lean()), null, 'linked names are filled in by Mongoose afterwards');
  assert.equal(whyNot(Patient.find({}).populate('assignedDoctor', 'name')), 'not a plain read');
  assert.equal(whyNot(Patient.findOne({}).lean().orFail()), 'transform');
  assert.equal(whyNot(Patient.find({}).select('+hidden name').lean()), 'special projection');
  assert.equal(whyNot(Patient.find({}).select('-activityLog -stages.payments').lean()), null);
  assert.equal(whyNot(Patient.find({}).select('name -_id').lean()), 'projection without _id');
  assert.equal(whyNot(Patient.find({}).select({ _id: 0, name: 1 }).lean()), 'projection without _id');
  assert.equal(whyNot(Patient.find({}).select({ stages: { $slice: 1 } }).lean()), 'special projection');
  assert.equal(whyNot(Patient.find({}).select('_id').lean()), 'only _id');
  assert.equal(whyNot(Patient.find({}).lean().collation({ locale: 'en' })), 'option collation');
  assert.equal(whyNot(Patient.find({}).lean().session({ id: 1 })), 'option session');
  assert.equal(whyNot(Patient.countDocuments({})), 'other operation');
  assert.equal(Patient.schema.options.recordCache, true);
});

test('purchase orders, medicine jobs and stock items: plain reads are answered here, a record read to be changed never is', () => {
  const PurchaseOrder = require('../models/PurchaseOrder');
  const MedicineJob = require('../models/MedicineJob');
  const StockItem = require('../models/StockItem');
  const id = new (require('mongoose').Types.ObjectId)();
  for (const Model of [PurchaseOrder, MedicineJob, StockItem]) {
    assert.equal(Model.schema.options.recordCache, true, `${Model.modelName} carries the cache`);
    assert.equal(whyNot(Model.find({}).lean()), null);
    assert.equal(whyNot(Model.findById(id).lean()), null);
    // Loaded to be saved (stock moved, a stage completed, a PO edited): always from the database.
    assert.equal(whyNot(Model.findById(id)), 'not a plain read');
    assert.equal(whyNot(Model.find({ _id: { $in: [id] } })), 'not a plain read');
    assert.equal(whyNot(Model.findOne({ _id: id })), 'not a plain read');
  }
  // The reads the pages make.
  assert.equal(whyNot(MedicineJob.find({ status: { $in: ['open', 'ready'] } }).select('patient patientName status currentStage stages.key stages.doneAt stages.fields.result').sort({ readyByDate: 1, createdAt: -1 }).lean()), null);
  assert.equal(whyNot(MedicineJob.find({ 'stages.key': 'prepare' }).select('stages.key stages.doneAt formulation.lines.packed formulation.lines.stockCode formulation.lines.bottles formulation.lines.name').lean()), null);
  assert.equal(whyNot(PurchaseOrder.find({}).select('-events').sort({ createdAt: -1 }).limit(2000).lean()), null);
  assert.equal(whyNot(StockItem.find({ deletedAt: null }).sort({ kind: 1, name: 1 }).lean()), null);
  assert.equal(whyNot(StockItem.find({ isActive: { $ne: false } }).lean()), null);
  // Counting and grouping stay with the database.
  assert.equal(whyNot(MedicineJob.countDocuments({ status: 'released' })), 'other operation');
  assert.equal(whyNot(StockItem.find({}).distinct('_id')), 'other operation');
});

test('care sessions and appointment entries: plain reads are answered here, a record read to be changed never is', () => {
  const CareSession = require('../models/CareSession');
  const Entry = require('../models/AppointmentManagementEntry');
  const id = new (require('mongoose').Types.ObjectId)();
  for (const Model of [CareSession, Entry]) {
    assert.equal(Model.schema.options.recordCache, true, `${Model.modelName} carries the cache`);
    assert.equal(whyNot(Model.find({}).lean()), null);
    assert.equal(whyNot(Model.findById(id).lean()), null);
    // Loaded to be saved (a call written, a session completed, a registration sent): always from the database.
    assert.equal(whyNot(Model.findById(id)), 'not a plain read');
    assert.equal(whyNot(Model.find({ _id: { $in: [id] } })), 'not a plain read');
    assert.equal(whyNot(Model.findOne({ _id: id })), 'not a plain read');
    assert.equal(whyNot(Model.countDocuments({})), 'other operation');
  }
  // The reads the pages make.
  assert.equal(whyNot(CareSession.find({ status: { $in: ['pending', 'scheduled'] } }).select('-form.answers -log').sort({ targetDate: 1 }).limit(1000).lean()), null);
  assert.equal(whyNot(CareSession.find({ patient: id }).select('-form.answers -log').sort({ phase: 1, day: 1 }).lean()), null);
  assert.equal(whyNot(CareSession.find({ assignee: id, reminders: { $elemMatch: { doneAt: null } } }).select('patient code callAt reminders attempts.at attempts.calledAt').lean()), null);
  assert.equal(whyNot(Entry.find({ appointmentDate: '2026-12-31' }).select('-callHistory').lean()), null);
  assert.equal(whyNot(Entry.find({ appointmentDate: { $gte: '2026-12-01', $lte: '2026-12-31' } }).select('appointmentDate salesValues values registration postCounseling visitFlow sourceAppointment').populate('sourceAppointment', 'consultationFee').sort({ appointmentDate: 1, tokenNumber: 1 }).lean()), null);
  assert.equal(whyNot(Entry.find({}).select('appointmentDate values.6ab7b2adbf916b34dfd9f5f7 salesValues.6ab7b2adbf916b34dfd9f5f7').lean()), null, 'one key of a Map is a plain field list');
  // Lists read as documents (their values are Maps) and "is there one" stay with the database.
  assert.equal(whyNot(Entry.find({ 'registration.status': 'sent' }).sort({ 'registration.sentAt': -1 }).limit(500)), 'not a plain read');
  assert.equal(whyNot(CareSession.find({}).distinct('patient')), 'other operation');
});

test('a list that is only shown: documents made from the plain records, which cannot be saved', async () => {
  const mongoose = require('mongoose');
  const { shown } = require('./recordCache');
  const Entry = require('../models/AppointmentManagementEntry');
  const key = '6abb6329297d3a5387593670';
  const who = new mongoose.Types.ObjectId('64b0000000000000000000aa');
  const raw = () => [
    { _id: new mongoose.Types.ObjectId('64b000000000000000000001'), appointmentDate: '2026-12-31', appointmentCode: 'APT-1', entryAt: at(0), values: { [key]: 'MV-1' }, salesValues: {}, registration: { status: 'sent', fields: { patientName: 'A' } }, createdBy: who, createdByName: 'R', updatedAt: at(1) },
    { _id: new mongoose.Types.ObjectId('64b000000000000000000002'), appointmentDate: '2026-12-31', entryAt: at(0), values: {}, createdBy: who, createdByName: 'R', updatedAt: at(2) },
  ];
  const asked = [];
  const query = (over = {}) => ({ op: 'find', model: Entry, _mongooseOptions: {}, _fields: undefined, lean() { asked.push('plain'); return this; }, exec: async () => raw(), ...over });
  const docs = await shown(query());
  assert.deepEqual(asked, ['plain'], 'the records are asked for as a plain read');
  assert.equal(docs.length, 2);
  assert.ok(docs[0] instanceof Entry);
  assert.equal(docs[0].isNew, false);
  assert.equal(docs[0].values.get(key), 'MV-1', 'Map fields read as they do after a read by Mongoose');
  assert.equal(docs[0].registration.fields.get('patientName'), 'A');
  assert.equal(docs[1].callStatus, 'pending', 'schema defaults are there');
  assert.equal(docs[1].registration, undefined);
  assert.deepEqual(docs.map((d) => d.toObject()), raw().map((row) => Entry.hydrate(row).toObject()));
  await assert.rejects(() => docs[0].save(), /read to be shown/);
  docs[0].appointmentCode = 'changed';
  await assert.rejects(() => docs[0].save(), /read to be shown/);

  // Anything else runs as it always did: what was given is handed back untouched, and nothing is asked as a plain read.
  asked.length = 0;
  const others = [query({ _mongooseOptions: { lean: true } }), query({ _mongooseOptions: { populate: { x: {} } } }), query({ _fields: { values: 1 } }), query({ op: 'findOne' }), query({ model: { schema: { options: {} } } })];
  for (const other of others) assert.equal(await shown(other), other);
  assert.deepEqual(asked, []);
  assert.deepEqual(await shown(Promise.resolve(['what a test stand-in gives'])), ['what a test stand-in gives']);
});

// --- what is kept does not only grow, and a restart does not start from nothing ---
const hex = (n) => n.toString(16).padStart(24, '0');
const people = (n = 3) => {
  const db = database(Array.from({ length: n }, (_, i) => ({ _id: hex(i + 1), name: `Name ${i + 1}`, kind: i < 2 ? 'x' : 'y', big: String.fromCharCode(65 + (i % 26)).repeat(500), updatedAt: at(i + 1) })));
  db.Model.schema = { options: { recordCache: true } };
  db.connection = { model: (name) => { if (name !== 'Thing') throw new Error(`no model ${name}`); return db.Model; } };
  return db;
};
const withEnv = async (values, fn) => {
  const before = Object.fromEntries(Object.keys(values).map((k) => [k, process.env[k]]));
  Object.assign(process.env, values);
  try { return await fn(); } finally { for (const [k, v] of Object.entries(before)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('a record nobody asked for in RECORD_CACHE_HOURS leaves memory; one still in use stays', () => withEnv({ RECORD_CACHE_HOURS: '1' }, async () => {
  resetRecordCache();
  const db = people();
  const t0 = Date.now();
  await serve(db.query());
  assert.equal(sweep(t0 + 30 * 60 * 1000), 0, 'half an hour later all are kept');
  await sleep(80);
  await serve(db.query({ kind: 'y' })); // the third record is asked for again
  const kept = recordCacheStats().bytes;
  assert.equal(sweep(t0 + 60 * 60 * 1000 + 40), 2, 'the two not asked for again leave');
  const s = recordCacheStats();
  assert.equal(s.records, 1);
  assert.ok(s.bytes < kept && s.bytes > 0);
  db.loads = [];
  assert.deepEqual((await serve(db.query())).map((d) => d.name), ['Name 1', 'Name 2', 'Name 3']);
  assert.deepEqual(db.loads, [[hex(1), hex(2)]], 'they are simply read again when someone asks');
  assert.equal(sweep(Date.now() + 2 * 60 * 60 * 1000), 3);
  assert.deepEqual([recordCacheStats().records, recordCacheStats().bytes, recordCacheStats().shelves], [0, 0, 0], 'an empty, unused field list goes too');
}));

test('notes of reported changes do not pile up, but a read in progress keeps the one it needs', async () => {
  resetRecordCache();
  const db = people();
  for (let i = 0; i < 500; i += 1) forget('Thing', hex(1000 + i));
  assert.equal(recordCacheStats().changeNotes, 500);
  sweep();
  assert.equal(recordCacheStats().changeNotes, 0);
  let open;
  db.gate = new Promise((resolve) => { open = resolve; });
  const reading = serve(db.query());
  await sleep(5);
  db.rows[0].name = 'changed by hand'; // updatedAt not moved
  forget('Thing', hex(1));
  sweep();
  assert.equal(recordCacheStats().changeNotes, 1, 'the read that began before the change still needs it');
  open(); db.gate = null;
  await reading;
  assert.equal(recordCacheStats().records, 2, 'the record that changed while it was read is not kept');
  assert.equal((await serve(db.query()))[0].name, 'changed by hand');
  sweep();
  assert.equal(recordCacheStats().changeNotes, 0);
});

test('the saved plan holds field lists, ids and times - never anything of a record', async () => {
  resetRecordCache();
  const db = people();
  await serve(db.query());
  await serve(db.query({}, { fields: { name: 1 } }));
  const saved = plan();
  const text = JSON.stringify(saved);
  assert.ok(!text.includes('Name') && !text.includes('AAAA'), 'no value of a record');
  assert.deepEqual(saved.shelves.map((s) => [s.name, s.fields, s.rows.map((r) => r[0]).sort()]).sort((a, b) => JSON.stringify(a[1]).localeCompare(JSON.stringify(b[1]))),
    [['Thing', { name: 1 }, [hex(1), hex(2), hex(3)]], ['Thing', null, [hex(1), hex(2), hex(3)]]].sort((a, b) => JSON.stringify(a[1]).localeCompare(JSON.stringify(b[1]))));
  assert.ok(saved.shelves.every((s) => s.rows.every((r) => r.length === 2 && typeof r[1] === 'number')));
});

test('after a restart the records of the plan are read again: the first reader pulls nothing', async () => {
  resetRecordCache();
  const db = people(5);
  const before = await serve(db.query());
  const light = await serve(db.query({}, { fields: { name: 1 } }));
  const saved = JSON.parse(JSON.stringify(plan()));
  resetRecordCache(); // the restart
  // Meanwhile: one record was saved (new updatedAt), one was deleted.
  db.rows[1].name = 'Saved while the server was down'; db.rows[1].updatedAt = at(50);
  db.rows.splice(4, 1);
  db.loads = [];
  const result = await warm(db.connection, saved, { chunk: 2 });
  assert.deepEqual([result.lists, result.records, result.halted], [2, 8, '']);
  assert.ok(result.bytes > 0 && recordCacheStats().records === 8);
  const loadsOfWarmUp = db.loads.length;
  const after = await serve(db.query());
  const lightAfter = await serve(db.query({}, { fields: { name: 1 } }));
  assert.equal(db.loads.length, loadsOfWarmUp, 'the first readers after the warm-up pull no record');
  assert.deepEqual(after.map((d) => d.name), ['Name 1', 'Saved while the server was down', 'Name 3', 'Name 4']);
  assert.deepEqual(lightAfter, [{ _id: hex(1), name: 'Name 1' }, { _id: hex(2), name: 'Saved while the server was down' }, { _id: hex(3), name: 'Name 3' }, { _id: hex(4), name: 'Name 4' }]);
  assert.deepEqual(after[0], before[0]);
  assert.deepEqual(light[2], lightAfter[2]);
});

test('the warm-up never pulls a record twice, keeps the old "last asked for" time, and skips what it cannot trust', () => withEnv({ RECORD_CACHE_HOURS: '10' }, async () => {
  resetRecordCache();
  const db = people(4);
  const now = Date.now();
  const hour = 60 * 60 * 1000;
  const saved = { v: 1, savedAt: now, shelves: [
    { name: 'Thing', fields: null, usedAt: now - hour, rows: [[hex(1), now - hour], [hex(2), now - 9 * hour], [hex(3), now - 11 * hour], ['not an id', now], [hex(4)]] },
    { name: 'Gone', fields: null, usedAt: now, rows: [[hex(1), now]] },
    { name: 'Thing', fields: { $where: 1 }, usedAt: now, rows: [[hex(1), now]] },
    { name: 'Thing', fields: { name: { $slice: 1 } }, usedAt: now, rows: [[hex(1), now]] },
    { name: 'Thing', fields: { _id: 1, updatedAt: 1 }, usedAt: now, rows: [[hex(1), now]] },
  ] };
  await serve(db.query({ name: 'Name 1' })); // a page asked for the first record before the warm-up got to it
  db.loads = [];
  const result = await warm(db.connection, saved);
  assert.deepEqual([result.lists, result.records, result.halted], [1, 1, '']);
  assert.deepEqual(db.loads, [[hex(2)]], 'only the record not here yet, and not the one older than the limit');
  // The second record was last asked for 9 hours before the restart: 2 hours later it has not been asked for in 11.
  assert.equal(sweep(now + 2 * hour), 1);
  assert.deepEqual(plan(now + 2 * hour).shelves[0].rows.map((r) => r[0]), [hex(1)]);
  // Other shapes of a plan are ignored.
  for (const odd of [null, {}, { v: 2, shelves: saved.shelves }, { v: 1, shelves: 'x' }, { v: 1, shelves: [null, 5, { name: 'Thing' }] }]) assert.equal((await warm(db.connection, odd)).records, 0);
}));

test('the warm-up stops at the memory limit and when the database cannot be reached, without failing', () => withEnv({ RECORD_CACHE_MB: '1' }, async () => {
  resetRecordCache();
  const rows = Array.from({ length: 60 }, (_, i) => ({ _id: hex(i + 1), name: `n${i}`, big: 'z'.repeat(30 * 1024), updatedAt: at(i % 50) }));
  const db = database(rows);
  db.Model.schema = { options: { recordCache: true } };
  const connection = { model: () => db.Model };
  const saved = { v: 1, savedAt: Date.now(), shelves: [{ name: 'Thing', fields: null, usedAt: Date.now(), rows: rows.map((r) => [r._id, Date.now()]) }] };
  const result = await warm(connection, saved, { chunk: 5, parallel: 1 });
  assert.equal(result.halted, 'memory limit reached');
  assert.ok(result.records < 60 && recordCacheStats().bytes <= 1024 * 1024, `${result.records} records, ${recordCacheStats().bytes} bytes`);
  resetRecordCache();
  db.down = true;
  const failed = await warm(connection, saved, { chunk: 5 });
  assert.deepEqual([failed.records, failed.halted], [0, 'database down']);
  let asked = 0;
  const stopped = await warm(connection, saved, { chunk: 5, stopped: () => { asked += 1; return true; } });
  assert.deepEqual([stopped.records, stopped.halted, asked > 0], [0, 'stopped', true]);
}));

test('keepWarm: the plan goes to its file, and the next start warms memory from it', async () => {
  resetRecordCache();
  const file = path.join(os.tmpdir(), `record-cache-plan-test-${process.pid}-${Date.now()}`, 'plan.json');
  try {
    const db = people();
    const logs = [];
    const first = keepWarm(db.connection, { file, everyMs: 60 * 60 * 1000, log: (m) => logs.push(m) });
    assert.equal(await first.done, null, 'the first start has nothing to warm');
    await first.save();
    assert.equal(fs.existsSync(file), false, 'nothing in use: no file');
    await serve(db.query());
    await first.save();
    first.stop();
    const text = fs.readFileSync(file, 'utf8');
    assert.ok(text.includes(hex(1)) && !text.includes('Name') && !text.includes('AAAA'), 'ids only');
    assert.deepEqual(logs, []);

    resetRecordCache(); // the restart
    db.loads = [];
    const second = keepWarm(db.connection, { file, everyMs: 60 * 60 * 1000, log: (m) => logs.push(m) });
    const result = await second.done;
    second.stop();
    assert.equal(result.records, 3);
    assert.match(logs.join('\n'), /^Record cache: warm-up done: 3 records, \d+\.\d MB in \d+ s$/);
    const loads = db.loads.length;
    assert.equal((await serve(db.query())).length, 3);
    assert.equal(db.loads.length, loads);

    // Switched off: nothing is read at the start.
    resetRecordCache();
    db.loads = [];
    await withEnv({ RECORD_CACHE_WARM: 'off' }, async () => { const off = keepWarm(db.connection, { file, log: (m) => logs.push(m) }); assert.equal(await off.done, null); off.stop(); });
    await withEnv({ RECORD_CACHE: 'off' }, async () => { const off = keepWarm(db.connection, { file }); assert.equal(await off.done, null); off.stop(); });
    assert.deepEqual(db.loads, []);
    // A broken file is ignored.
    fs.writeFileSync(file, '{ not json');
    const broken = keepWarm(db.connection, { file, log: (m) => logs.push(m) });
    assert.equal(await broken.done, null);
    broken.stop();
  } finally {
    fs.rmSync(path.dirname(file), { recursive: true, force: true });
  }
});
