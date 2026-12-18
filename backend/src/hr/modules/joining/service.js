// The joining module's shared reads: the library, the people, and the performance scores (used by the pages, the
// summary for the shared HR pages, and the approvals).
const HrJoiningLibrary = require('./models/HrJoiningLibrary');
const HrKpiEntry = require('./models/HrKpiEntry');
const HrFeedback = require('./models/HrFeedback');
const HrPip = require('./models/HrPip');
const HrIncrement = require('./models/HrIncrement');
const D = require('./defaults');
const { monthRange, shiftMonth, monthsBetween, performanceScore, growthRecommendation } = require('./rules');
const { loadPeople } = require('../../services/people');
const { addDays } = require('../../utils/dates');
const input = require('../../utils/input');
const { ROLE_FAMILY_KEYS } = require('../../constants');

const newKey = (prefix, i = 0) => `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}${i}`;

const defaultLibrary = () => ({
  onbItems: D.ONB_ITEMS.map(([phase, task, owner], i) => ({ key: `onb_${i + 1}`, phase, task, owner })),
  trpCrit: D.TRP_CRIT.map(([name, weight, critical], i) => ({ key: `trp_${i + 1}`, name, weight, critical })),
  trpNot: [...D.TRP_NOT],
  skills: [...D.SKILLS],
  kpis: D.KPI0.map(([family, name, kind, target, unit, per], i) => ({ key: `kpi_${i + 1}`, family, name, kind, target, unit, per, better: D.LOWER_IS_BETTER.test(name) ? 'lower' : 'higher', weight: 1 })),
});

// The library, made from the defaults the first time it is needed.
const loadLibrary = async () => {
  const found = await HrJoiningLibrary.findOne({ key: 'main' }).lean();
  if (found) return found;
  try {
    return (await HrJoiningLibrary.create({ key: 'main', ...defaultLibrary() })).toObject();
  } catch (error) {
    if (error?.code === 11000) return HrJoiningLibrary.findOne({ key: 'main' }).lean();
    throw error;
  }
};

// Reads one edited list of the library. Returns { value } or { error }. `current`: the saved list (keys are kept).
const readLibraryPart = (part, list, current = []) => {
  if (!Array.isArray(list)) return { error: 'Send the list' };
  const keep = (key) => (key && current.some((row) => row.key === key) ? key : '');
  if (part === 'onbItems') {
    if (!list.length) return { error: 'Keep at least one checklist item' };
    if (list.length > 60) return { error: 'That is too many items (60 at most)' };
    const value = [];
    for (const [i, row] of list.entries()) {
      const task = input.text(row?.task, 200);
      if (!task) return { error: `Item ${i + 1}: write the task` };
      value.push({ key: keep(row.key) || newKey('onb', i), phase: input.text(row.phase, 40) || 'Other', task, owner: row.owner === 'mgr' ? 'mgr' : 'hr' });
    }
    return { value };
  }
  if (part === 'trpCrit') {
    if (!list.length) return { error: 'Keep at least one criterion' };
    if (list.length > 20) return { error: 'That is too many criteria (20 at most)' };
    const value = [];
    for (const [i, row] of list.entries()) {
      const name = input.text(row?.name, 120);
      const weight = Number(row?.weight);
      if (!name) return { error: `Criterion ${i + 1}: write its name` };
      if (!(weight >= 0.5 && weight <= 10)) return { error: `${name}: the weight is a number from 0.5 to 10` };
      value.push({ key: keep(row.key) || newKey('trp', i), name, weight, critical: row.critical === true || row.critical === 'true' });
    }
    return { value };
  }
  if (part === 'trpNot' || part === 'skills') {
    const seen = new Set();
    const value = list.map((row) => input.text(row, 200)).filter((row) => row && !seen.has(row.toLowerCase()) && seen.add(row.toLowerCase()));
    if (part === 'skills' && !value.length) return { error: 'Keep at least one skill' };
    if (value.length > 30) return { error: 'That is too many lines (30 at most)' };
    return { value };
  }
  if (part === 'kpis') {
    if (list.length > 200) return { error: 'That is too many KPIs (200 at most)' };
    const value = [];
    for (const [i, row] of list.entries()) {
      const name = input.text(row?.name, 120);
      const target = Number(row?.target);
      const weight = row?.weight === '' || row?.weight === undefined ? 1 : Number(row.weight);
      if (!name) return { error: `KPI ${i + 1}: write its name` };
      if (!ROLE_FAMILY_KEYS.includes(row?.family)) return { error: `${name}: choose the role family` };
      if (!Number.isFinite(target) || target < 0) return { error: `${name}: the target is a number, 0 or more` };
      if (!(weight >= 0 && weight <= 10)) return { error: `${name}: the weight is a number from 0 to 10` };
      value.push({
        key: keep(row.key) || newKey('kpi', i), family: row.family, name, kind: row.kind === 'sum' ? 'sum' : 'avg', target,
        unit: input.text(row.unit, 20), per: ['d', 'w', 'm'].includes(row.per) ? row.per : 'm', better: row.better === 'lower' ? 'lower' : 'higher', weight,
      });
    }
    return { value };
  }
  return { error: 'Unknown list' };
};

// People by their HR record id (only people HR has a record for can have joining data).
const peopleIndex = async (settings) => {
  const all = await loadPeople(settings);
  const byProfile = new Map(all.filter((p) => p.profileId).map((p) => [p.profileId, p]));
  return { all, byProfile };
};
const brief = (person) => (person ? {
  id: person.id, profileId: person.profileId, name: person.name, code: person.code, department: person.department, designation: person.designation,
  roleFamily: person.roleFamily, roleFamilyName: person.roleFamilyName, status: person.status, joiningDate: person.joiningDate, hasLogin: person.hasLogin, loginActive: person.loginActive,
} : null);

// Joiners: on probation, or joined in the last 30 days (or joining in the next 30), with an HR record.
const isJoiner = (person, today) => Boolean(person.profileId) && !person.excluded && person.status !== 'exited'
  && (person.status === 'probation' || (person.joiningDate && person.joiningDate >= addDays(today, -30) && person.joiningDate <= addDays(today, 30)));

// The attendance figure of a month from the attendance module, if it gives one (else left out of the score).
const attendanceOf = async (profileId, month) => {
  try {
    const value = await require('../attendance/service').attendancePercent(profileId, month);
    return value === undefined ? null : value;
  } catch { return null; }
};

// Scores of these people for these months: Map profileId -> { [month]: score }.
const scoresFor = async (people, months, lib, settings) => {
  const ids = people.map((p) => p.profileId).filter(Boolean);
  if (!ids.length || !months.length) return new Map();
  const sorted = [...months].sort();
  const from = monthRange(sorted[0]).from;
  const to = monthRange(sorted[sorted.length - 1]).to;
  const [entries, feedback] = await Promise.all([
    HrKpiEntry.find({ employee: { $in: ids }, date: { $gte: from, $lte: to } }).select('employee kpiKey date value').lean(),
    HrFeedback.find({ employee: { $in: ids }, date: { $gte: addDays(from, -90), $lte: to } }).select('employee date rating').lean(),
  ]);
  const weights = { wKpi: settings.wKpi, wAttendance: settings.wAttendance, wFeedback: settings.wFeedback };
  const result = new Map();
  await Promise.all(people.filter((p) => p.profileId).map(async (person) => {
    const kpis = lib.kpis.filter((k) => k.family === person.roleFamily);
    const mine = entries.filter((e) => String(e.employee) === person.profileId);
    const fbs = feedback.filter((f) => String(f.employee) === person.profileId);
    const byMonth = {};
    await Promise.all(months.map(async (month) => {
      const range = monthRange(month);
      byMonth[month] = performanceScore({
        kpis, entries: mine.filter((e) => e.date >= range.from && e.date <= range.to), days: range.n, weights,
        attendance: await attendanceOf(person.profileId, month),
        feedbackRatings: fbs.filter((f) => f.date > addDays(range.to, -90) && f.date <= range.to).map((f) => f.rating),
      });
    }));
    result.set(person.profileId, byMonth);
  }));
  return result;
};

// Growth view of these people for the month: Map profileId -> { recommendation, monthScores, monthsSinceChange, lastChange }.
const growthFor = async (people, month, lib, settings, today) => {
  const months = [month, shiftMonth(month, -1), shiftMonth(month, -2)];
  const ids = people.map((p) => p.profileId).filter(Boolean);
  const [scores, pips, increments] = await Promise.all([
    scoresFor(people, months, lib, settings),
    HrPip.find({ employee: { $in: ids }, status: { $in: ['Active', 'Extended'] } }).select('employee').lean(),
    HrIncrement.find({ employee: { $in: ids }, status: 'Approved' }).select('employee effectiveFrom').sort({ effectiveFrom: -1 }).lean(),
  ]);
  const pipOpen = new Set(pips.map((p) => String(p.employee)));
  const result = new Map();
  people.filter((p) => p.profileId).forEach((person) => {
    const lastIncrement = increments.find((i) => String(i.employee) === person.profileId);
    const lastChange = lastIncrement?.effectiveFrom || person.joiningDate || '';
    const monthsSinceChange = monthsBetween(lastChange, today);
    const monthScores = months.map((m) => scores.get(person.profileId)?.[m]?.overall ?? null);
    result.set(person.profileId, {
      monthScores, monthsSinceChange, lastChange, lastChangeIsIncrement: Boolean(lastIncrement), current: scores.get(person.profileId)?.[month] || null,
      recommendation: growthRecommendation({ pipOpen: pipOpen.has(person.profileId), monthScores, monthsSinceChange, incrementMonths: settings.incrementMonths, minTenureMonths: settings.minTenureMonths }),
    });
  });
  return result;
};

module.exports = { defaultLibrary, loadLibrary, readLibraryPart, peopleIndex, brief, isJoiner, attendanceOf, scoresFor, growthFor };
