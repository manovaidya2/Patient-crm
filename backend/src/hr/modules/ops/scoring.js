// HR Scorecard: KPI values from the system (or typed entries), checklist discipline and the overall score of one
// person in the HR team over a period. Rules in rules.js; libraries in library.js.
const HrCandidate = require('../../models/HrCandidate');
const HrOffer = require('../../models/HrOffer');
const HrEmployee = require('../../models/HrEmployee');
const { CLOSED_STAGES } = require('../../constants');
const { today: todayOf, daysBetween } = require('../../utils/dates');
const { KPI_SOURCES } = require('./library');
const { HrOpsTick, HrOpsEod } = require('./models/tasks');
const { HrKra, HrKpi, HrKpiEntry, HrReview } = require('./models/scorecard');
const S = require('./service');
const R = require('./rules');

const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : null);
const AFTER_ROUND_1 = ['Round 1 (HR)', 'Round 2 (Role)', 'Final round', 'Offer', 'Joined (TRP)'];

// Working days of a range up to today.
const workingDays = (range, settings, now) => R.daysIn(range.from, range.to < now ? range.to : now).filter((d) => R.isWorkingDay(d, settings));

// One context per request: settings, ops config, today, and caches so a team view does not repeat the same reads.
const makeContext = async ({ settings, now = todayOf(), nowMin = R.minutesNow() }) => {
  const config = await S.loadConfig();
  return { settings, config, now, nowMin, cache: new Map() };
};
const cached = (ctx, key, fn) => { if (!ctx.cache.has(key)) ctx.cache.set(key, fn()); return ctx.cache.get(key); };

const checklistOf = (ctx, user, range) => cached(ctx, `chk|${user.id}|${range.from}|${range.to}`, async () => {
  const tasks = await S.tasksFor(user.level);
  const evidence = await S.evidenceFor({ userId: user.id, from: range.from, to: range.to, settings: ctx.settings, config: ctx.config, now: ctx.now, nowMin: ctx.nowMin });
  return R.checklistScore(tasks, evidence.isDone, range, ctx.settings, ctx.now);
});

const roundsPct = (ctx, range) => cached(ctx, `rounds|${range.from}|${range.to}`, async () => {
  const minutes = await S.roundMinutesByDay(range.from, range.to);
  let done = 0; let missed = 0;
  for (const day of workingDays(range, ctx.settings, ctx.now)) {
    const r = S.roundsOfDay(day, ctx.settings, minutes[day], day === ctx.now ? ctx.nowMin : null);
    done += r.done; missed += r.missed;
  }
  return pct(done, done + missed);
});
const pingsPct = (ctx, range) => cached(ctx, `pings|${range.from}|${range.to}`, async () => {
  const answered = await S.pingSlotsByDay(range.from, range.to);
  let yes = 0; let no = 0;
  for (const day of workingDays(range, ctx.settings, ctx.now)) {
    S.pingsOfDay(day, ctx.settings, ctx.config.secret, answered[day], day === ctx.now ? ctx.nowMin : null).forEach((p) => {
      if (p.state === 'answered') yes += 1; else if (p.state === 'missed') no += 1;
    });
  }
  return pct(yes, yes + no);
});

// The value of an automatic KPI source for one person over a range (null = no data or not connected).
const sourceValue = async (ctx, source, user, range) => {
  const info = KPI_SOURCES[source];
  if (!info) return null;
  if (info.external) {
    const fn = S.externalKpi(info.external, source);
    if (!fn) return null;
    try { const v = await fn({ from: range.from, to: range.to, userId: user.id, userName: user.name, settings: ctx.settings }); return Number.isFinite(Number(v)) && v !== null ? Number(v) : null; } catch { return null; }
  }
  switch (source) {
    case 'chk': return checklistOf(ctx, user, range);
    case 'team_chk': {
      const team = await cached(ctx, 'team', () => S.hrLogins());
      const scores = (await Promise.all(team.map((member) => checklistOf(ctx, member, range)))).filter((s) => s !== null);
      return scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null;
    }
    case 'eod_rate': {
      const days = workingDays(range, ctx.settings, ctx.now);
      if (!days.length) return null;
      const eods = await HrOpsEod.find({ user: user.id, day: { $in: days } }).distinct('day');
      return pct(eods.length, days.length);
    }
    case 'verify_pass': {
      const ticks = await HrOpsTick.find({ user: user.id, day: { $gte: range.from, $lte: range.to }, verdict: { $in: ['pass', 'fail'] } }).select('verdict').lean();
      return pct(ticks.filter((t) => t.verdict === 'pass').length, ticks.length);
    }
    case 'h_rounds': return roundsPct(ctx, range);
    case 'h_ping': return pingsPct(ctx, range);
    case 'h_calls': {
      const counts = await S.callsByDay(user.id, range.from, range.to);
      return Object.values(counts).reduce((a, b) => a + b, 0);
    }
    case 'h_fu': return cached(ctx, 'h_fu', async () => {
      const active = await HrCandidate.find({ stage: { $nin: [...CLOSED_STAGES, 'Hold'] } }).select('nextFollowUp').lean();
      return pct(active.filter((c) => !c.nextFollowUp || c.nextFollowUp >= ctx.now).length, active.length);
    });
    case 'h_pre': return cached(ctx, 'h_pre', async () => {
      const list = await HrCandidate.find({ stage: { $in: AFTER_ROUND_1 } }).select('preFormAt preForm').lean();
      return pct(list.filter((c) => c.preFormAt || (c.preForm || []).length).length, list.length);
    });
    case 'h_tth': return cached(ctx, `h_tth|${range.from}|${range.to}`, async () => {
      const joined = await HrEmployee.find({ candidate: { $ne: null }, joiningDate: { $gte: range.from, $lte: range.to } }).select('candidate joiningDate').lean();
      if (!joined.length) return null;
      const candidates = await HrCandidate.find({ _id: { $in: joined.map((e) => e.candidate) } }).select('createdAt').lean();
      const added = new Map(candidates.map((c) => [String(c._id), todayOf(new Date(c.createdAt))]));
      const days = joined.filter((e) => added.has(String(e.candidate))).map((e) => Math.max(0, daysBetween(added.get(String(e.candidate)), e.joiningDate)));
      return days.length ? Math.round(days.reduce((a, b) => a + b, 0) / days.length) : null;
    });
    case 'h_offer': return cached(ctx, `h_offer|${range.from}|${range.to}`, async () => {
      const offers = await HrOffer.find({ status: { $in: ['Accepted', 'Declined'] }, updatedAt: { $gte: new Date(`${range.from}T00:00:00+05:30`), $lte: new Date(`${range.to}T23:59:59+05:30`) } }).select('status').lean();
      return pct(offers.filter((o) => o.status === 'Accepted').length, offers.length);
    });
    default: return null;
  }
};

const manualValue = async (kpi, user, range) => {
  const entries = await HrKpiEntry.find({ kpi: kpi._id, user: user.id, removed: false, day: { $gte: range.from, $lte: range.to } }).select('value').lean();
  if (!entries.length) return null;
  const total = entries.reduce((a, e) => a + e.value, 0);
  return kpi.kind === 'sum' ? total : Math.round((total / entries.length) * 10) / 10;
};

// The whole scorecard of one person for one range.
const scorecard = async (ctx, user, range) => {
  await S.ensureScorecardLibrary();
  const kras = await HrKra.find({ level: user.level, active: true }).sort({ order: 1 }).lean();
  const kpis = await HrKpi.find({ kra: { $in: kras.map((k) => k._id) }, active: true }).sort({ order: 1 }).lean();
  const kraRows = [];
  for (const kra of kras) {
    const rows = [];
    for (const kpi of kpis.filter((k) => String(k.kra) === String(kra._id))) {
      const manual = kpi.source === 'manual';
      const info = KPI_SOURCES[kpi.source];
      const connected = manual || !info?.external || Boolean(S.externalKpi(info.external, kpi.source));
      const value = manual ? await manualValue(kpi, user, range) : await sourceValue(ctx, kpi.source, user, range);
      const target = Math.round(R.periodTarget(kpi, range.days) * 100) / 100;
      rows.push({
        id: String(kpi._id), name: kpi.name, source: kpi.source, sourceName: manual ? 'Manual entry' : info?.name || kpi.source, manual, connected,
        kind: kpi.kind, dir: kpi.dir, unit: kpi.unit, per: kpi.per, weight: kpi.weight, targetRaw: kpi.target, target, value, score: R.kpiScore(value, target, kpi.dir),
      });
    }
    kraRows.push({ id: String(kra._id), name: kra.name, weight: kra.weight, score: R.weightedMean(rows.map((r) => ({ score: r.score, weight: r.weight }))), kpis: rows });
  }
  const kpiScore = R.weightedMean(kraRows.map((k) => ({ score: k.score, weight: k.weight })));
  const checklist = await checklistOf(ctx, user, range);
  const overall = R.overallScore(kpiScore, checklist, ctx.config.wKpi, ctx.config.wChecklist);
  const allKpis = kraRows.flatMap((k) => k.kpis);
  return { user, range, kras: kraRows, kpi: kpiScore, checklist, overall, band: R.band(overall), withData: allKpis.filter((k) => k.value !== null).length, totalKpis: allKpis.length };
};

const lastReview = async (userId) => HrReview.findOne({ user: userId }).sort({ date: -1, createdAt: -1 }).lean();

module.exports = { makeContext, scorecard, checklistOf, sourceValue, workingDays, lastReview };
