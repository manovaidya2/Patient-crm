const { MetaLeadForm, MetaLead, IntegrationSyncRun } = require('./models/meta');
const { metaAccess, markProblem } = require('./service');
const { MetaError, plain, onlyThis } = require('./meta/graph');
const { readLeads, readPageForms, pageReader } = require('./meta/leads');

// Fetching from Meta for the lead forms that were added to the CRM. Three kinds of run:
//   'forms' refreshes the added forms (name, status, Meta's own count of leads);
//   'leads' brings the new leads of every added form whose leads are on;
//   'range' brings the leads of chosen forms made between two moments ("Sync leads", asked by a person).
// Nothing is fetched for a form that was not added, that was removed, or whose leads are off. Runs never overlap.
// Leads are asked for every minute, so a new lead is in the CRM about a minute after it is made (asked 2026-12-23:
// "live leads"). A quiet minute writes nothing to the database.
const LEADS_EVERY_MS = 60 * 1000;
const FORMS_EVERY_MS = 60 * 60 * 1000;
const REST_AFTER_LIMIT_MS = 15 * 60 * 1000; // after "too many calls" or a refused token, the timed fetch waits this long
const QUIET_RECORD_EVERY_MS = 15 * 60 * 1000; // a timed run that brought nothing is recorded at most this often
const READ_STAMP_EVERY_MS = 10 * 60 * 1000; // "last asked" on a form is written at most this often when nothing came
// How often a form is asked. A form in use (added, or a lead came, in the last week) is asked every minute; a form
// with no lead for a week every 15 minutes (its first lead then puts it back on every minute); an archived form once
// a day; a form whose last read failed is tried again after 15 minutes.
const BUSY_MS = 7 * 24 * 60 * 60 * 1000;
const QUIET_FORM_EVERY_MS = 15 * 60 * 1000;
const ARCHIVED_FORM_EVERY_MS = 24 * 60 * 60 * 1000;
const FAILED_FORM_EVERY_MS = 15 * 60 * 1000;
const TICK_MS = 60 * 1000;
const KEEP_RUNS = 40;

// running: the kind of run going now; chain: a "fetch now" (forms, then leads) is going, also between its two runs.
// leadsAt / formsAt: when leads and forms were last asked for (in this process); restUntil: leads wait until then.
const state = { running: '', startedAt: null, chain: false, leadsAt: null, formsAt: null, restUntil: null, recordedAt: null };
// Leads this process has already put in the database (by Meta's id). Each read asks again for the last second it
// has, so a lead made in the same second as the newest one is never missed; this keeps that repeat from writing.
const seen = new Set();
const SEEN_MAX = 20000;
const OVERLAP_MS = 1000;
const listeners = new Set();
// Told after every run, e.g. to refresh open pages.
const onRun = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

const latest = (...dates) => dates.filter(Boolean).map((d) => new Date(d)).sort((a, b) => b - a)[0] || null;
const added = { added: true, removed: { $ne: true } };

const syncForms = async (access, now) => {
  const notes = []; const counts = { forms: 0, gone: 0 };
  const forms = await MetaLeadForm.find(added).select('metaId name pageId').lean();
  const pageNames = new Map(access.pages.map((page) => [page.id, page.name]));
  const ask = pageReader(access.token);
  // One call per Page brings all its forms. A Page that is not ticked on the Integrations page is not asked.
  for (const pageId of [...new Set(forms.map((form) => form.pageId))].filter((id) => pageNames.has(id))) {
    let read;
    try { read = await ask(pageId, (token) => readPageForms(pageId, token)); } catch (error) {
      if (!onlyThis(error)) throw error;
      notes.push(`The lead forms of "${pageNames.get(pageId) || pageId}" could not be read. ${plain(error)}`);
      continue;
    }
    const byId = new Map(read.forms.map((form) => [form.metaId, form]));
    const changes = [];
    for (const form of forms.filter((row) => row.pageId === pageId)) {
      const fresh = byId.get(form.metaId);
      if (fresh) {
        changes.push({ updateOne: { filter: { metaId: form.metaId }, update: { $set: { name: fresh.name || form.name, status: fresh.status, leadsCount: fresh.leadsCount, pageName: pageNames.get(pageId) || '', gone: false, syncedAt: now } } } });
        counts.forms += 1;
      } else if (!read.cut) {
        changes.push({ updateOne: { filter: { metaId: form.metaId }, update: { $set: { gone: true, syncedAt: now } } } });
        counts.gone += 1;
      }
    }
    if (changes.length) await MetaLeadForm.bulkWrite(changes, { ordered: false });
  }
  return { counts, notes };
};

// Whether a form is asked for leads in this run.
const leadsDue = (form, now) => {
  if (!form.leadsReadAt) return true;
  const since = (at) => now.getTime() - new Date(at).getTime();
  if (form.leadsNote) return since(form.leadsReadAt) >= FAILED_FORM_EVERY_MS;
  if (form.status === 'ARCHIVED') return since(form.leadsReadAt) >= ARCHIVED_FORM_EVERY_MS;
  const inUse = latest(form.leadsThrough, form.addedAt);
  if (inUse && since(inUse) <= BUSY_MS) return true;
  return since(form.leadsReadAt) >= QUIET_FORM_EVERY_MS;
};

const syncLeads = async (access, now, { all = false } = {}) => {
  const notes = []; const counts = { forms: 0, leads: 0, refused: 0 };
  const ticked = new Set(access.pages.map((page) => page.id));
  const forms = (await MetaLeadForm.find({ ...added, gone: { $ne: true }, leadsOn: true }).select('metaId name pageId status addedAt leadsFrom leadsThrough leadsReadAt leadsNote skipLeads').lean())
    .filter((form) => ticked.has(form.pageId));
  const ask = pageReader(access.token);
  for (const form of forms.filter((row) => all || leadsDue(row, now))) {
    // Only leads made after the form was added "new leads only" (or switched on again), and from the newest one here.
    const after = latest(form.leadsFrom, form.leadsThrough ? new Date(new Date(form.leadsThrough).getTime() - OVERLAP_MS) : null);
    let read;
    try { read = await ask(form.pageId, (token) => readLeads(form.metaId, token, { after })); } catch (error) {
      if (!onlyThis(error)) throw error;
      counts.refused += 1;
      const why = plain(error);
      if (counts.refused === 1) notes.push(`Leads of "${form.name}" could not be read. ${why}`);
      await MetaLeadForm.updateOne({ metaId: form.metaId }, { $set: { leadsReadAt: now, leadsNote: why.slice(0, 500) } });
      continue;
    }
    counts.forms += 1;
    const skip = new Set(form.skipLeads || []); // deleted by a person: not brought back
    const leads = read.leads.filter((lead) => !seen.has(lead.metaId) && !skip.has(lead.metaId) && (!form.leadsFrom || !lead.createdTime || lead.createdTime > new Date(form.leadsFrom)));
    if (leads.length) {
      // The switch may have been turned off, or the form removed, while this run was going: then nothing is kept.
      const still = await MetaLeadForm.findOne({ metaId: form.metaId, ...added, leadsOn: true }).select('_id').lean();
      if (!still) continue;
      const written = await MetaLead.bulkWrite(leads.map((lead) => ({ updateOne: { filter: { metaId: lead.metaId }, upsert: true, update: { $setOnInsert: { ...lead, pageId: form.pageId, fetchedAt: now } } } })), { ordered: false });
      counts.leads += written.upsertedCount || 0;
      if (seen.size > SEEN_MAX) seen.clear();
      leads.forEach((lead) => seen.add(lead.metaId));
    }
    // A minute in which nothing came writes nothing: the form's "last asked" is refreshed only now and then.
    const stale = !form.leadsReadAt || now.getTime() - new Date(form.leadsReadAt).getTime() >= READ_STAMP_EVERY_MS;
    if (leads.length || form.leadsNote || stale) {
      const newest = latest(form.leadsThrough, ...leads.map((lead) => lead.createdTime));
      // A newer lead moves the second that is asked for again, so the deleted ones of the old second can be forgotten.
      const moved = Boolean(newest) && (!form.leadsThrough || newest > new Date(form.leadsThrough));
      await MetaLeadForm.updateOne({ metaId: form.metaId }, { $set: { leadsReadAt: now, leadsNote: '', ...(newest ? { leadsThrough: newest } : {}), ...(moved && skip.size ? { skipLeads: [] } : {}) } });
    }
    if (read.cut) notes.push(after ? `"${form.name}" has more leads than one fetch brings; the rest come with the next fetch.` : `"${form.name}" has more past leads than one fetch brings. Use "Sync leads" with dates to bring the rest.`);
  }
  if (counts.refused > 1) notes.push(`${counts.refused} forms in all could not be read for leads.`);
  return { counts, notes };
};

// "Sync leads": the leads of the chosen forms made from `from` up to `to`. What is already here is not written again;
// nothing else about the forms changes (the timed fetch goes on from where it was).
const syncRange = async (access, now, { forms: ids, from, to }) => {
  const notes = []; const counts = { forms: 0, found: 0, leads: 0, refused: 0, from, to };
  const ticked = new Set(access.pages.map((page) => page.id));
  const forms = (await MetaLeadForm.find({ metaId: { $in: ids }, ...added, gone: { $ne: true }, leadsOn: true }).select('metaId name pageId').lean()).filter((form) => ticked.has(form.pageId));
  const ask = pageReader(access.token);
  for (const form of forms) {
    let read;
    try { read = await ask(form.pageId, (token) => readLeads(form.metaId, token, { after: new Date(from.getTime() - OVERLAP_MS), before: to })); } catch (error) {
      if (!onlyThis(error)) throw error;
      counts.refused += 1;
      notes.push(`Leads of "${form.name}" could not be read. ${plain(error)}`);
      continue;
    }
    counts.forms += 1;
    const leads = read.leads.filter((lead) => lead.createdTime && lead.createdTime >= from && lead.createdTime < to);
    counts.found += leads.length;
    if (leads.length) {
      const written = await MetaLead.bulkWrite(leads.map((lead) => ({ updateOne: { filter: { metaId: lead.metaId }, upsert: true, update: { $setOnInsert: { ...lead, pageId: form.pageId, fetchedAt: now } } } })), { ordered: false });
      counts.leads += written.upsertedCount || 0;
    }
    if (read.cut) notes.push(`"${form.name}" has more leads in these days than one sync brings. Sync fewer days at a time.`);
  }
  if (!forms.length) notes.push('None of the chosen forms could be synced: the form was removed, its leads are paused, or its Page is not ticked on the Integrations page.');
  return { counts, notes };
};

// One run. Returns the saved run, or null when another run is going or Meta is not connected.
const run = async (what, { byName = 'System', all = false, range = null, now = new Date() } = {}) => {
  if (state.running) return null;
  // Marked as running before anything is awaited, so two runs can never start together.
  state.running = what; state.startedAt = now;
  let record = null;
  try {
    const access = await metaAccess();
    if (!access) return null;
    record = new IntegrationSyncRun({ what, byName, startedAt: now });
    const { counts, notes } = what === 'forms' ? await syncForms(access, now) : what === 'range' ? await syncRange(access, now, range) : await syncLeads(access, now, { all });
    record.ok = true; record.counts = counts; record.notes = notes.slice(0, 10);
  } catch (error) {
    if (!record) throw error;
    // Meta said "too many calls", or refused the token: the timed fetch waits before it asks again.
    if (error instanceof MetaError && (error.kind === 'limit' || error.kind === 'token')) state.restUntil = new Date(now.getTime() + REST_AFTER_LIMIT_MS);
    record.error = (error instanceof MetaError ? plain(error) : 'The fetch stopped on an error in the CRM.').slice(0, 500);
    if (!(error instanceof MetaError)) console.error('Meta fetch failed:', error.message);
    if (error instanceof MetaError && error.kind === 'token') await markProblem(record.error);
  } finally {
    // A timed leads run that brought nothing and had nothing to say is recorded only now and then.
    const quiet = Boolean(record) && what === 'leads' && byName === 'System' && record.ok && !(record.counts?.leads > 0) && record.notes.length === 0
      && state.recordedAt && now.getTime() - state.recordedAt.getTime() < QUIET_RECORD_EVERY_MS;
    if (record) {
      record.finishedAt = new Date();
      if (what === 'leads') state.leadsAt = now; else if (what === 'forms') state.formsAt = now;
      if (!quiet) {
        await record.save().catch((error) => console.error('Meta fetch record could not be saved:', error.message));
        if (what === 'leads') state.recordedAt = now;
        const old = await IntegrationSyncRun.find({}).sort({ startedAt: -1 }).skip(KEEP_RUNS).select('_id').lean().catch(() => []);
        if (old.length) await IntegrationSyncRun.deleteMany({ _id: { $in: old.map((row) => row._id) } }).catch(() => {});
      }
    }
    state.running = ''; state.startedAt = null;
    // Told only when something is new to show: leads came, a run asked by a person ended, or it failed.
    if (record && (!quiet || !record.ok)) listeners.forEach((fn) => { try { fn({ what, ok: record.ok, leads: Number(record.counts?.leads) || 0 }); } catch { /* a listener never breaks a run */ } });
  }
  return record;
};

// Forms first, then leads (asked from the page, or after forms were added).
// Asked again while one is going, it does nothing: the one going brings the same.
const runAll = async (options = {}) => {
  if (state.chain || state.running) return null;
  state.chain = true;
  try {
    const forms = await run('forms', options);
    if (!forms) return null;
    return await run('leads', { ...options, now: new Date() });
  } finally { state.chain = false; }
};
// The same, started and left to finish by itself.
const kick = (options = {}) => { runAll(options).catch((error) => console.error('Meta fetch failed:', error.message)); };
const busy = () => state.running || (state.chain ? 'forms' : '');

const runView = (row) => (row ? { what: row.what, byName: row.byName, startedAt: row.startedAt, finishedAt: row.finishedAt, ok: row.ok, counts: row.counts || {}, notes: row.notes || [], error: row.error || '' } : null);
const status = async () => {
  const [forms, leads, range] = await Promise.all(['forms', 'leads', 'range'].map((what) => IntegrationSyncRun.findOne({ what, finishedAt: { $ne: null } }).sort({ startedAt: -1 }).lean()));
  return { running: busy(), startedAt: state.startedAt, forms: runView(forms), leads: runView(leads), range: runView(range), leadsCheckedAt: state.leadsAt, restingUntil: state.restUntil && state.restUntil > new Date() ? state.restUntil : null, leadsEveryMinutes: LEADS_EVERY_MS / 60000 };
};

// Every minute: is a fetch due? Safe to run twice, and a server that was down catches up when it is back (each form
// remembers the newest lead it has, so the leads made meanwhile all come).
const tick = async (now = new Date()) => {
  if (busy()) return;
  const due = (at, every) => !at || now.getTime() - new Date(at).getTime() >= every;
  // After a restart: when the forms were last refreshed is read once from the saved runs.
  if (state.formsAt === null) state.formsAt = (await IntegrationSyncRun.findOne({ what: 'forms' }).sort({ startedAt: -1 }).select('startedAt').lean())?.startedAt || new Date(0);
  // While resting (Meta said "too many calls", or it refused the token) nothing is asked by itself.
  const resting = Boolean(state.restUntil) && now < state.restUntil;
  const formsNow = !resting && due(state.formsAt, FORMS_EVERY_MS);
  const leadsNow = !resting && due(state.leadsAt, LEADS_EVERY_MS);
  if (!formsNow && !leadsNow) return;
  if (!(await MetaLeadForm.exists(added))) return; // nothing was added
  if (formsNow) await run('forms', { now });
  if (leadsNow && !(state.restUntil && now < state.restUntil)) await run('leads', { now });
};
// The connection was checked or the token replaced: the timed fetch starts again at once.
const wake = () => { state.restUntil = null; };
// For checks: forget what this process remembers.
const forget = () => { Object.assign(state, { leadsAt: null, formsAt: null, restUntil: null, recordedAt: null }); seen.clear(); };

let timer = null;
const start = () => {
  if (timer || process.env.NODE_ENV === 'test') return;
  const safe = () => tick().catch((error) => console.error('Meta fetch check failed:', error.message));
  timer = setInterval(safe, TICK_MS);
  timer.unref?.();
  setTimeout(safe, 20 * 1000).unref?.();
};
const stop = () => { if (timer) clearInterval(timer); timer = null; };

module.exports = { run, runAll, kick, status, tick, start, stop, onRun, busy, forget, wake, leadsDue, syncForms, syncLeads, syncRange };
