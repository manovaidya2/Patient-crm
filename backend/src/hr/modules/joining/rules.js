// The joining module's rules, without the database (so they can be tested on their own).
const { addDays, daysBetween } = require('../../utils/dates');

const round = (value) => Math.round(value);

// TRP scorecard. criteria: [{ key, name, weight, critical }], ratings: { key: 1..5 }.
// The score counts the rated criteria; the suggestion comes only once every criterion is rated (as in the sample).
const trpScore = (criteria, ratings = {}, { trpSelect = 70, trpExtend = 55 } = {}) => {
  let got = 0;
  let max = 0;
  let rated = 0;
  const failed = [];
  criteria.forEach((c) => {
    const r = Number(ratings[c.key]);
    if (!(r >= 1 && r <= 5)) return;
    rated += 1;
    got += r * c.weight;
    max += 5 * c.weight;
    if (c.critical && r <= 2) failed.push(c.name);
  });
  const pct = max ? round((got / max) * 100) : null;
  const complete = criteria.length > 0 && rated === criteria.length;
  let suggestion = '';
  let reason = complete ? '' : `Rate every criterion (${rated} of ${criteria.length} rated)`;
  if (complete) {
    if (failed.length) { suggestion = 'Not selected'; reason = `Critical criterion failed: ${failed.join(', ')}`; }
    else if (pct >= trpSelect) { suggestion = 'Select'; reason = `${pct}% is at or above ${trpSelect}%`; }
    else if (pct >= trpExtend) { suggestion = 'Extend'; reason = 'Close: give a little more time'; }
    else { suggestion = 'Not selected'; reason = `${pct}% is below ${trpExtend}%`; }
  }
  return { pct, rated, total: criteria.length, complete, failed, suggestion, reason };
};

// Probation of one person. joiningDate 'YYYY-MM-DD'; record: { extendedUntil, reviews: [{ day }] }.
// Reviews at day 30, 60 and at the end of probation (90 by default).
const probationInfo = (joiningDate, record = {}, { probationDays = 90 } = {}, today) => {
  if (!joiningDate) return { day: null, ends: record.extendedUntil || '', checkpoints: [], next: null, overdue: false };
  const ends = record.extendedUntil || addDays(joiningDate, probationDays);
  const done = new Set((record.reviews || []).map((r) => Number(r.day)));
  const checkpoints = [...new Set([30, 60, probationDays].filter((d) => d > 0 && d <= probationDays))].sort((a, b) => a - b)
    .map((day) => ({ day, date: addDays(joiningDate, day), done: done.has(day) }));
  const pending = checkpoints.find((c) => !c.done) || null;
  const next = pending || (record.extendedUntil && !done.has(daysBetween(joiningDate, record.extendedUntil)) ? { day: daysBetween(joiningDate, record.extendedUntil), date: record.extendedUntil, done: false } : null);
  return { day: daysBetween(joiningDate, today), ends, daysLeft: daysBetween(today, ends), checkpoints, next, overdue: Boolean(next && next.date < today) };
};

// 'YYYY-MM' -> { from, to, n }
const monthRange = (month) => {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}`, n: last };
};
const shiftMonth = (month, by) => {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};
// Whole months from one day to another (0 when `to` is earlier).
const monthsBetween = (from, to) => {
  if (!from || !to || to < from) return 0;
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  return Math.max(0, (ty - fy) * 12 + (tm - fm) - (td < fd ? 1 : 0));
};

const PER_DAYS = { d: 1, w: 7, m: 30.4 };
// One KPI's value over a range (the logged entries): total for 'sum' KPIs, mean for 'avg'. Null when nothing logged.
const kpiValue = (kpi, values) => {
  if (!values.length) return null;
  const total = values.reduce((a, v) => a + Number(v || 0), 0);
  return kpi.kind === 'sum' ? total : total / values.length;
};
// Attainment 0..100 of a value against the KPI's target for a range of `days`.
const kpiAttainment = (kpi, value, days) => {
  if (value === null || value === undefined) return null;
  const target = kpi.kind === 'sum' ? (Number(kpi.target) * days) / (PER_DAYS[kpi.per] || 1) : Number(kpi.target);
  let a;
  if (kpi.better === 'lower') a = target === 0 ? (value === 0 ? 1 : 0) : (value <= target ? 1 : target / value);
  else a = target ? value / target : 1;
  return round(Math.min(1, Math.max(0, a)) * 100);
};

// Performance score of one person for a month.
// kpis: the KPIs of the person's role family; entries: [{ kpiKey, date, value }] of that month;
// attendance: a number 0..100, or { attPct, punctuality }, or null; feedbackRatings: ratings 1..5 of the last 90 days.
// Weights renormalised over the parts that have data; a part with no data is left out, never counted as zero.
const performanceScore = ({ kpis = [], entries = [], attendance = null, feedbackRatings = [], weights = {}, days = 30 }) => {
  const detail = [];
  let sum = 0;
  let wsum = 0;
  kpis.forEach((kpi) => {
    const value = kpiValue(kpi, entries.filter((e) => e.kpiKey === kpi.key).map((e) => e.value));
    const att = kpiAttainment(kpi, value, days);
    if (att === null) return;
    const w = Number(kpi.weight) || 1;
    sum += att * w;
    wsum += w;
    detail.push({ key: kpi.key, name: kpi.name, value: Math.round(value * 100) / 100, unit: kpi.unit, attainment: att });
  });
  const kpi = wsum ? round(sum / wsum) : null;
  let att = null;
  if (typeof attendance === 'number') att = round(attendance);
  else if (attendance && attendance.attPct !== null && attendance.attPct !== undefined) {
    const punct = attendance.punctuality ?? attendance.attPct;
    att = round(attendance.attPct * 0.5 + punct * 0.5);
  }
  const ratings = feedbackRatings.filter((r) => Number(r) > 0);
  const fb = ratings.length ? round((ratings.reduce((a, r) => a + Number(r), 0) / ratings.length / 5) * 100) : null;
  const parts = [[kpi, weights.wKpi ?? 60], [att, weights.wAttendance ?? 20], [fb, weights.wFeedback ?? 20]].filter(([v, w]) => v !== null && Number(w) > 0);
  const totalW = parts.reduce((a, [, w]) => a + Number(w), 0);
  const overall = totalW ? round(parts.reduce((a, [v, w]) => a + v * Number(w), 0) / totalW) : null;
  return { overall, kpi, att, fb, detail };
};

// Growth recommendation (first match wins). monthScores: the overall score of this month and the two before
// (null = no data). monthsSinceChange: months since the last increment, or since joining.
const growthRecommendation = ({ pipOpen = false, monthScores = [], monthsSinceChange = 0, incrementMonths = 12, minTenureMonths = 6 }) => {
  if (pipOpen) return { label: 'PIP in progress', tone: 'warn', reason: 'Review the PIP check-ins' };
  const scored = monthScores.filter((s) => s !== null && s !== undefined);
  if (scored.length < 2) return { label: 'Not enough data yet', tone: '', reason: 'Log KPIs and attendance for 2 months' };
  const avg = round(scored.reduce((a, s) => a + s, 0) / scored.length);
  if (avg < 60) return { label: 'Consider a PIP', tone: 'bad', reason: `Average score ${avg} over ${scored.length} months`, avg };
  if (avg >= 85 && monthsSinceChange >= incrementMonths) return { label: 'Increment review now', tone: 'good', reason: `Score ${avg}; ${monthsSinceChange} months since last change`, avg };
  if (avg >= 85 && monthsSinceChange >= minTenureMonths) return { label: `Strong: increment at ${incrementMonths} months`, tone: 'good', reason: `Score ${avg}; ${incrementMonths - monthsSinceChange} months to the cycle`, avg };
  if (avg >= 70) return { label: 'On track', tone: 'warn', reason: `Score ${avg}`, avg };
  return { label: 'Needs coaching', tone: 'warn', reason: `Score ${avg}`, avg };
};

// Onboarding progress: items [{ key }], done keys.
const onboardingProgress = (items, doneKeys = []) => {
  const done = new Set(doneKeys);
  const count = items.filter((i) => done.has(i.key)).length;
  return { done: count, total: items.length, percent: items.length ? round((count / items.length) * 100) : 0, complete: items.length > 0 && count >= items.length };
};

// A pay structure scaled to a new monthly CTC (each part keeps its share; with no parts, basic 60% / HRA 25% / rest allowance).
const scalePay = (pay = {}, toCtc) => {
  const ctc = Math.round(Number(toCtc) || 0);
  const parts = ['basic', 'hra', 'allowance'];
  const sum = parts.reduce((a, k) => a + Number(pay[k] || 0), 0);
  const monthDays = Number(pay.monthDays) || 0;
  if (!sum) { const basic = round(ctc * 0.6); const hra = round(ctc * 0.25); return { ctc, basic, hra, allowance: ctc - basic - hra, monthDays }; }
  const basic = round((Number(pay.basic || 0) / sum) * ctc);
  const hra = round((Number(pay.hra || 0) / sum) * ctc);
  return { ctc, basic, hra, allowance: ctc - basic - hra, monthDays };
};

module.exports = { trpScore, probationInfo, monthRange, shiftMonth, monthsBetween, kpiValue, kpiAttainment, performanceScore, growthRecommendation, onboardingProgress, scalePay };
