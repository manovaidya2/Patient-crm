// Performance (KRA & KPI): the pages' requests.
//   Everyone with a role card: their own scorecard of a month.
//   Admin, Manager, HR Admin, HR: every scorecard; they change the role cards (KRAs, KPIs, targets, weights) and enter
//     the KPIs that are filled in by hand. Nobody changes the card of their own role or their own by-hand values,
//     except the Admin.
//   Doctor: reads every scorecard and card.
//   Any day of a month can be opened (?day=): the same KRAs and KPIs from that day's numbers. The monthly report of a
//   month that is over goes to HR; everyone who reads the scorecards sees the list of reports.
//   Counting starts on the start day (start.js): before it there is no scorecard, and no earlier month opens.
//   Admin, Manager, HR Admin, HR: any period of days (?from=&to=), the days of its months added up.
const mongoose = require('mongoose');
const User = require('../models/User');
const { asyncHandler } = require('../middleware/errorHandler');
const { ROLES } = require('../constants/roles');
const { HR_ROLES } = require('../hr/constants');
const { dayOf } = require('../daily/time');
const { PerfCard, PerfScore, PerfManual, PerfReport } = require('./models');
const { CARD_ROLES, libraryOf, measureView, defaultCard } = require('./measures');
const { isMonth, addMonths, cleanCard, cardChanges, ALLOW } = require('./rules');
const S = require('./service');

const fail = (res, status, message) => res.status(status).json({ success: false, message });
const EDITORS = [ROLES.ADMIN, ROLES.MANAGER, HR_ROLES.ADMIN, HR_ROLES.STAFF];
const isEditor = (user) => EDITORS.includes(user?.role);
const canReadAll = (user) => isEditor(user) || user?.role === ROLES.DOCTOR;
const canEditRole = (user, role) => isEditor(user) && (user.role === ROLES.ADMIN || user.role !== role);
const BACK_MONTHS = 24;
const RANGE_MONTHS = 12;
const isDay = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''));

// What every page is told about the start: { startDay, startMonth, notStarted }.
const startView = () => ({ startDay: S.START_DAY, startMonth: S.START_MONTH, notStarted: !S.hasStarted() });
const notStarted = (res) => res.json({ success: true, thisMonth: S.monthOf(), ...startView() });
// The period asked for (?from=&to=), by the people who run the cards. Cut to the days that are counted: from the
// start day to today. Null: no period asked; { error }: it cannot be opened.
const askedRange = (req) => {
  const { from, to } = req.query;
  if (!from && !to) return null;
  if (!isEditor(req.user)) return { error: 'Only the Admin, the Manager or HR can add up a period.' };
  if (!isDay(from) || !isDay(to) || from > to) return { error: 'Pick the first and the last day of the period.' };
  const range = { from: from < S.START_DAY ? S.START_DAY : from, to: to > dayOf(new Date()) ? dayOf(new Date()) : to };
  if (range.from > range.to) return { error: `Nothing is counted before ${S.START_DAY}.` };
  if (S.monthsBetween(range.from, range.to).length > RANGE_MONTHS) return { error: `A period can be up to ${RANGE_MONTHS} months long.` };
  return range;
};
// The month asked for: this month when none is given; never a month that has not come, or one before the start.
const askedMonth = (req, range = null) => {
  const now = S.monthOf();
  const month = range ? range.to.slice(0, 7) : isMonth(req.query.month || req.body?.month) ? (req.query.month || req.body.month) : now;
  return month > now || month < addMonths(now, -BACK_MONTHS) || month < S.START_MONTH ? null : month;
};
// The day asked for, when it is a day of that month that has come. '' = the whole month.
const askedDay = (req, month) => {
  const day = String(req.query.day || req.body?.day || '');
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && day.slice(0, 7) === month && day <= dayOf(new Date()) && day >= S.START_DAY ? day : '';
};
const personView = (p) => ({ id: String(p._id), name: p.name, role: p.role, roleLabel: S.roleLabel(p.role) });
const scoreView = (doc, person, extra = {}) => ({
  person: personView(person), month: doc.month, final: Boolean(doc.final), countedAt: doc.countedAt, period: doc.period || null,
  score: doc.score ?? null, scoredKpis: doc.scoredKpis || 0, totalKpis: doc.totalKpis || 0, kras: doc.kras || [], unavailable: doc.unavailable || [], ...extra,
});
// A person's page: the month, the month day by day (for the graphs), and the one day that was asked for.
//   day       null: the whole month | { day, open, score, scoredKpis, totalKpis, kras }
//   dayAsked  the day that was asked for; when `day` is null with it, that day is not counted yet
//   range     null | { from, to, days, openDays, months, score, scoredKpis, totalKpis, kras }: a period added up
const pageView = (doc, person, extra, day, range = null) => ({ ...scoreView(doc, person, extra), ...startView(), today: dayOf(new Date()), daily: S.dailyOf(doc), dayAsked: day || '', day: day && !range ? S.dayView(doc, day) : null, range });
const findPerson = async (id) => (mongoose.isValidObjectId(id) ? User.findOne({ _id: id, role: { $in: CARD_ROLES } }).select('name role createdAt isActive').lean() : null);

// @route GET /api/performance/me   What this login can open.
const me = asyncHandler(async (req, res) => {
  res.json({ success: true, month: S.monthOf(), hasCard: S.hasCard(req.user.role), canReadAll: canReadAll(req.user), canEdit: isEditor(req.user), ...startView() });
});

// @route GET /api/performance/my?month=
const my = asyncHandler(async (req, res) => {
  if (!S.hasCard(req.user.role)) return fail(res, 403, 'Your role has no scorecard.');
  if (!S.hasStarted()) return notStarted(res);
  const month = askedMonth(req);
  if (!month) return fail(res, 400, 'This month cannot be opened.');
  const { doc, counting } = await S.scoreFor(req.user, month);
  if (!doc) return fail(res, 503, 'The scorecard could not be counted just now. Try again in a minute.');
  res.json({ success: true, thisMonth: S.monthOf(), ...pageView(doc, req.user, { counting }, askedDay(req, month)) });
});

// @route GET /api/performance/team?month=&day=   Everyone's scorecard as it is kept, by role: of the month, or of one day of it.
const team = asyncHandler(async (req, res) => {
  if (!S.hasStarted()) return notStarted(res);
  const range = askedRange(req);
  if (range?.error) return fail(res, isEditor(req.user) ? 400 : 403, range.error);
  const month = askedMonth(req, range);
  if (!month) return fail(res, 400, 'This month cannot be opened.');
  const day = range ? '' : askedDay(req, month);
  const { rows, counting } = range ? await S.teamRange(range.from, range.to) : await S.teamFor(month, day);
  const numbers = (doc, row) => {
    if (range) return { kept: Boolean(row.range), score: row.range?.score ?? null, scoredKpis: row.range?.scoredKpis || 0, totalKpis: row.range?.totalKpis || 0, toEnter: 0 };
    if (!day) return { kept: Boolean(doc), score: doc?.score ?? null, scoredKpis: doc?.scoredKpis || 0, totalKpis: doc?.totalKpis || 0, toEnter: doc?.toEnter || 0 };
    const entry = (doc?.days || [])[0] || null; // that day only (service.teamFor)
    return { kept: Boolean(entry), score: entry?.score ?? null, scoredKpis: entry?.scoredKpis || 0, totalKpis: entry?.totalKpis || 0, toEnter: 0, open: entry ? entry.open !== false : null };
  };
  const groups = CARD_ROLES.map((role) => ({
    role, label: S.roleLabel(role),
    people: rows.filter((r) => r.person.role === role).map((row) => ({ ...personView(row.person), ...numbers(row.doc, row), countedAt: (range ? row.countedAt : row.doc?.countedAt) || null, final: Boolean(row.doc?.final) })),
  })).filter((g) => g.people.length > 0);
  const everyone = groups.flatMap((g) => g.people); const withScore = everyone.filter((p) => p.score !== null);
  res.json({
    success: true, month, day, range, thisMonth: S.monthOf(), today: dayOf(new Date()), ...startView(), counting, canEdit: isEditor(req.user), groups,
    summary: { people: everyone.length, scored: withScore.length, average: withScore.length ? Math.round(withScore.reduce((sum, p) => sum + p.score, 0) / withScore.length) : null },
  });
});

// @route GET /api/performance/reports   The monthly reports: the running month so far, and every month that went to HR.
const reports = asyncHandler(async (req, res) => {
  res.json({ success: true, thisMonth: S.monthOf(), ...startView(), reports: await S.reportsFor(req.user) });
});

// @route POST /api/performance/reports/:month/open   This login has opened the report (it is no longer "New").
const openReport = asyncHandler(async (req, res) => {
  if (!isMonth(req.params.month)) return fail(res, 400, 'This month cannot be opened.');
  await S.openReport(req.params.month, req.user);
  res.json({ success: true });
});

// @route GET /api/performance/person/:id?month=
const person = asyncHandler(async (req, res) => {
  const own = String(req.params.id) === String(req.user._id);
  if (!own && !canReadAll(req.user)) return fail(res, 403, 'You can open only your own scorecard.');
  const who = await findPerson(req.params.id);
  if (!who) return fail(res, 404, 'This person has no scorecard.');
  if (!S.hasStarted()) return notStarted(res);
  const range = askedRange(req);
  if (range?.error) return fail(res, isEditor(req.user) ? 400 : 403, range.error);
  const month = askedMonth(req, range);
  if (!month) return fail(res, 400, 'This month cannot be opened.');
  const { doc, counting } = await S.scoreFor(who, month);
  if (!doc) return fail(res, 503, 'The scorecard could not be counted just now. Try again in a minute.');
  const added = range ? await S.rangeFor(who, range.from, range.to) : null;
  // By-hand values: entered by the people who run the cards, never for oneself (except the Admin).
  const canEnter = isEditor(req.user) && (req.user.role === ROLES.ADMIN || !own);
  res.json({ success: true, thisMonth: S.monthOf(), ...pageView(doc, who, { counting, canEnter, canCount: isEditor(req.user), canRange: isEditor(req.user) }, askedDay(req, month), added) });
});

// @route POST /api/performance/person/:id/count   { month }   Read the CRM's records again, now.
const countAgain = asyncHandler(async (req, res) => {
  if (!isEditor(req.user)) return fail(res, 403, 'Only the Admin, the Manager or HR can count a scorecard again.');
  const who = await findPerson(req.params.id);
  if (!who) return fail(res, 404, 'This person has no scorecard.');
  if (!S.hasStarted()) return fail(res, 400, `Counting starts on ${S.START_DAY}.`);
  const month = askedMonth(req);
  if (!month) return fail(res, 400, 'This month cannot be opened.');
  const doc = await S.count(who, month);
  S.tell({ user: String(who._id), month });
  res.json({ success: true, message: 'Counted again from the CRM records.', thisMonth: S.monthOf(), ...pageView(doc, who, { counting: false, canEnter: req.user.role === ROLES.ADMIN || String(who._id) !== String(req.user._id), canCount: true, canRange: true }, askedDay(req, month)) });
});

// @route PUT /api/performance/manual   { user, month, kpi, value, note }   The value of a KPI that is entered by hand.
const saveManual = asyncHandler(async (req, res) => {
  if (!isEditor(req.user)) return fail(res, 403, 'Only the Admin, the Manager or HR can enter a KPI.');
  const who = await findPerson(req.body.user);
  if (!who) return fail(res, 404, 'This person has no scorecard.');
  if (String(who._id) === String(req.user._id) && req.user.role !== ROLES.ADMIN) return fail(res, 403, 'You cannot enter your own KPI. Ask your senior to enter it.');
  if (!S.hasStarted()) return fail(res, 400, `Counting starts on ${S.START_DAY}.`);
  const month = askedMonth(req);
  if (!month) return fail(res, 400, 'This month cannot be opened.');
  const doc = (await S.scoreFor(who, month)).doc;
  if (!doc) return fail(res, 503, 'The scorecard could not be counted just now. Try again in a minute.');
  const kpi = (doc.card || []).flatMap((k) => k.kpis || []).find((k) => k.id === req.body.kpi && k.source === 'manual' && k.active !== false);
  if (!kpi) return fail(res, 404, 'This KPI is not entered by hand, or it is not on the card of this month.');
  const value = Number(req.body.value);
  const max = kpi.unit === 'percent' ? 100 : 1000000;
  if (req.body.value === '' || req.body.value === null || !Number.isFinite(value) || value < 0 || value > max) return fail(res, 400, kpi.unit === 'percent' ? 'Enter a percent from 0 to 100.' : 'Enter a number, 0 or more.');
  const note = String(req.body.note || '').trim().slice(0, 500);
  const now = new Date();
  const entry = await PerfManual.findOne({ user: who._id, month, kpi: kpi.id });
  if (entry) {
    entry.history.push({ value: entry.value, note: entry.note, byName: entry.byName, at: entry.at });
    Object.assign(entry, { value, note, by: req.user._id, byName: req.user.name, at: now });
    await entry.save();
  } else await PerfManual.create({ user: who._id, month, kpi: kpi.id, value, note, by: req.user._id, byName: req.user.name, at: now });
  const fresh = await S.rescore(doc, doc.card);
  S.tell({ user: String(who._id), month });
  res.json({ success: true, message: `${kpi.name} saved.`, thisMonth: S.monthOf(), ...pageView(fresh, who, { counting: false, canEnter: true, canCount: true, canRange: true }, askedDay(req, month)) });
});

// @route GET /api/performance/cards   Every role's card, with what the CRM can count for the role.
const cards = asyncHandler(async (req, res) => {
  if (!canReadAll(req.user)) return fail(res, 403, 'Only the Admin, the Manager, HR or the Doctor can open the role cards.');
  const [people, list] = await Promise.all([S.people(), Promise.all(CARD_ROLES.map((role) => S.cardOf(role)))]);
  res.json({
    success: true, canEdit: isEditor(req.user), allow: ALLOW.map((a) => a.label),
    roles: list.map((card) => ({
      role: card.role, label: S.roleLabel(card.role), people: people.filter((p) => p.role === card.role).length,
      canEdit: canEditRole(req.user, card.role), saved: card.saved, updatedAt: card.updatedAt, updatedByName: card.updatedByName, log: card.log,
      kras: card.kras, library: [...libraryOf(card.role).values()].map(measureView),
    })),
  });
});

// @route PUT /api/performance/cards/:role   { kras }   Save the whole card of a role.
const saveCard = asyncHandler(async (req, res) => {
  const { role } = req.params;
  if (!CARD_ROLES.includes(role)) return fail(res, 404, 'This role has no card.');
  if (!canEditRole(req.user, role)) return fail(res, 403, isEditor(req.user) ? 'You cannot change the card of your own role. Ask the Admin.' : 'Only the Admin, the Manager or HR can change a role card.');
  const cleaned = cleanCard(req.body?.kras, libraryOf(role));
  if (cleaned.error) return fail(res, 400, cleaned.error);
  const before = (await S.cardOf(role)).kras;
  const changes = cardChanges(before, cleaned.kras);
  if (!changes.length) return res.json({ success: true, message: 'Nothing was changed.', kras: before });
  const now = new Date();
  const doc = await PerfCard.findOneAndUpdate(
    { role },
    { $set: { kras: cleaned.kras, updatedByName: req.user.name }, $push: { log: { $each: changes.slice(0, 40).map((text) => ({ at: now, byName: req.user.name, text })), $slice: -300 } } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  ).lean();
  await S.applyCard(role, JSON.parse(JSON.stringify(doc.kras)));
  res.json({ success: true, message: `${S.roleLabel(role)} card saved. This month's scorecards use it now; months that are over stay as they were.`, kras: doc.kras, changes: changes.length });
});

// @route POST /api/performance/cards/:role/reset   Back to the first card (the CRM's own list, no targets).
const resetCard = asyncHandler(async (req, res) => {
  const { role } = req.params;
  if (!CARD_ROLES.includes(role)) return fail(res, 404, 'This role has no card.');
  if (req.user.role !== ROLES.ADMIN) return fail(res, 403, 'Only the Admin can put a card back to the first list.');
  const kras = defaultCard(role);
  await PerfCard.findOneAndUpdate({ role }, { $set: { kras, updatedByName: req.user.name }, $push: { log: { $each: [{ at: new Date(), byName: req.user.name, text: 'Card put back to the first list (targets cleared)' }], $slice: -300 } } }, { upsert: true, setDefaultsOnInsert: true });
  await S.applyCard(role, kras);
  res.json({ success: true, message: `${S.roleLabel(role)} card is back to the first list. Targets are cleared.`, kras });
});

module.exports = { me, my, team, reports, openReport, person, countAgain, saveManual, cards, saveCard, resetCard, isEditor, canReadAll, canEditRole, PerfScore, PerfReport };
