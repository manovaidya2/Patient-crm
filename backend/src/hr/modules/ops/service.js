// Shared work of the ops module: its settings, the libraries copied in on first use, the HR team's logins, what the
// system can see by itself (auto checks) and the day-by-day evidence the checklist and the scorecard count.
const crypto = require('crypto');
const User = require('../../../models/User');
const HrCandidate = require('../../models/HrCandidate');
const { HR_ROLES, HR_ROLE_LIST, CLOSED_STAGES } = require('../../constants');
const { today: todayOf, addDays } = require('../../utils/dates');
const { TASK_LIBRARY, KRA_LIBRARY } = require('./library');
const { HrOpsTask, HrOpsTick, HrOpsEod, HrOpsConfig } = require('./models/tasks');
const { HrRound, HrPing } = require('./models/rounds');
const { HrKra, HrKpi } = require('./models/scorecard');
const R = require('./rules');

// ---- settings of this module ----
const loadConfig = async () => {
  let doc = await HrOpsConfig.findOne({ key: 'main' }).lean();
  if (!doc || !doc.secret) {
    doc = await HrOpsConfig.findOneAndUpdate(
      { key: 'main' },
      { $setOnInsert: { key: 'main' }, ...(doc?.secret ? {} : { $set: { secret: crypto.randomBytes(16).toString('hex') } }) },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    ).lean();
  }
  return doc;
};
const viewConfig = (doc) => ({ verifyPct: doc.verifyPct ?? 20, callTarget: doc.callTarget ?? 20, wChecklist: doc.wChecklist ?? 40, wKpi: doc.wKpi ?? 60, scoreFrom: doc.scoreFrom || '' });

// ---- libraries, copied in once (each seeded row by its key, so nothing is copied twice) ----
let tasksReady = false;
const ensureTasks = async () => {
  if (tasksReady) return;
  await HrOpsTask.bulkWrite(TASK_LIBRARY.map(({ key, ...task }) => ({ updateOne: { filter: { key }, update: { $setOnInsert: { key, ...task, createdByName: 'Starter list' } }, upsert: true } })), { ordered: false });
  tasksReady = true;
};
let libraryReady = false;
const ensureScorecardLibrary = async () => {
  if (libraryReady) return;
  for (const [index, kra] of KRA_LIBRARY.entries()) {
    const saved = await HrKra.findOneAndUpdate({ key: kra.key }, { $setOnInsert: { key: kra.key, level: kra.level, name: kra.name, weight: kra.weight, order: index } }, { new: true, upsert: true });
    await HrKpi.bulkWrite(kra.kpis.map(({ key, ...kpi }, order) => ({ updateOne: { filter: { key }, update: { $setOnInsert: { key, kra: saved._id, ...kpi, order } }, upsert: true } })), { ordered: false });
  }
  libraryReady = true;
};

// ---- the HR team ----
const levelOfRole = (role) => (role === HR_ROLES.ADMIN ? 'admin' : role === HR_ROLES.STAFF ? 'staff' : '');
const hrLogins = async ({ activeOnly = true } = {}) => {
  const users = await User.find({ role: { $in: HR_ROLE_LIST }, ...(activeOnly ? { isActive: true } : {}) }).select('name email role isActive').sort({ name: 1 }).lean();
  return users.map((u) => ({ id: String(u._id), name: u.name, role: u.role, level: levelOfRole(u.role), isActive: u.isActive !== false }));
};
const tasksFor = async (level) => {
  await ensureTasks();
  return level ? HrOpsTask.find({ forLevel: level, active: true }).sort({ order: 1, createdAt: 1 }).lean() : [];
};

// ---- other modules ----
// A module's summary.js may export kpiSources[key]({ from, to, userId, userName, settings }) -> number | null and
// autoChecks[key]({ day, settings }) -> boolean | null; else external.js reads that module's records itself.
const external = require('./external');
const fromModule = (name, group, key) => { try { return require(`../${name}/summary`)[group]?.[key] || null; } catch { return null; } };
const AUTO_FROM = { att: 'attendance', leave: 'attendance' };
const externalAutoCheck = (key) => (AUTO_FROM[key] ? fromModule(AUTO_FROM[key], 'autoChecks', key) || external.autoChecks[key] || null : null);
const externalKpi = (moduleName, key) => fromModule(moduleName, 'kpiSources', key) || external.kpiSources[key] || null;

// ---- day-by-day evidence ----
const callsByDay = async (userId, from, to) => {
  const candidates = await HrCandidate.find({ 'calls.by': userId }).select('calls').lean();
  const counts = {};
  for (const c of candidates) {
    for (const call of c.calls || []) {
      if (String(call.by) !== String(userId)) continue;
      const day = call.date || todayOf(new Date(call.at));
      if (day >= from && day <= to) counts[day] = (counts[day] || 0) + 1;
    }
  }
  return counts;
};
const followUpsClear = async (day) => !(await HrCandidate.exists({ stage: { $nin: [...CLOSED_STAGES, 'Hold'] }, nextFollowUp: { $gt: '', $lt: day } }));
const roundMinutesByDay = async (from, to) => {
  const rounds = await HrRound.find({ status: 'saved', day: { $gte: from, $lte: to } }).select('day savedMinute').lean();
  const map = {};
  rounds.forEach((r) => { (map[r.day] = map[r.day] || []).push(r.savedMinute); });
  return map;
};
const pingSlotsByDay = async (from, to) => {
  const pings = await HrPing.find({ day: { $gte: from, $lte: to } }).select('day slot answeredMinute').lean();
  const map = {};
  pings.forEach((p) => { (map[p.day] = map[p.day] || {})[p.slot] = p.answeredMinute; });
  return map;
};

// The rounds of one day: the slot states and the count. `nowMin` only for today.
const roundsOfDay = (day, settings, minutes = [], nowMin = null) => {
  const slots = R.slotStates(R.roundSlots(settings), minutes, nowMin);
  const done = slots.filter((s) => s.state === 'done').length;
  const missed = slots.filter((s) => s.state === 'missed').length;
  return { slots, done, missed, total: slots.length, target: R.roundsTarget(slots.length), closed: !slots.some((s) => s.state === 'later' || s.state === 'due') };
};
// The surprise checks of one day: [{ slot, minute, time, state, answeredMinute }].
const pingsOfDay = (day, settings, secret, answered = {}, nowMin = null) => {
  if (!R.isWorkingDay(day, settings)) return [];
  return R.pingTimes(day, secret).map((minute, slot) => ({ slot, minute, time: R.clockText(minute), answeredMinute: answered[slot] ?? null, state: R.pingState(minute, answered[slot] ?? null, nowMin) }));
};

// Everything needed to know which tasks are done for one person over a range.
const evidenceFor = async ({ userId, from, to, settings, config, now = todayOf(), nowMin = R.minutesNow() }) => {
  const [ticks, eods, calls, rounds, pings] = await Promise.all([
    HrOpsTick.find({ user: userId, day: { $gte: R.monthStart(addDays(from, -7)), $lte: to } }).select('task period verdict undone').lean(),
    HrOpsEod.find({ user: userId, day: { $gte: from, $lte: to } }).select('day').lean(),
    callsByDay(userId, from, to),
    roundMinutesByDay(from, to),
    pingSlotsByDay(from, to),
  ]);
  const ticked = new Set(ticks.filter((t) => !t.undone && t.verdict !== 'fail').map((t) => `${t.task}|${t.period}`));
  const eodDays = new Set(eods.map((e) => e.day));
  // System tasks whose test can be worked out for any past day.
  const systemDone = (auto, day) => {
    const isToday = day === now;
    if (auto === 'eod') return eodDays.has(day);
    if (auto === 'calls') return (calls[day] || 0) >= config.callTarget;
    if (auto === 'rounds') { const r = roundsOfDay(day, settings, rounds[day], isToday ? nowMin : null); return r.closed && r.done >= r.target; }
    if (auto === 'pings') { const p = pingsOfDay(day, settings, config.secret, pings[day], isToday ? nowMin : null); return p.length > 0 && p.every((x) => x.state === 'answered'); }
    return false;
  };
  const isDone = (task, period) => ticked.has(`${task._id}|${period}`) || (task.freq === 'd' && ['eod', 'calls', 'rounds', 'pings'].includes(task.auto) && systemDone(task.auto, period));
  return { isDone, eodDays, calls, rounds, pings };
};

// Whether an auto task's test is true today (null = its source is not connected, so it is ticked by hand).
const autoCheckToday = async (auto, { userId, settings, config, day, nowMin, evidence }) => {
  if (['eod', 'calls', 'rounds', 'pings'].includes(auto)) return evidence.isDone({ _id: null, auto, freq: 'd' }, day);
  if (auto === 'fu') return followUpsClear(day);
  const check = externalAutoCheck(auto);
  if (!check) return null;
  try { const value = await check({ day, settings, userId }); return value === null || value === undefined ? null : Boolean(value); } catch { return null; }
};

module.exports = {
  loadConfig, viewConfig, ensureTasks, ensureScorecardLibrary, levelOfRole, hrLogins, tasksFor,
  externalAutoCheck, externalKpi, callsByDay, followUpsClear, roundMinutesByDay, pingSlotsByDay, roundsOfDay, pingsOfDay,
  evidenceFor, autoCheckToday,
};
