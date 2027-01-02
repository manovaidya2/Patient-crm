// The small rules of Performance (KRA & KPI), kept free of the database so they can be tested alone.
//
// Scoring, in plain words:
//   - A KPI has a value (counted by the CRM, or entered by hand) and, once somebody sets it, a target.
//   - A KPI with a target and a value gets a score from 0 to 100: how far the value is toward the target.
//   - A KPI without a target, without a value, or marked "only shown" is never scored. It is shown, not counted as 0.
//   - A KRA's score is the weighted average of its scored KPIs; the person's score is the weighted average of the
//     KRAs that have a score. Nothing is scored until targets are set.
//   - The percent shown beside a KPI is (actual ÷ target) × 100 and can be above 100; in the averages it counts as 100
//     at most, so one very high KPI cannot hide a low one.
//   - A single day, or any period of days, is scored the same way from the numbers of those days (see `kpiRow`).
const crypto = require('crypto');
const { weekdayOf } = require('../daily/time');

const isMonth = (value) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(value || ''));
const daysOfMonth = (month) => {
  const [y, m] = month.split('-').map(Number);
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
};
const addMonths = (month, n) => { const [y, m] = month.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`; };
// The days of a month the clinic is open (not a weekly closed day), all of them or up to a day.
const openDays = (month, weeklyOff = [], upTo = '') => daysOfMonth(month).filter((day) => !weeklyOff.includes(weekdayOf(day)) && (!upTo || day <= upTo)).length;

// "Done in time": the time that can be allowed after work came to a person, in working days (days the clinic is
// open). A KPI of the card keeps the place in this list (`allow`); the first one is used until somebody changes it.
const ALLOW = [
  { days: 0, label: 'The same day' },
  { days: 1, label: 'By the next working day' },
  { days: 2, label: 'Within 2 working days' },
  { days: 3, label: 'Within 3 working days' },
];

const round1 = (n) => Math.round(n * 10) / 10;
const percentOf = (num, den) => (den > 0 ? round1((num / den) * 100) : null);
const newId = () => crypto.randomBytes(5).toString('hex');

// How far a value is toward its target, 0 to 100. Null when there is nothing to score.
const scoreOf = ({ value, target, better = 'high' }) => {
  if (value === null || value === undefined || target === null || target === undefined) return null;
  if (better === 'low') {
    if (value <= target) return 100;
    return Math.max(0, Math.round((target / value) * 100));
  }
  if (target <= 0) return 100;
  return Math.max(0, Math.min(100, Math.round((value / target) * 100)));
};
// (actual ÷ target) × 100, not cut at 100. "Lower is better" has no such percent: it is 100 inside its limit, and
// (limit ÷ actual) × 100 above it.
const achievedOf = ({ value, target, better = 'high' }) => {
  if (value === null || value === undefined || target === null || target === undefined) return null;
  if (better === 'low' || target <= 0) return scoreOf({ value, target, better });
  return Math.max(0, Math.round((value / target) * 100));
};
// Weighted average of the rows that have a score (weight 0 = left out). Null when none has one.
const weighted = (rows) => {
  const counted = rows.filter((r) => r.score !== null && r.score !== undefined && r.weight > 0);
  const total = counted.reduce((sum, r) => sum + r.weight, 0);
  return total > 0 ? Math.round(counted.reduce((sum, r) => sum + r.score * r.weight, 0) / total) : null;
};

// One KPI with its value, target and score.
//   state  ok | no_work (a share with nothing to do: "N/A", never 0%) | unavailable (the CRM could not read it, or the
//          measure is gone) | not_entered (a by-hand KPI nobody filled in yet)
//   targetSoFar  a count the CRM keeps is held against the part of its monthly target that belongs to the days counted
//                (`share`): in a running month the open days passed, and in the month the counting started in only
//                the days from the start on. A value entered by hand is not a running count (it may be a rating), and
//                an "at most" limit is not cut down: both are always held against the whole target.
//   percent  (actual ÷ target) × 100, not cut at 100: what the screen shows. `score` is the same, 100 at most.
//   day      { openDays, open }: the row of ONE day, from that day's reads. A percent keeps its target. A count is held
//            against its monthly target ÷ the open days of the month (`targetMonth` keeps the monthly one). Not
//            judged on a single day (`judged`): 'month' a by-hand KPI and a "lower is better" count (its limit is for
//            the whole month); 'closed' a count on a day the clinic is closed.
//   range    { targets: Map kpi id -> number }: the row of a PERIOD of days, from the numbers of those days added up.
//            A percent keeps its target. A count is held against `targets` (each month's target × the open days of
//            the period in that month ÷ the open days of that month). A by-hand KPI is judged by month, not here.
//   span     'day' | 'range' on such a row (not set on the row of a month).
//   allow    a "done in time" KPI: the time allowed, as a place in the read's `within` (0 = the same day). The row
//            counts the work done within that time; `timed` marks such a row for the screen.
const dayTarget = (n) => (n >= 1 ? round1(n) : Math.round(n * 100) / 100);
const kpiRow = (kpi, { reads, manual, share = 1, running = false, day = null, range = null }) => {
  const row = { id: kpi.id, name: kpi.name, how: kpi.how || '', source: kpi.source, measure: kpi.measure || '', unit: kpi.unit, better: kpi.better, weight: kpi.weight, scored: kpi.scored !== false, target: kpi.target ?? null, targetSoFar: null, value: null, num: null, den: null, state: 'ok', score: null, percent: null, note: '' };
  const span = day ? 'day' : range ? 'range' : '';
  if (span) row.span = span;
  if (span && kpi.source === 'manual') return { ...row, targetMonth: row.target, target: null, judged: 'month', state: 'monthly' };
  if (kpi.source === 'manual') {
    const entry = manual.get(kpi.id);
    if (!entry) row.state = 'not_entered';
    else { row.value = entry.value; row.note = entry.note || ''; row.enteredBy = entry.byName || ''; row.enteredAt = entry.at || null; }
  } else {
    const read = reads.get(kpi.measure);
    if (!read || !read.ok) row.state = 'unavailable';
    else if (kpi.unit === 'percent') {
      const within = Array.isArray(read.within) ? read.within : null;
      if (within) { row.timed = true; row.allow = Math.min(Math.max(0, Math.round(Number(kpi.allow) || 0)), within.length - 1, ALLOW.length - 1); row.allowText = ALLOW[row.allow].label; }
      row.num = within ? within[row.allow] : read.num; row.den = read.den; row.value = percentOf(row.num, read.den);
      if (row.value === null) row.state = 'no_work';
    } else row.value = read.value;
  }
  let target = row.target;
  if (day) {
    row.targetMonth = row.target;
    if (row.unit === 'number' && row.target !== null) {
      if (row.better === 'low') { row.judged = 'month'; target = null; }
      else if (!day.open || !(day.openDays > 0)) { row.judged = 'closed'; target = null; }
      else target = row.target / day.openDays;
      row.target = target === null ? null : dayTarget(target);
    }
  } else if (range) {
    row.targetMonth = row.target;
    if (row.unit === 'number' && row.target !== null) {
      target = range.targets.has(kpi.id) ? range.targets.get(kpi.id) : null;
      row.target = target === null ? null : dayTarget(target);
    }
  } else if (row.target !== null && kpi.source !== 'manual' && row.unit === 'number' && row.better === 'high' && share < 1) {
    target = row.target * share; row.targetSoFar = round1(target);
  }
  if (row.scored && row.state === 'ok') {
    row.score = scoreOf({ value: row.value, target, better: row.better });
    row.percent = achievedOf({ value: row.value, target, better: row.better });
  }
  return row;
};

// The whole scorecard of a card. `reads`: Map measure -> { ok, num, den, value }. `manual`: Map kpi id -> { value, note, byName, at }.
// `day`: { openDays, open } scores one day from that day's reads; `range`: { targets } a period of days (see kpiRow).
const buildScore = ({ kras = [], reads = new Map(), manual = new Map(), share = 1, running = false, day = null, range = null }) => {
  const built = kras.map((kra) => {
    const kpis = (kra.kpis || []).filter((k) => k.active !== false).map((k) => kpiRow(k, { reads, manual, share, running, day, range }));
    return { id: kra.id, name: kra.name, weight: kra.weight, kpis, score: weighted(kpis) };
  }).filter((kra) => kra.kpis.length > 0);
  const all = built.flatMap((kra) => kra.kpis).filter((k) => k.scored && !k.judged);
  return { kras: built, score: weighted(built), scoredKpis: all.filter((k) => k.score !== null).length, totalKpis: all.length, noTarget: all.filter((k) => k.target === null).length };
};

// ---- A card sent from the screen, made safe to store ----
const LIMITS = { kras: 15, kpis: 20 };
const numberIn = (value, min, max) => { if (value === '' || value === null || typeof value === 'boolean') return null; const n = Number(value); return Number.isFinite(n) && n >= min && n <= max ? n : null; };
const clean = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
// measures: Map key -> { unit, better, label, how, timed } of the role. Returns { kras } or { error }.
const cleanCard = (input, measures) => {
  if (!Array.isArray(input)) return { error: 'The card could not be read. Reload the page and try again.' };
  if (input.length > LIMITS.kras) return { error: `A role can have up to ${LIMITS.kras} KRAs.` };
  const usedMeasures = new Set(); const usedIds = new Set(); const kras = [];
  const idOf = (given) => { const id = clean(given, 40); const fresh = id && !usedIds.has(id) ? id : newId(); usedIds.add(fresh); return fresh; };
  for (const rawKra of input) {
    const name = clean(rawKra?.name, 80);
    if (name.length < 2) return { error: 'Every KRA needs a name (at least 2 letters).' };
    if (kras.some((k) => k.name.toLowerCase() === name.toLowerCase())) return { error: `Two KRAs have the same name: "${name}".` };
    const weight = numberIn(rawKra.weight ?? 1, 0, 100);
    if (weight === null) return { error: `The weight of "${name}" must be a number from 0 to 100.` };
    const list = Array.isArray(rawKra.kpis) ? rawKra.kpis : [];
    if (list.length > LIMITS.kpis) return { error: `A KRA can have up to ${LIMITS.kpis} KPIs ("${name}").` };
    const kpis = [];
    for (const raw of list) {
      const source = raw?.source === 'manual' ? 'manual' : 'auto';
      const measure = source === 'auto' ? measures.get(clean(raw?.measure, 60)) : null;
      if (source === 'auto' && !measure) return { error: `"${clean(raw?.name, 120) || 'A KPI'}" is counted by the CRM, but its measure was not found. Remove it and add it again.` };
      if (measure) { if (usedMeasures.has(measure.key)) return { error: `"${measure.label}" is on this card twice. Keep it once.` }; usedMeasures.add(measure.key); }
      const kpiName = clean(raw.name, 120) || (measure ? measure.label : '');
      if (kpiName.length < 2) return { error: `Every KPI needs a name ("${name}").` };
      const unit = measure ? measure.unit : raw.unit === 'percent' ? 'percent' : 'number';
      const blank = raw.target === null || raw.target === undefined || raw.target === '';
      const target = blank ? null : numberIn(raw.target, 0, unit === 'percent' ? 100 : 1000000);
      if (!blank && target === null) return { error: unit === 'percent' ? `The target of "${kpiName}" must be from 0 to 100 (it is a percent).` : `The target of "${kpiName}" must be a number, 0 or more.` };
      const kpiWeight = numberIn(raw.weight ?? 1, 0, 100);
      if (kpiWeight === null) return { error: `The weight of "${kpiName}" must be a number from 0 to 100.` };
      const allow = measure?.timed ? numberIn(raw.allow ?? 0, 0, ALLOW.length - 1) : null;
      if (measure?.timed && (allow === null || !Number.isInteger(allow))) return { error: `Choose the time allowed for "${kpiName}".` };
      kpis.push({
        id: idOf(raw.id), name: kpiName, how: measure ? measure.how : clean(raw.how, 300), source, measure: measure ? measure.key : '', unit,
        better: measure ? measure.better : raw.better === 'low' ? 'low' : 'high', target, weight: kpiWeight, scored: raw.scored !== false, active: raw.active !== false, ...(measure?.timed ? { allow } : {}),
      });
    }
    kras.push({ id: idOf(rawKra.id), name, weight, kpis });
  }
  return { kras };
};

// What changed between two cards, in words (for the card's log).
const cardChanges = (before = [], after = []) => {
  const lines = [];
  const allowed = (k) => (ALLOW[k.allow || 0]?.label || '').toLowerCase();
  const flat = (kras) => new Map(kras.flatMap((kra) => kra.kpis.map((k) => [k.id, { ...k, kra: kra.name }])));
  const old = flat(before); const now = flat(after);
  const oldKras = new Map(before.map((k) => [k.id, k])); const newKras = new Map(after.map((k) => [k.id, k]));
  const show = (v) => (v === null || v === undefined ? 'not set' : String(v));
  for (const [id, kra] of newKras) {
    const was = oldKras.get(id);
    if (!was) lines.push(`KRA added: ${kra.name}`);
    else { if (was.name !== kra.name) lines.push(`KRA renamed: ${was.name} → ${kra.name}`); if (was.weight !== kra.weight) lines.push(`Weight of KRA ${kra.name}: ${was.weight} → ${kra.weight}`); }
  }
  for (const [id, kra] of oldKras) if (!newKras.has(id)) lines.push(`KRA removed: ${kra.name}`);
  for (const [id, k] of now) {
    const was = old.get(id);
    if (!was) { lines.push(`KPI added: ${k.name} (${k.kra})`); continue; }
    if (was.name !== k.name) lines.push(`KPI renamed: ${was.name} → ${k.name}`);
    if ((was.target ?? null) !== (k.target ?? null)) lines.push(`Target of ${k.name}: ${show(was.target)} → ${show(k.target)}`);
    if (was.weight !== k.weight) lines.push(`Weight of ${k.name}: ${was.weight} → ${k.weight}`);
    if ((was.allow || 0) !== (k.allow || 0)) lines.push(`Time allowed for ${k.name}: ${allowed(was)} → ${allowed(k)}`);
    if ((was.scored !== false) !== (k.scored !== false)) lines.push(`${k.name}: ${k.scored !== false ? 'now scored' : 'now only shown'}`);
    if ((was.active !== false) !== (k.active !== false)) lines.push(`${k.name}: switched ${k.active !== false ? 'on' : 'off'}`);
    if (was.kra !== k.kra && before.some((kra) => kra.name === was.kra) && after.some((kra) => kra.name === was.kra)) lines.push(`${k.name}: moved to ${k.kra}`);
  }
  for (const [id, k] of old) if (!now.has(id)) lines.push(`KPI removed: ${k.name}`);
  return lines;
};

module.exports = { isMonth, daysOfMonth, addMonths, openDays, round1, percentOf, newId, scoreOf, achievedOf, weighted, kpiRow, buildScore, cleanCard, cardChanges, LIMITS, ALLOW };
