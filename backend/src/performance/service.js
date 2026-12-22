// Performance (KRA & KPI): the role cards, the monthly scorecards, each day's score and the monthly report.
//   - The card of a role is the first card (measures.defaultCard) until somebody saves a change; then the saved one.
//   - A scorecard is counted from the CRM's records (facts.js), kept in PerfScore, and scored with the card (rules.js).
//     Counting is slow on a slow database link, so a kept scorecard is shown at once and counted again behind it.
//   - The same count is kept for every day of the month, so any day can be opened and the graphs can be drawn
//     without reading the CRM again.
//   - A month that is over keeps its scorecard and the card it was scored with; changing a card afterwards changes the
//     running month only. Once everyone's scorecard of that month is kept, the month's report goes to HR (PerfReport).
//   - Counting starts on START_DAY (start.js): no scorecard is made for an earlier month.
//   - Any period of days (from – to) is the kept days of its months added up: nothing is read from the CRM again.
const User = require('../models/User');
const { ROLE_LABELS } = require('../constants/roles');
const { dayOf } = require('../daily/time');
const { PerfCard, PerfScore, PerfManual, PerfReport } = require('./models');
const { BY_KEY, CARD_ROLES, measuresOf, defaultCard } = require('./measures');
const { readFacts, isOpenDay } = require('./facts');
const { buildScore, addMonths } = require('./rules');
const { START_DAY, START_MONTH, hasStarted } = require('./start');

const FRESH_MS = 30 * 60000; // a running month's count is taken again when it is older than this
const SHAPE = 4; // how a scorecard is kept (models.js); an older one is counted again
const monthOf = (now = new Date()) => dayOf(now).slice(0, 7);
const hasCard = (role) => CARD_ROLES.includes(role);

let io = null;
const tell = (payload) => { try { io?.emit('performance:changed', payload); } catch (error) { console.error(`Performance notice: ${error.message}`); } };

// ---- Role cards ----
const plain = (kras) => JSON.parse(JSON.stringify(kras || []));
const cardOf = async (role) => {
  const doc = await PerfCard.findOne({ role }).lean();
  return doc ? { role, kras: plain(doc.kras), saved: true, updatedAt: doc.updatedAt, updatedByName: doc.updatedByName, log: (doc.log || []).slice(-30).reverse() } : { role, kras: defaultCard(role), saved: false, updatedAt: null, updatedByName: '', log: [] };
};

// ---- Scorecards ----
const people = (filter = {}) => User.find({ isActive: { $ne: false }, role: { $in: CARD_ROLES }, ...filter }).select('name role createdAt').sort({ name: 1 }).lean();
const joinedBy = (person, month) => !person.createdAt || dayOf(person.createdAt).slice(0, 7) <= month;

const readOf = (measure, facts) => { try { return measure.read(facts); } catch (error) { console.error(`Performance measure ${measure.key}: ${error.message}`); return null; } };
// The measures of a role read from the facts: [{ key, ok, num, den, value }].
const readsOf = (role, facts) => measuresOf(role).map((m) => {
  const read = readOf(m, facts);
  if (!read) return { key: m.key, ok: false };
  return m.unit === 'percent' ? { key: m.key, ok: true, num: read.num, den: read.den, ...(read.within ? { within: read.within } : {}) } : { key: m.key, ok: true, value: read.value };
});
// The same for one day, kept small: only a share with something due and a count above 0.
const dayReadsOf = (role, facts) => {
  const out = [];
  for (const m of measuresOf(role)) {
    const read = readOf(m, facts);
    if (!read) continue;
    if (m.unit === 'percent') { if (read.den > 0) out.push({ k: m.key, n: read.num, d: read.den, ...(read.within ? { w: read.within } : {}) }); } else if (read.value > 0) out.push({ k: m.key, v: read.value });
  }
  return out;
};
const manualOf = async (userId, month) => new Map((await PerfManual.find({ user: userId, month }).lean()).map((m) => [m.kpi, { value: m.value, note: m.note, byName: m.byName, at: m.at }]));
// The open days a monthly target is set for: those of the whole month, also when the counting started inside it.
const fullDays = (doc) => doc.period?.fullOpenDays || doc.period?.openDays || 0;
// The part of a monthly target that belongs to the days counted so far.
const shareOf = (doc) => (fullDays(doc) > 0 ? Math.min(1, (doc.period.openDaysPassed || 0) / fullDays(doc)) : 1);
const scored = (doc, kras, manual) => buildScore({ kras, reads: new Map((doc.reads || []).map((r) => [r.key, r])), manual, share: shareOf(doc), running: !doc.final });

// ---- One day ----
// The reads of a day as the scoring wants them. What the month could read and the day has no record of is "0" for a
// count and "nothing due" for a share; what the month could not read is not available on any day.
const readsOfDay = (doc, entry) => {
  const map = new Map((doc.reads || []).map((r) => [r.key, !r.ok ? { key: r.key, ok: false } : r.value !== undefined ? { key: r.key, ok: true, value: 0 } : { key: r.key, ok: true, num: 0, den: 0 }]));
  for (const r of entry.reads || []) map.set(r.k, r.v !== undefined ? { key: r.k, ok: true, value: r.v } : { key: r.k, ok: true, num: r.n, den: r.d, ...(r.w ? { within: r.w } : {}) });
  return map;
};
const scoreDay = (doc, kras, entry) => buildScore({ kras, reads: readsOfDay(doc, entry), day: { openDays: fullDays(doc), open: entry.open !== false } });
// Every day of a scorecard with its score (kept, so the team's list of one day needs no scoring).
const daysWithScores = (doc, kras) => (doc.days || []).map((entry) => {
  const result = scoreDay(doc, kras, entry);
  return { day: entry.day, open: entry.open !== false, reads: entry.reads || [], score: result.score, scoredKpis: result.scoredKpis, totalKpis: result.totalKpis };
});
// One day of a kept scorecard, as a scorecard of its own. Null when the day is not in it.
const dayView = (doc, day) => {
  const entry = (doc.days || []).find((d) => d.day === day);
  if (!entry) return null;
  const result = scoreDay(doc, doc.card || [], entry);
  return { day, open: entry.open !== false, score: result.score, scoredKpis: result.scoredKpis, totalKpis: result.totalKpis, kras: result.kras };
};
// The month day by day, for the graphs: the score of each day, of each KRA, and each KPI's number and percent.
//   { days, open, score, kras: [{ id, score: [] }], kpis: [{ id, target, values: [], percent: [] }] }
// `target` is what one open day is held against (a count: its monthly target ÷ the open days). Null when there are no days.
const dailyOf = (doc) => {
  const days = doc.days || [];
  if (!days.length) return null;
  const built = days.map((entry) => scoreDay(doc, doc.card || [], entry));
  const openOne = built[days.findIndex((d) => d.open !== false)] || built[0];
  return {
    days: days.map((d) => d.day), open: days.map((d) => d.open !== false), score: built.map((b) => b.score),
    kras: built[0].kras.map((kra, i) => ({ id: kra.id, score: built.map((b) => b.kras[i].score) })),
    kpis: built[0].kras.flatMap((kra, i) => kra.kpis.map((kpi, j) => ({ id: kpi.id, target: openOne.kras[i].kpis[j].target, values: built.map((b) => b.kras[i].kpis[j].value), percent: built.map((b) => b.kras[i].kpis[j].percent) }))),
  };
};

// ---- A period of days (from – to) ----
const monthsBetween = (from, to) => { const out = []; for (let m = from.slice(0, 7); m <= to.slice(0, 7); m = addMonths(m, 1)) out.push(m); return out; };
// What a period needs of a kept scorecard: its days, and the targets it was scored with.
const RANGE_FIELDS = { user: 1, role: 1, month: 1, final: 1, shape: 1, countedAt: 1, 'period.openDays': 1, 'period.fullOpenDays': 1, reads: 1, unavailable: 1, days: 1, 'card.kpis.id': 1, 'card.kpis.unit': 1, 'card.kpis.target': 1 };
// The time a "done in time" KPI allows comes from the card of today (as its percent target does), also for past months.
// The kept scorecards of the months of a period, added up over the days from `from` to `to` and scored with `kras`
// (the role's card of today: its KRAs, KPIs, weights and percent targets). A count is held against each month's own
// target × the open days of the period in that month ÷ the open days of that month.
const rangeOf = (docs, kras, from, to) => {
  const kinds = new Map(); const sums = new Map(); const targets = new Map(); const unavailable = new Set();
  let openDays = 0; let days = 0;
  for (const doc of docs) {
    for (const r of doc.reads || []) { if (r.ok) kinds.set(r.key, r.value !== undefined ? 'number' : 'percent'); else if (!kinds.has(r.key)) kinds.set(r.key, ''); }
    for (const name of doc.unavailable || []) unavailable.add(name);
    const inside = (doc.days || []).filter((d) => d.day >= from && d.day <= to);
    const openIn = inside.filter((d) => d.open !== false).length;
    openDays += openIn; days += inside.length;
    for (const d of inside) for (const r of d.reads || []) {
      const sum = sums.get(r.k) || { n: 0, d: 0, v: 0 };
      if (r.v !== undefined) sum.v += r.v; else { sum.n += r.n; sum.d += r.d; if (r.w) sum.w = r.w.map((x, i) => x + (sum.w?.[i] || 0)); }
      sums.set(r.k, sum);
    }
    const share = fullDays(doc) > 0 ? openIn / fullDays(doc) : 0;
    if (share > 0) for (const kra of doc.card || []) for (const k of kra.kpis || []) if (k.unit === 'number' && k.target !== null && k.target !== undefined) targets.set(k.id, (targets.get(k.id) || 0) + k.target * share);
  }
  const reads = new Map([...kinds].map(([key, kind]) => {
    const sum = sums.get(key) || { n: 0, d: 0, v: 0 };
    return [key, !kind ? { key, ok: false } : kind === 'number' ? { key, ok: true, value: sum.v } : { key, ok: true, num: sum.n, den: sum.d, ...(sum.w ? { within: sum.w } : {}) }];
  }));
  const result = buildScore({ kras, reads, range: { targets } });
  return { from, to, days, openDays, score: result.score, scoredKpis: result.scoredKpis, totalKpis: result.totalKpis, kras: result.kras, unavailable: [...unavailable] };
};

const pick = (result) => ({ kras: result.kras, score: result.score, scoredKpis: result.scoredKpis, totalKpis: result.totalKpis, toEnter: result.kras.flatMap((k) => k.kpis).filter((k) => k.state === 'not_entered').length });

// Counts one person's month from the CRM and keeps it. The card: the kept one of a month that is over, else the role's card of today.
const count = async (user, month, now = new Date()) => {
  const [{ facts, dayFacts, period, unavailable }, card, manual, old] = await Promise.all([readFacts(user, month, now), cardOf(user.role), manualOf(user._id, month), PerfScore.findOne({ user: user._id, month }).select('final card').lean()]);
  const final = !period.running;
  const kras = old?.final && old.card?.length ? old.card : card.kras;
  const body = {
    userName: user.name, role: user.role, final, countedAt: now, reads: readsOf(user.role, facts), unavailable, shape: SHAPE,
    period: { from: period.firstDay, to: period.lastDay, openDays: period.openDays, openDaysPassed: period.openDaysPassed, fullOpenDays: period.fullOpenDays }, card: kras,
    days: period.days.filter((day) => day <= period.lastDay).map((day) => ({ day, open: isOpenDay(day, period.weeklyOff), reads: dayReadsOf(user.role, dayFacts(day)) })),
  };
  const result = scored(body, kras, manual);
  return PerfScore.findOneAndUpdate({ user: user._id, month }, { $set: { ...body, ...pick(result), days: daysWithScores(body, kras) } }, { upsert: true, new: true, setDefaultsOnInsert: true }).lean();
};

// Scores a kept scorecard again without reading the CRM (the card or a by-hand value changed).
const rescore = async (doc, kras) => {
  const result = scored(doc, kras, await manualOf(doc.user, doc.month));
  return PerfScore.findOneAndUpdate({ _id: doc._id }, { $set: { card: kras, ...pick(result), days: daysWithScores(doc, kras) } }, { new: true }).lean();
};

// One count at a time, and never the same one twice in the queue.
const waiting = new Map(); let chain = Promise.resolve();
const enqueue = (user, month) => {
  const key = `${user._id}|${month}`;
  if (waiting.has(key)) return waiting.get(key);
  const job = chain.then(() => count(user, month)).then((doc) => { tell({ user: String(user._id), month }); return doc; })
    .catch((error) => { console.error(`Performance count ${user.name} ${month}: ${error.message}`); return null; })
    .finally(() => waiting.delete(key));
  waiting.set(key, job); chain = job;
  return job;
};
// To be counted again: kept the old way (without its days), or a running month whose count is old.
const isStale = (doc, now = new Date()) => doc.shape !== SHAPE || (!doc.final && (!doc.countedAt || now - new Date(doc.countedAt) > FRESH_MS));

// One person's scorecard: the kept one at once (counted again behind it when it is old), or counted now when there is none.
const scoreFor = async (user, month, { fresh = false } = {}) => {
  const kept = fresh ? null : await PerfScore.findOne({ user: user._id, month }).lean();
  if (!kept) return { doc: await enqueue(user, month), counting: false };
  const stale = isStale(kept);
  if (stale) enqueue(user, month);
  return { doc: kept, counting: stale };
};

// The team's scorecards of a month, as they are kept; the missing and the old ones are counted behind the answer.
// With `day`: each kept scorecard carries that one day only (`doc.days` has it, or is empty).
const TEAM_FIELDS = { user: 1, role: 1, month: 1, final: 1, countedAt: 1, score: 1, scoredKpis: 1, totalKpis: 1, toEnter: 1, shape: 1 };
const teamFor = async (month, day = '') => {
  const [list, docs] = await Promise.all([people(), PerfScore.find({ month }, day ? { ...TEAM_FIELDS, days: { $elemMatch: { day } } } : TEAM_FIELDS).lean()]);
  const kept = new Map(docs.map((d) => [String(d.user), d]));
  let counting = 0;
  const rows = list.filter((p) => joinedBy(p, month)).map((p) => {
    const doc = kept.get(String(p._id));
    if (!doc || isStale(doc)) { counting += 1; enqueue(p, month); }
    return { person: p, doc: doc || null };
  });
  return { rows, counting };
};

// One person's period: every month of it is counted first when it is not kept yet (or was kept the old way).
const rangeFor = async (user, from, to) => {
  const months = monthsBetween(from, to).filter((m) => joinedBy(user, m));
  const kept = new Map((await PerfScore.find({ user: user._id, month: { $in: months } }).select('month shape').lean()).map((d) => [d.month, d]));
  for (const month of months) {
    // eslint-disable-next-line no-await-in-loop
    if (!kept.has(month) || kept.get(month).shape !== SHAPE) await enqueue(user, month);
  }
  const [docs, card] = await Promise.all([PerfScore.find({ user: user._id, month: { $in: months } }, RANGE_FIELDS).lean(), cardOf(user.role)]);
  return { ...rangeOf(docs, card.kras, from, to), months: months.length };
};
// The team's period, from what is kept; a month that is not kept yet is counted behind the answer.
const teamRange = async (from, to) => {
  const months = monthsBetween(from, to);
  const [list, docs] = await Promise.all([people(), PerfScore.find({ month: { $in: months } }, RANGE_FIELDS).lean()]);
  const byUser = new Map();
  for (const doc of docs) { const id = String(doc.user); if (!byUser.has(id)) byUser.set(id, []); byUser.get(id).push(doc); }
  const cards = new Map();
  for (const role of [...new Set(list.map((p) => p.role))]) {
    // eslint-disable-next-line no-await-in-loop
    cards.set(role, (await cardOf(role)).kras);
  }
  let counting = 0;
  const rows = list.filter((p) => joinedBy(p, months[months.length - 1])).map((p) => {
    const own = byUser.get(String(p._id)) || [];
    for (const month of months.filter((m) => joinedBy(p, m))) {
      const doc = own.find((d) => d.month === month);
      if (!doc || isStale(doc)) { counting += 1; enqueue(p, month); }
    }
    return { person: p, range: own.length ? rangeOf(own, cards.get(p.role), from, to) : null, countedAt: own.reduce((latest, d) => (!latest || (d.countedAt && d.countedAt > latest) ? d.countedAt : latest), null) };
  });
  return { rows, counting };
};

// A card was saved: every scorecard of the running month of that role is scored again with it (kept months stay).
const applyCard = async (role, kras) => {
  const docs = await PerfScore.find({ role, final: false }).lean();
  for (const doc of docs) {
    // eslint-disable-next-line no-await-in-loop
    await rescore(doc, kras);
  }
  tell({ role });
};

// ---- The monthly report ----
// The month's report goes to HR once everyone's scorecard of it is kept. Safe to run twice.
const sendReport = async (month, now = new Date()) => {
  const ids = (await people()).filter((p) => joinedBy(p, month)).map((p) => p._id);
  if (!ids.length) return false;
  const kept = await PerfScore.countDocuments({ month, final: true, shape: SHAPE, user: { $in: ids } });
  if (kept < ids.length) return false;
  const made = await PerfReport.updateOne({ month }, { $setOnInsert: { month, sentAt: now, openedBy: [] } }, { upsert: true });
  if (made.upsertedCount) tell({ report: month });
  return Boolean(made.upsertedCount);
};
// The reports, the newest first: the running month (so far) and every month that went to HR. The numbers are read
// from the kept scorecards, so a by-hand value entered later shows here too.
const reportsFor = async (user, now = new Date()) => {
  const running = monthOf(now);
  if (!hasStarted(now)) return [];
  const sent = await PerfReport.find({ month: { $lt: running, $gte: START_MONTH } }).sort({ month: -1 }).limit(24).lean();
  const months = [running, ...sent.map((r) => r.month)];
  const sums = new Map((await PerfScore.aggregate([
    { $match: { month: { $in: months } } },
    { $group: { _id: '$month', people: { $sum: 1 }, scored: { $sum: { $cond: [{ $gt: ['$score', null] }, 1, 0] } }, average: { $avg: '$score' } } },
  ])).map((s) => [s._id, s]));
  const row = (month, report) => {
    const sum = sums.get(month);
    return {
      month, running: !report, sentAt: report?.sentAt || null, people: sum?.people || 0, scored: sum?.scored || 0,
      average: sum && sum.average !== null && sum.average !== undefined ? Math.round(sum.average) : null,
      isNew: Boolean(report) && !(report.openedBy || []).some((o) => String(o.user) === String(user._id)),
    };
  };
  return [row(running, null), ...sent.map((r) => row(r.month, r))];
};
const openReport = (month, user) => PerfReport.updateOne({ month, 'openedBy.user': { $ne: user._id } }, { $push: { openedBy: { user: user._id, name: user.name, at: new Date() } } });

// Once a month is over, everyone's scorecard of it is counted one last time and kept, and its report goes to HR.
// Run at the start and every few hours; safe to run twice (a kept month is not counted again).
let closing = null;
const closeMonths = (now = new Date()) => {
  if (closing) return closing;
  closing = (async () => {
    const month = addMonths(monthOf(now), -1);
    if (month < START_MONTH) return { kept: 0, sent: false }; // nothing is counted before the start
    const done = new Set((await PerfScore.find({ month, final: true, shape: SHAPE }).select('user').lean()).map((d) => String(d.user)));
    const todo = (await people()).filter((p) => !done.has(String(p._id)) && joinedBy(p, month));
    for (const person of todo) {
      // eslint-disable-next-line no-await-in-loop
      await enqueue(person, month);
    }
    const sent = await sendReport(month, now);
    return { kept: todo.length, sent };
  })().catch((error) => { console.error(`Performance: the month could not be closed: ${error.message}`); return { kept: 0, sent: false, error: true }; })
    .finally(() => { closing = null; });
  return closing;
};
const start = (socket) => {
  io = socket || null;
  if (process.env.NODE_ENV === 'test') return;
  setTimeout(() => closeMonths(), 90000);
  setInterval(() => closeMonths(), 6 * 3600000).unref?.();
};
const setIo = (socket) => { io = socket || null; };

const roleLabel = (role) => ROLE_LABELS[role] || role;
const knownMeasure = (key) => BY_KEY.has(key);

module.exports = {
  monthOf, hasCard, cardOf, people, count, rescore, enqueue, scoreFor, teamFor, applyCard, closeMonths, start, setIo, isStale, roleLabel, knownMeasure, tell, manualOf,
  dayView, dailyOf, scoreDay, readsOfDay, dayReadsOf, daysWithScores, sendReport, reportsFor, openReport, SHAPE,
  rangeOf, rangeFor, teamRange, monthsBetween, START_DAY, START_MONTH, hasStarted,
};
