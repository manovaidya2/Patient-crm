const test = require('node:test');
const assert = require('node:assert/strict');
const { serve, whyNot, forget, forgetAll, recordCacheStats, resetRecordCache } = require('./recordCache');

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
          const isLoad = Boolean(filter._id?.$in);
          if (isLoad) { db.loads.push(filter._id.$in.map(String)); if (db.gate) await db.gate; } else db.heads += 1;
          let list = db.rows.filter((row) => (isLoad ? filter._id.$in.map(String).includes(String(row._id)) : Object.keys(filter).every((k) => row[k] === filter[k])));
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
