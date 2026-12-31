// Record cache: a big record travels from the database once, not once per list per screen.
//
// The link to the database is slow (about 97 KB/s for one connection, measured 2026-12-30), and the same patients were
// pulled whole again and again for badges, lists and pages. With this plugin on a model, a plain read (`.lean()`) asks
// the database only "which records, in which order, and when was each last changed" (_id + updatedAt: a few bytes a
// record). The record itself comes from memory when its updatedAt is the one the database has just given; otherwise
// that one record is read again. So:
//   - the database still decides which records match, their order, skip and limit;
//   - a changed record is never served old: its updatedAt no longer matches what is kept;
//   - what is kept is bytes (BSON), opened afresh for every reader, so no reader can change the kept copy, and nothing
//     kept here is ever written back. A read that loads a record in order to change it (not lean) never comes here:
//     every save reads from the database, as before.
// A write that does not move updatedAt (a direct collection write, an edit by hand in Atlas) is caught by the change
// stream (watchChanges): the record leaves memory the moment the database reports the change.
//
// Anything this file is not sure about (transforms, sessions, special projections) is left alone and goes to
// the database as before, and so does any read in which this file itself fails.
// RECORD_CACHE=off in .env turns all of it off.
//
// What is kept does not only grow: a record nobody asked for in RECORD_CACHE_HOURS (default 72) leaves memory, and
// over RECORD_CACHE_MB (default 256) the field lists unused the longest are emptied (sweep, trim).
// After a restart memory is empty, so the first reads would pull everything again. keepWarm writes, every few
// minutes, which records were in use (their ids and field lists only - never a record) to a small file, and after a
// restart reads those records again behind the scenes, so the first page of the day is as quick as the second.
// RECORD_CACHE_WARM=off turns the warm-up off.
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
// Mongoose's own helper for "populate on a plain read" (the same call its find / findOne make).
const queryHelpers = require('mongoose/lib/queryHelpers');

const { BSON } = mongoose.mongo;
const BYPASS = Symbol('recordCache.bypass');
const enabled = () => String(process.env.RECORD_CACHE || '').toLowerCase() !== 'off';
const limitBytes = () => Math.max(1, Number(process.env.RECORD_CACHE_MB) || 256) * 1024 * 1024;
const maxAgeMs = () => Math.max(1, Number(process.env.RECORD_CACHE_HOURS) || 72) * 60 * 60 * 1000;

// One shelf per model + field list: the same record is kept once for every different field list it is read with.
const shelves = new Map(); // "<Model>|<fields>" -> { key, name, fields, rows: Map(id -> { ver, buf, usedAt }), loading: Map("id:ver" -> Promise), bytes, usedAt }
const dropped = new Map(); // "<Model>" -> { all: seq, ids: Map(id -> seq) }: what the database reported as changed, and when
const active = new Map(); // a read in progress -> the change count (seq) when it began
let seq = 0;
let totalBytes = 0;
const fresh = () => ({ reads: 0, fromMemory: 0, fromDatabase: 0, left: {} });
let stats = fresh();

const fieldsKey = (fields) => (fields && Object.keys(fields).length ? JSON.stringify(Object.keys(fields).sort().map((k) => [k, fields[k] ? 1 : 0])) : '*');
const shelfOf = (name, fields, usedAt = Date.now()) => {
  const key = `${name}|${fieldsKey(fields)}`;
  let shelf = shelves.get(key);
  if (!shelf) { shelf = { key, name, fields: fields && Object.keys(fields).length ? { ...fields } : null, rows: new Map(), loading: new Map(), bytes: 0, usedAt: 0 }; shelves.set(key, shelf); }
  shelf.usedAt = Math.max(shelf.usedAt, usedAt);
  return shelf;
};
const droppedOf = (name) => {
  let d = dropped.get(name);
  if (!d) { d = { all: 0, ids: new Map() }; dropped.set(name, d); }
  return d;
};
const removeRow = (shelf, id) => {
  const row = shelf.rows.get(id);
  if (!row) return;
  shelf.rows.delete(id);
  shelf.bytes -= row.buf.length;
  totalBytes -= row.buf.length;
};
const emptyShelf = (shelf) => { totalBytes -= shelf.bytes; shelf.bytes = 0; shelf.rows.clear(); };

// The database said this record changed: it is read again the next time it is asked for.
const forget = (name, id) => {
  seq += 1;
  droppedOf(name).ids.set(String(id), seq);
  for (const shelf of shelves.values()) if (shelf.name === name) removeRow(shelf, String(id));
};
// Every record of the model (a change that cannot be tied to one record, or changes that may have been missed).
const forgetAll = (name) => {
  seq += 1;
  const d = droppedOf(name);
  d.all = seq;
  d.ids.clear();
  for (const shelf of shelves.values()) if (shelf.name === name) emptyShelf(shelf);
};

// Over the memory limit: the field lists not asked for the longest go first.
const trim = (keep) => {
  const limit = limitBytes();
  if (totalBytes <= limit) return;
  const oldest = [...shelves.values()].filter((s) => s !== keep).sort((a, b) => a.usedAt - b.usedAt);
  for (const shelf of oldest) {
    if (totalBytes <= limit * 0.8) break;
    emptyShelf(shelf);
    if (!shelf.loading.size) shelves.delete(shelf.key);
  }
  if (totalBytes > limit) emptyShelf(keep);
};

// Now and then (keepWarm): a record nobody asked for in RECORD_CACHE_HOURS leaves memory, and so do field lists left
// empty and notes of changes that no read in progress still needs. Returns how many records left.
const sweep = (now = Date.now()) => {
  const oldest = now - maxAgeMs();
  let removed = 0;
  for (const shelf of [...shelves.values()]) {
    for (const [id, row] of shelf.rows) if (row.usedAt < oldest) { removeRow(shelf, id); removed += 1; }
    if (!shelf.rows.size && !shelf.loading.size && shelf.usedAt < oldest) shelves.delete(shelf.key);
  }
  // A reported change matters only to a read that began before it.
  let floor = seq;
  for (const began of active.values()) if (began < floor) floor = began;
  for (const d of dropped.values()) for (const [id, at] of d.ids) if (at <= floor) d.ids.delete(id);
  return removed;
};

const OPTIONS = new Set(['sort', 'skip', 'limit']);
// Why a read is left to the database as it is (null: it can be served from here).
const whyNot = (query) => {
  if (query.op !== 'find' && query.op !== 'findOne') return 'other operation';
  const mo = query._mongooseOptions || {};
  if (mo.lean !== true) return 'not a plain read';
  const extra = Object.keys(mo).find((k) => k !== 'lean' && k !== 'populate' && mo[k] != null);
  if (extra) return extra;
  if ((query._transforms || []).length) return 'transform';
  const options = query.options || {};
  const option = Object.keys(options).find((k) => options[k] !== undefined && !OPTIONS.has(k));
  if (option) return `option ${option}`;
  if (options.limit != null && !(Number.isInteger(options.limit) && options.limit >= 0)) return 'option limit';
  if (options.skip != null && !(Number.isInteger(options.skip) && options.skip >= 0)) return 'option skip';
  const fields = query._fields;
  if (fields) {
    const keys = Object.keys(fields);
    for (const key of keys) {
      const value = fields[key];
      // select('-log') is kept by Mongoose as { '-log': 0 } and means the same as { log: 0 }.
      const path = key.startsWith('-') && value === 0 ? key.slice(1) : key;
      if (/^[+\-$]/.test(path) || path.includes('$') || !(value === 0 || value === 1 || value === true || value === false)) return 'special projection';
      if (path === '_id' && !value) return 'projection without _id';
    }
    // Already as light as the question asked here.
    if (keys.length && keys.every((k) => (k === '_id' || k === 'updatedAt') && fields[k])) return 'only _id';
  }
  return null;
};

// The records themselves, straight from the database (with the reader's own field list).
const load = (Model, fields, ids) => {
  const q = Model.find({ _id: { $in: ids } });
  if (fields && Object.keys(fields).length) q.select(fields);
  q.lean();
  q[BYPASS] = true;
  return q.exec();
};

// Reads `wanted` ([{ id, _id, ver }]) from the database and keeps them. Resolves to Map(id -> { doc, buf }).
const loadAndKeep = (shelf, Model, fields, wanted, startSeq) => {
  const run = (async () => {
    const docs = await load(Model, fields, wanted.map((w) => w._id));
    stats.fromDatabase += docs.length;
    const byId = new Map(docs.map((doc) => [String(doc._id), doc]));
    const d = droppedOf(shelf.name);
    const out = new Map();
    for (const w of wanted) {
      const doc = byId.get(w.id);
      if (!doc) continue; // deleted in between
      const buf = BSON.serialize(doc);
      out.set(w.id, { doc, buf });
      // Kept only when it can be checked later (has updatedAt) and the database reported no change since we started.
      if (w.ver === null || d.all > startSeq || (d.ids.get(w.id) || 0) > startSeq) continue;
      removeRow(shelf, w.id);
      shelf.rows.set(w.id, { ver: w.ver, buf, usedAt: w.usedAt || Date.now() });
      shelf.bytes += buf.length;
      totalBytes += buf.length;
    }
    trim(shelf);
    return out;
  })();
  const keys = wanted.filter((w) => w.ver !== null).map((w) => `${w.id}:${w.ver}`);
  for (const key of keys) shelf.loading.set(key, run);
  const done = () => { for (const key of keys) if (shelf.loading.get(key) === run) shelf.loading.delete(key); };
  run.then(done, done);
  return run;
};

const MISSING = Symbol('recordCache.missing');
// Answers a plain find / findOne: the database gives _id + updatedAt, memory gives the records it still has right.
const serve = async (query) => {
  const token = {};
  active.set(token, seq);
  try { return await answerFromMemory(query, seq); } finally { active.delete(token); }
};
const answerFromMemory = async (query, startSeq) => {
  const Model = query.model;
  const one = query.op === 'findOne';
  const options = query.options || {};
  const heads = Model.find(query.getFilter()).select({ _id: 1, updatedAt: 1 }).lean();
  heads[BYPASS] = true;
  if (options.sort) heads.sort(options.sort);
  if (options.skip) heads.skip(options.skip);
  if (one) heads.limit(1); else if (options.limit) heads.limit(options.limit);
  const list = await heads.exec();
  stats.reads += 1;
  if (!list.length) return one ? null : [];

  const fields = query._fields;
  const shelf = shelfOf(Model.modelName, fields);
  const out = new Array(list.length).fill(MISSING);
  const own = [];
  const waits = [];
  const now = Date.now();
  list.forEach((head, i) => {
    const id = String(head._id);
    const ver = head.updatedAt instanceof Date ? head.updatedAt.getTime() : null;
    const row = ver === null ? null : shelf.rows.get(id);
    if (row && row.ver === ver) { row.usedAt = now; out[i] = BSON.deserialize(row.buf); stats.fromMemory += 1; return; }
    // Someone else is reading this very record right now: wait for theirs instead of pulling it twice.
    const running = ver === null ? null : shelf.loading.get(`${id}:${ver}`);
    if (running) waits.push(running.then((got) => { const hit = got.get(id); if (hit) { out[i] = BSON.deserialize(hit.buf); stats.fromMemory += 1; } }));
    else own.push({ i, id, _id: head._id, ver });
  });
  if (own.length) {
    const got = await loadAndKeep(shelf, Model, fields, own, startSeq);
    for (const w of own) { const hit = got.get(w.id); if (hit) out[w.i] = hit.doc; }
  }
  if (waits.length) await Promise.all(waits);
  const docs = out.filter((doc) => doc !== MISSING);
  return one ? (docs[0] || null) : docs;
};

let warned = 0;
// Mongoose "pre find / findOne": answers from here when it can, else lets the query run as it always did.
async function answer() {
  if (this[BYPASS] || !enabled()) return;
  let result;
  try {
    const populate = this._mongooseOptions?.lean === true && this._mongooseOptions.populate;
    // As Mongoose does before it reads: the linked paths join the field list, so their ids are read too.
    if (populate) this._applyPaths();
    const reason = whyNot(this);
    if (reason) { stats.left[reason] = (stats.left[reason] || 0) + 1; return; }
    result = await serve(this);
    // Linked names (populate) are filled in by Mongoose itself, exactly as after its own read.
    if (populate && result && (!Array.isArray(result) || result.length)) {
      result = await this.model.populate(result, queryHelpers.preparePopulationOptionsMQ(this, this._mongooseOptions));
    }
  } catch (error) {
    // The database cannot be reached, or the filter itself is wrong (a bad id): the read would fail the same way, so
    // it gets that same error now instead of waiting and failing a second time.
    if (/^(Mongo(ose)?(ServerSelection|Network|NotConnected|PoolCleared)|CastError$)/.test(error?.name || '')) throw error;
    stats.left.error = (stats.left.error || 0) + 1;
    if (Date.now() - warned > 60000) { warned = Date.now(); console.error(`Record cache skipped for a ${this.model?.modelName} read: ${error.message}`); }
    return;
  }
  throw mongoose.skipMiddlewareFunction(result);
}

// models/X.js: schema.plugin(recordCache.plugin) before mongoose.model(...). Needs `timestamps: true` (updatedAt).
const plugin = (schema) => {
  if (!schema.options.timestamps || schema.options.read) return;
  schema.set('recordCache', true);
  schema.pre('find', answer);
  schema.pre('findOne', answer);
};

// Listens to the database for changes of the cached models, so a record changed without moving updatedAt is dropped
// too. Never throws and never stops the server: without it the updatedAt check still covers every save of the app.
// Returns a function that stops listening.
// onChange(modelName, id): told of every reported change (id null: any record of that model; modelName null: changes
// may have been missed while not listening). Used for the pages' live signal (realtime/recordSignal); it never
// decides what is kept here.
const watchChanges = (connection = mongoose.connection, { log = console.log, retryMs = 5000, maxRetryMs = 5 * 60 * 1000, onChange = null } = {}) => {
  let stream = null;
  let timer = null;
  let stopped = false;
  let wait = retryMs;
  let down = false;
  const stop = () => { stopped = true; clearTimeout(timer); const s = stream; stream = null; if (s) Promise.resolve().then(() => s.close()).catch(() => {}); };
  try {
    if (!enabled()) return stop;
    const models = connection.modelNames().map((name) => connection.model(name)).filter((Model) => Model.schema.options.recordCache);
    if (!models.length) return stop;
    const byCollection = new Map(models.map((Model) => [Model.collection.name, Model.modelName]));
    const forgetEverything = () => { for (const name of byCollection.values()) forgetAll(name); };
    const tell = (name, id) => { if (onChange) try { onChange(name, id); } catch { /* the signal is a convenience */ } };
    const later = (error) => {
      // Changes may be missed while not listening: nothing kept can be trusted for them.
      forgetEverything();
      if (!down) { down = true; log(`Record cache: not listening to database changes${error ? ` (${error.message})` : ''}; trying again`); }
      timer = setTimeout(open, wait);
      if (timer.unref) timer.unref();
      wait = Math.min(wait * 2, maxRetryMs);
    };
    const again = (s, error) => {
      if (stopped || stream !== s) return;
      stream = null;
      Promise.resolve().then(() => s.close()).catch(() => {});
      later(error);
    };
    function open() {
      if (stopped) return;
      forgetEverything();
      let s;
      try {
        // Only what is needed to know which record changed; the record itself is not sent.
        s = connection.watch([
          { $match: { 'ns.coll': { $in: [...byCollection.keys()] } } },
          { $project: { operationType: 1, ns: 1, documentKey: 1 } },
        ]);
      } catch (error) { later(error); return; }
      stream = s;
      s.on('change', (event) => {
        if (stream !== s) return;
        if (down) { down = false; log('Record cache: listening to database changes again'); tell(null, null); }
        wait = retryMs;
        const name = byCollection.get(event?.ns?.coll);
        if (!name) return;
        if (event.documentKey?._id != null) forget(name, event.documentKey._id); else forgetAll(name);
        tell(name, event.documentKey?._id ?? null);
      });
      s.on('error', (error) => again(s, error));
      s.on('close', () => again(s));
      s.on('end', () => again(s));
    }
    open();
  } catch (error) {
    log(`Record cache: database changes are not listened to (${error.message})`);
  }
  return stop;
};

// A list that is only shown, but whose code reads documents (Map fields, schema defaults): the records come as a plain
// read - so through this cache - and are made into documents the way Mongoose itself does after its own read.
// They are for showing only: saving one is refused, so nothing that came from memory can ever be written back.
function notForSaving() { return Promise.reject(new Error(`${this.constructor.modelName}: this record was read to be shown, it cannot be saved`)); }
const shown = async (query) => {
  const mo = query?._mongooseOptions;
  // Anything but a plain "find these documents" of a cached model runs as it always did.
  if (!mo || query.op !== 'find' || mo.lean || mo.populate || !query.model?.schema?.options?.recordCache) return query;
  const fields = query._fields && Object.keys(query._fields).length ? query._fields : null;
  if (fields) return query;
  const rows = await query.lean().exec();
  return rows.map((row) => {
    const doc = query.model.hydrate(row);
    doc.save = notForSaving;
    doc.$save = notForSaving;
    return doc;
  });
};

// Which records are in use now: field lists, ids and when each was last asked for. Never a record itself.
// The lists used last come first; at most PLAN_ROWS records in all.
const PLAN_ROWS = 60000;
const plan = (now = Date.now()) => {
  const oldest = now - maxAgeMs();
  const out = [];
  let left = PLAN_ROWS;
  for (const shelf of [...shelves.values()].sort((a, b) => b.usedAt - a.usedAt)) {
    if (left <= 0) break;
    const rows = [];
    for (const [id, row] of shelf.rows) if (row.usedAt >= oldest) rows.push([id, row.usedAt]);
    if (!rows.length) continue;
    rows.sort((a, b) => b[1] - a[1]);
    if (rows.length > left) rows.length = left;
    left -= rows.length;
    out.push({ name: shelf.name, fields: shelf.fields, usedAt: shelf.usedAt, rows });
  }
  return { v: 1, savedAt: now, shelves: out };
};

// Reads the records of a saved plan into memory again (after a restart), a few requests at a time, the lists used
// last first. Each record is asked of the database as any read asks it (_id + updatedAt, then the record), so what is
// kept is what the database has now; a record deleted since is simply not there. It keeps the "last asked for" time it
// had before the restart, so a record nobody opens still leaves memory in time. Stops at 70% of the memory limit.
const warm = async (connection, saved, { parallel = 3, chunk = 200, stopped = () => false } = {}) => {
  const began = Date.now();
  const result = { lists: 0, records: 0, bytes: 0, ms: 0, halted: '' };
  if (!enabled() || !saved || saved.v !== 1 || !Array.isArray(saved.shelves)) return result;
  const oldest = began - maxAgeMs();
  const before = totalBytes;
  const jobs = [];
  for (const entry of saved.shelves) {
    let Model = null;
    try { Model = connection.model(entry?.name); } catch { /* a model that is gone */ }
    if (!Model?.schema?.options?.recordCache) continue;
    const fields = entry.fields && typeof entry.fields === 'object' && !Array.isArray(entry.fields) && Object.keys(entry.fields).length ? entry.fields : null;
    // Only a field list this file would answer from memory anyway.
    if (whyNot({ op: 'find', _mongooseOptions: { lean: true }, options: {}, _fields: fields || undefined })) continue;
    const rows = (Array.isArray(entry.rows) ? entry.rows : []).filter((row) => Array.isArray(row) && typeof row[0] === 'string' && /^[0-9a-f]{24}$/.test(row[0]) && Number(row[1]) >= oldest);
    if (!rows.length) continue;
    result.lists += 1;
    for (let i = 0; i < rows.length; i += chunk) jobs.push({ Model, name: entry.name, fields, usedAt: Number(entry.usedAt) || 0, rows: rows.slice(i, i + chunk) });
  }
  let next = 0;
  const work = async () => {
    while (!result.halted && next < jobs.length) {
      const job = jobs[next];
      next += 1;
      if (stopped()) { result.halted = 'stopped'; break; }
      if (totalBytes > limitBytes() * 0.7) { result.halted = 'memory limit reached'; break; }
      const token = {};
      const startSeq = seq;
      active.set(token, startSeq);
      try {
        const shelf = shelfOf(job.name, job.fields, job.usedAt);
        const usedAt = new Map(job.rows.map(([id, at]) => [id, Number(at)]));
        const heads = job.Model.find({ _id: { $in: job.rows.map(([id]) => new mongoose.Types.ObjectId(id)) } }).select({ _id: 1, updatedAt: 1 }).lean();
        heads[BYPASS] = true;
        const wanted = [];
        for (const head of await heads.exec()) {
          const id = String(head._id);
          const ver = head.updatedAt instanceof Date ? head.updatedAt.getTime() : null;
          if (ver === null) continue;
          const row = shelf.rows.get(id);
          // Already here (a page asked first), or on its way.
          if ((row && row.ver === ver) || shelf.loading.has(`${id}:${ver}`)) continue;
          wanted.push({ id, _id: head._id, ver, usedAt: usedAt.get(id) });
        }
        if (wanted.length) {
          const got = await loadAndKeep(shelf, job.Model, job.fields, wanted, startSeq);
          result.records += got.size;
        }
      } catch (error) {
        result.halted = error.message;
      } finally {
        active.delete(token);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(8, parallel)) }, work));
  result.bytes = Math.max(0, totalBytes - before);
  result.ms = Date.now() - began;
  return result;
};

// server.js, once the database is connected: warms memory from the plan saved before the restart, then every
// `everyMs` lets old records go (sweep) and saves the plan again. Never throws and never holds the server back: the
// warm-up runs behind the scenes, and a page that asks meanwhile is answered as always.
// Returns { stop, done } (done: resolves with the warm-up's result, or null when there was nothing to warm).
const PLAN_FILE = path.join(__dirname, '..', '..', '.cache', 'record-cache-plan.json');
const keepWarm = (connection = mongoose.connection, { file = process.env.RECORD_CACHE_FILE || PLAN_FILE, everyMs = 10 * 60 * 1000, log = console.log, parallel = 3 } = {}) => {
  let stopped = false;
  let timer = null;
  let complained = false;
  const stop = () => { stopped = true; clearInterval(timer); };
  if (!enabled()) return { stop, done: Promise.resolve(null) };
  const save = async () => {
    const now = plan();
    if (!now.shelves.length) return;
    await fs.promises.mkdir(path.dirname(file), { recursive: true });
    await fs.promises.writeFile(`${file}.tmp`, JSON.stringify(now));
    await fs.promises.rename(`${file}.tmp`, file);
  };
  const tick = async () => {
    try { sweep(); await save(); complained = false; }
    catch (error) { if (!complained) { complained = true; log(`Record cache: the warm-up list could not be saved (${error.message})`); } }
  };
  const done = (async () => {
    let result = null;
    try {
      let saved = null;
      try { saved = JSON.parse(await fs.promises.readFile(file, 'utf8')); } catch { /* the first start: no list yet */ }
      if (saved && String(process.env.RECORD_CACHE_WARM || '').toLowerCase() !== 'off') {
        result = await warm(connection, saved, { parallel, stopped: () => stopped });
        const size = `${result.records} records, ${(result.bytes / 1048576).toFixed(1)} MB in ${Math.round(result.ms / 1000)} s`;
        if (result.lists) log(`Record cache: warm-up ${result.halted ? `stopped (${result.halted})` : 'done'}: ${size}`);
      }
    } catch (error) {
      log(`Record cache: no warm-up (${error.message})`);
    }
    if (!stopped) { timer = setInterval(tick, everyMs); if (timer.unref) timer.unref(); }
    return result;
  })();
  return { stop, done, save: tick };
};

const recordCacheStats = () => ({ ...stats, left: { ...stats.left }, shelves: shelves.size, records: [...shelves.values()].reduce((n, s) => n + s.rows.size, 0), bytes: totalBytes, changeNotes: [...dropped.values()].reduce((n, d) => n + d.ids.size, 0) });
// Tests only.
const resetRecordCache = () => { shelves.clear(); dropped.clear(); active.clear(); seq = 0; totalBytes = 0; stats = fresh(); warned = 0; };

module.exports = { plugin, watchChanges, keepWarm, warm, plan, sweep, forget, forgetAll, shown, recordCacheStats, resetRecordCache, whyNot, serve, BYPASS };
