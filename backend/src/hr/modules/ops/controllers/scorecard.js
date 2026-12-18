const mongoose = require('mongoose');
const { asyncHandler } = require('../../../../middleware/errorHandler');
const { logActivity } = require('../../../services/activity');
const { loadSettings } = require('../../../services/people');
const input = require('../../../utils/input');
const { today: todayOf, addDays, daysBetween } = require('../../../utils/dates');
const { KPI_SOURCES, REVIEW_TYPES, REVIEW_DECISIONS } = require('../library');
const { HrKra, HrKpi, HrKpiEntry, HrReview } = require('../models/scorecard');
const S = require('../service');
const R = require('../rules');
const SC = require('../scoring');

const fail = (res, status, message) => res.status(status).json({ success: false, message });
const LEVEL_NAMES = { staff: 'HR', admin: 'HR Admin' };

// A range, started no earlier than "Scoring counts from".
const clip = (range, scoreFrom) => {
  if (!scoreFrom || scoreFrom <= range.from) return range;
  const from = scoreFrom > range.to ? range.to : scoreFrom;
  return { ...range, from, days: Math.max(1, daysBetween(from, range.to) + 1) };
};
const pickMember = async (req, res) => {
  const logins = await S.hrLogins();
  const member = req.query.user ? logins.find((l) => l.id === String(req.query.user)) : logins.find((l) => l.level === 'staff') || logins[0];
  if (req.query.user && !member) { fail(res, 404, 'This person is not in the HR team'); return null; }
  return { logins, member: member || null };
};
const reviewView = (r) => ({ id: String(r._id), type: r.type, typeName: REVIEW_TYPES[r.type]?.name || r.type, date: r.date, rating: r.rating, decision: r.decision, wentWell: r.wentWell, gaps: r.gaps, notes: r.notes, nextDate: r.nextDate, snapshot: r.snapshot || {}, byName: r.byName });

// @route GET /api/hr/ops/scorecard?user&period
const card = asyncHandler(async (req, res) => {
  const picked = await pickMember(req, res);
  if (!picked) return undefined;
  const { logins, member } = picked;
  const settings = await loadSettings();
  const ctx = await SC.makeContext({ settings });
  const config = S.viewConfig(ctx.config);
  if (!member) return res.json({ success: true, logins, member: null, periods: R.PERIODS, config });
  const range = clip(R.periodRange(req.query.period, ctx.now), config.scoreFrom);
  const prev = clip(R.previousRange(range, ctx.now), config.scoreFrom);
  const [current, before] = await Promise.all([SC.scorecard(ctx, member, range), SC.scorecard(ctx, member, prev)]);

  // Checklist completion of the daily tasks, each working day of the last 30.
  const tasks = (await S.tasksFor(member.level)).filter((t) => t.freq === 'd');
  const from30 = addDays(ctx.now, -29);
  const evidence = await S.evidenceFor({ userId: member.id, from: from30, to: ctx.now, settings, config: ctx.config, now: ctx.now, nowMin: ctx.nowMin });
  const chart = R.daysIn(from30, ctx.now).filter((d) => R.isWorkingDay(d, settings)).map((d) => ({ day: d, percent: tasks.length ? Math.round((tasks.filter((t) => evidence.isDone(t, d)).length / tasks.length) * 100) : null }));
  const notDoneToday = R.isWorkingDay(ctx.now, settings) ? tasks.filter((t) => !evidence.isDone(t, ctx.now)).map((t) => t.text) : [];

  const reviews = await HrReview.find({ user: member.id }).sort({ date: -1, createdAt: -1 }).limit(3).lean();
  const kpis = current.kras.flatMap((k) => k.kpis);
  res.json({
    success: true, logins, member, periods: R.PERIODS, config, range, previous: { label: prev.label, overall: before.overall },
    delta: current.overall !== null && before.overall !== null ? current.overall - before.overall : null,
    card: { ...current, user: undefined }, chart,
    remaining: { notDoneToday, low: kpis.filter((k) => k.score !== null && k.score < 65), noData: kpis.filter((k) => k.value === null).map((k) => ({ name: k.name, connected: k.connected })) },
    reviews: reviews.map(reviewView), reviewDue: R.reviewDue(reviews[0] || null, ctx.now),
  });
});

// @route GET /api/hr/ops/scorecard/team?period   Everyone in the HR team, best first.
const team = asyncHandler(async (req, res) => {
  const settings = await loadSettings();
  const ctx = await SC.makeContext({ settings });
  const config = S.viewConfig(ctx.config);
  const logins = await S.hrLogins();
  const range = clip(R.periodRange(req.query.period, ctx.now), config.scoreFrom);
  const prev = clip(R.previousRange(range, ctx.now), config.scoreFrom);
  const rows = [];
  for (const member of logins) {
    const [now, before, last] = await Promise.all([SC.scorecard(ctx, member, range), SC.scorecard(ctx, member, prev), SC.lastReview(member.id)]);
    rows.push({ id: member.id, name: member.name, level: member.level, levelName: LEVEL_NAMES[member.level], overall: now.overall, band: now.band, checklist: now.checklist, kpi: now.kpi, withData: now.withData, totalKpis: now.totalKpis, delta: now.overall !== null && before.overall !== null ? now.overall - before.overall : null, review: R.reviewDue(last, ctx.now) });
  }
  rows.sort((a, b) => (b.overall ?? -1) - (a.overall ?? -1));
  res.json({ success: true, range, periods: R.PERIODS, rows });
});

// ---- setup: KRAs and KPIs ----
const setupView = async () => {
  await S.ensureScorecardLibrary();
  const [kras, kpis] = await Promise.all([HrKra.find({}).sort({ level: -1, order: 1 }).lean(), HrKpi.find({ source: { $ne: 'h_ping' } }).sort({ order: 1 }).lean()]);
  return {
    kras: kras.map((k) => ({ id: String(k._id), level: k.level, name: k.name, weight: k.weight, active: k.active !== false })),
    kpis: kpis.map((k) => ({ id: String(k._id), kra: String(k.kra), name: k.name, source: k.source, kind: k.kind, dir: k.dir, target: k.target, per: k.per, unit: k.unit, weight: k.weight, active: k.active !== false })),
    sources: Object.entries(KPI_SOURCES).map(([key, s]) => ({ key, name: s.name, kind: s.kind, dir: s.dir, unit: s.unit })),
  };
};
// @route GET /api/hr/ops/scorecard/setup
const setup = asyncHandler(async (req, res) => res.json({ success: true, ...(await setupView()), config: S.viewConfig(await S.loadConfig()) }));

const readKra = (body = {}, partial) => {
  const value = {};
  if (!partial) { if (!['staff', 'admin'].includes(body.level)) return { error: 'Choose whose KRA this is: HR or HR Admin' }; value.level = body.level; }
  if (!partial || body.name !== undefined) { const name = input.text(body.name, 100); if (name.length < 2) return { error: 'Name the KRA' }; value.name = name; }
  if (!partial || body.weight !== undefined) { const w = input.wholeNumber(body.weight, 0, 100); if (w === undefined || w === null) return { error: 'KRA weight: a percent from 0 to 100' }; value.weight = w; }
  if (body.active !== undefined) value.active = body.active === true || body.active === 'true';
  return Object.keys(value).length ? { value } : { error: 'Nothing to save' };
};
const readKpi = (body = {}, partial) => {
  const value = {};
  if (!partial || body.name !== undefined) { const name = input.text(body.name, 120); if (name.length < 2) return { error: 'Name the KPI' }; value.name = name; }
  if (!partial || body.kra !== undefined) { if (!mongoose.isValidObjectId(body.kra)) return { error: 'Choose the KRA' }; value.kra = body.kra; }
  if (!partial || body.source !== undefined) { if (body.source !== 'manual' && !KPI_SOURCES[body.source]) return { error: 'Choose where the value comes from' }; value.source = body.source; }
  if (!partial || body.kind !== undefined) { if (!['sum', 'avg'].includes(body.kind)) return { error: 'Choose Total or Average' }; value.kind = body.kind; }
  if (!partial || body.dir !== undefined) { if (!['up', 'down'].includes(body.dir)) return { error: 'Choose whether higher or lower is better' }; value.dir = body.dir; }
  if (!partial || body.per !== undefined) { if (!['d', 'w', 'm'].includes(body.per)) return { error: 'Choose per day, week or month' }; value.per = body.per; }
  if (!partial || body.target !== undefined) { const t = Number(body.target); if (!Number.isFinite(t) || t < 0 || t > 1000000) return { error: 'Target: a number, 0 or more' }; value.target = t; }
  if (!partial || body.weight !== undefined) { const w = Number(body.weight); if (!Number.isFinite(w) || w < 0 || w > 10) return { error: 'KPI weight: a number from 0 to 10' }; value.weight = w; }
  if (body.unit !== undefined) value.unit = input.text(body.unit, 20);
  if (body.active !== undefined) value.active = body.active === true || body.active === 'true';
  return Object.keys(value).length ? { value } : { error: 'Nothing to save' };
};
const saveOne = (Model, reader, label) => asyncHandler(async (req, res) => {
  const editing = Boolean(req.params.id);
  const { value, error } = reader(req.body, editing);
  if (error) return fail(res, 400, error);
  if (value.kra && !(await HrKra.exists({ _id: value.kra }))) return fail(res, 400, 'Choose the KRA');
  let doc;
  if (editing) {
    doc = mongoose.isValidObjectId(req.params.id) ? await Model.findById(req.params.id) : null;
    if (!doc) return fail(res, 404, `${label} not found`);
    doc.set(value); await doc.save();
  } else {
    const last = await Model.findOne({}).sort({ order: -1 }).select('order').lean();
    doc = await Model.create({ ...value, order: (last?.order || 0) + 1 });
  }
  logActivity(req, { area: 'scorecard', action: `${label} ${editing ? (value.active === false ? 'switched off' : 'changed') : 'added'}`, text: `${label}: ${doc.name}`, refType: label.toLowerCase(), refId: doc._id });
  res.status(editing ? 200 : 201).json({ success: true, ...(await setupView()) });
});

// ---- manual KPI values ----
// @route GET /api/hr/ops/scorecard/kpis/:id/entries?user
const entries = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id) || !mongoose.isValidObjectId(req.query.user)) return fail(res, 400, 'Choose the KPI and the person');
  const list = await HrKpiEntry.find({ kpi: req.params.id, user: req.query.user, removed: false }).sort({ day: -1 }).limit(100).lean();
  res.json({ success: true, entries: list.map((e) => ({ id: String(e._id), day: e.day, value: e.value, note: e.note, byName: e.byName })) });
});
// @route POST /api/hr/ops/scorecard/kpis/:id/entries   { user, day, value, note }
const addEntry = asyncHandler(async (req, res) => {
  const kpi = mongoose.isValidObjectId(req.params.id) ? await HrKpi.findById(req.params.id).lean() : null;
  if (!kpi) return fail(res, 404, 'KPI not found');
  if (kpi.source !== 'manual') return fail(res, 400, 'This KPI is counted by the system');
  const logins = await S.hrLogins();
  const member = logins.find((l) => l.id === String(req.body?.user));
  if (!member) return fail(res, 400, 'Choose someone in the HR team');
  const day = input.day(req.body?.day) || todayOf();
  if (day > todayOf()) return fail(res, 400, 'The date cannot be in the future');
  const value = Number(req.body?.value);
  if (req.body?.value === '' || !Number.isFinite(value)) return fail(res, 400, 'Enter the value as a number');
  const entry = await HrKpiEntry.create({ kpi: kpi._id, user: member.id, day, value, note: input.text(req.body?.note, 300), byName: req.user.name });
  logActivity(req, { area: 'scorecard', action: 'KPI value logged', text: `${kpi.name} for ${member.name}: ${value} on ${day}`, refType: 'kpi', refId: kpi._id });
  res.status(201).json({ success: true, id: String(entry._id) });
});
// @route POST /api/hr/ops/scorecard/entries/:id/remove   (kept on record, left out of the score)
const removeEntry = asyncHandler(async (req, res) => {
  const entry = mongoose.isValidObjectId(req.params.id) ? await HrKpiEntry.findById(req.params.id) : null;
  if (!entry || entry.removed) return fail(res, 404, 'Value not found');
  Object.assign(entry, { removed: true, removedByName: req.user.name });
  await entry.save();
  logActivity(req, { area: 'scorecard', action: 'KPI value removed', text: `Value ${entry.value} of ${entry.day} removed`, refType: 'kpi', refId: entry.kpi });
  res.json({ success: true });
});

// ---- reviews and appraisal ----
// @route GET /api/hr/ops/scorecard/reviews?user
const reviews = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.query.user)) return fail(res, 400, 'Choose the person');
  const list = await HrReview.find({ user: req.query.user }).sort({ date: -1, createdAt: -1 }).limit(60).lean();
  res.json({ success: true, reviews: list.map(reviewView), types: REVIEW_TYPES, decisions: REVIEW_DECISIONS, due: R.reviewDue(list[0] || null, todayOf()) });
});
// @route POST /api/hr/ops/scorecard/reviews   { user, type, date, rating, decision, wentWell, gaps, notes, nextDate }
const addReview = asyncHandler(async (req, res) => {
  const body = req.body || {};
  const logins = await S.hrLogins();
  const member = logins.find((l) => l.id === String(body.user));
  if (!member) return fail(res, 400, 'Choose someone in the HR team');
  if (member.id === String(req.user._id)) return fail(res, 400, 'You cannot review yourself');
  if (!REVIEW_TYPES[body.type]) return fail(res, 400, 'Choose the type of review');
  const date = input.day(body.date) || todayOf();
  const nextDate = input.day(body.nextDate);
  if (nextDate === undefined || (nextDate && nextDate < date)) return fail(res, 400, 'The next review date must be on or after the review date');
  const rating = input.wholeNumber(body.rating, 1, 5);
  if (!rating) return fail(res, 400, 'Rating: 1 to 5');
  if (!REVIEW_DECISIONS.includes(body.decision)) return fail(res, 400, 'Choose the decision');
  const settings = await loadSettings();
  const ctx = await SC.makeContext({ settings });
  const snap = await SC.scorecard(ctx, member, R.periodRange('this_month', ctx.now));
  const review = await HrReview.create({
    user: member.id, userName: member.name, type: body.type, date, rating, decision: body.decision,
    wentWell: input.longText(body.wentWell, 1500), gaps: input.longText(body.gaps, 1500), notes: input.longText(body.notes, 1500),
    nextDate: nextDate || addDays(date, REVIEW_TYPES[body.type].every), snapshot: { overall: snap.overall, checklist: snap.checklist, kpi: snap.kpi }, byName: req.user.name,
  });
  logActivity(req, { area: 'scorecard', action: 'Review recorded', text: `${REVIEW_TYPES[body.type].name} of ${member.name}: ${body.decision}`, refType: 'review', refId: review._id });
  res.status(201).json({ success: true, review: reviewView(review.toObject()) });
});
// @route GET /api/hr/ops/scorecard/appraisal?user   The last three months: evidence for a conversation.
const appraisal = asyncHandler(async (req, res) => {
  const logins = await S.hrLogins();
  const member = logins.find((l) => l.id === String(req.query.user));
  if (!member) return fail(res, 404, 'This person is not in the HR team');
  const settings = await loadSettings();
  const ctx = await SC.makeContext({ settings });
  const months = [];
  let start = R.monthStart(addDays(R.monthStart(ctx.now), -1));
  for (let i = 0; i < 3; i += 1) {
    const range = { key: 'm', label: start.slice(0, 7), from: start, to: R.monthEnd(start), days: daysBetween(start, R.monthEnd(start)) + 1 };
    const sc = await SC.scorecard(ctx, member, range);
    months.unshift({ month: start.slice(0, 7), overall: sc.overall, checklist: sc.checklist, kpi: sc.kpi, withData: sc.withData, totalKpis: sc.totalKpis, kpis: sc.kras.flatMap((k) => k.kpis.map((x) => ({ name: x.name, score: x.score }))) });
    start = R.monthStart(addDays(start, -1));
  }
  const scored = months.filter((m) => m.overall !== null);
  const average = scored.length ? Math.round(scored.reduce((a, m) => a + m.overall, 0) / scored.length) : null;
  const names = [...new Set(months.flatMap((m) => m.kpis.map((k) => k.name)))];
  const scoresOf = (name) => months.map((m) => m.kpis.find((k) => k.name === name)?.score).filter((s) => s !== null && s !== undefined);
  const recent = await HrReview.find({ user: member.id, date: { $gte: addDays(ctx.now, -90) } }).select('rating').lean();
  res.json({
    success: true, member, months, average, stance: R.appraisalStance(average),
    strong: names.filter((n) => scoresOf(n).length && scoresOf(n).every((s) => s >= 85)),
    toImprove: names.filter((n) => scoresOf(n).some((s) => s < 65)),
    reviewRating: recent.length ? Math.round((recent.reduce((a, r) => a + r.rating, 0) / recent.length) * 10) / 10 : null,
  });
});

module.exports = {
  card, team, setup, saveKra: saveOne(HrKra, readKra, 'KRA'), saveKpi: saveOne(HrKpi, readKpi, 'KPI'),
  entries, addEntry, removeEntry, reviews, addReview, appraisal, readKra, readKpi,
};
