// Readings the scorecard and My Day take from the other HR modules (their models and summaries), so the ops module
// can count work done there. Each returns null when there is nothing to count; a failure is treated the same way.
const mongoose = require('mongoose');
const { today: todayOf, addDays } = require('../../utils/dates');
const { workingPeople } = require('../../services/people');
const R = require('./rules');

const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : null);
// A model another module registers (loaded through its folder the first time).
const modelOf = (name, file) => {
  if (mongoose.models[name]) return mongoose.models[name];
  try { const loaded = require(file); return mongoose.models[name] || loaded[name] || loaded; } catch { return null; }
};
const dayStart = (day) => new Date(`${day}T00:00:00+05:30`);
const dayEnd = (day) => new Date(`${day}T23:59:59.999+05:30`);

// ---- auto checks of My Day (true / false; null = cannot be told) ----
const autoChecks = {
  // At least 90% of the people expected today are in the attendance register.
  att: async ({ day, settings }) => {
    if (day !== todayOf()) return null;
    const summary = require('../attendance/summary');
    const counts = await summary.journey({ today: day, settings });
    if (!counts || !Number.isFinite(counts.expectedToday)) return null;
    return counts.expectedToday === 0 || counts.markedToday / counts.expectedToday >= 0.9;
  },
  leave: async () => {
    const HrLeave = modelOf('HrLeave', '../attendance/models/HrLeave');
    if (!HrLeave) return null;
    return !(await HrLeave.exists({ status: 'Pending' }));
  },
};

// ---- automatic KPIs: ({ from, to, userId, userName, settings }) -> number | null ----
const kpiSources = {
  // Interviews this person scheduled in the period.
  h_sched: async ({ from, to, userName }) => {
    const HrInterview = modelOf('HrInterview', '../interviews/models/HrInterview');
    if (!HrInterview) return null;
    return HrInterview.countDocuments({ createdByName: userName, createdAt: { $gte: dayStart(from), $lte: dayEnd(to) } });
  },
  // Of the interviews done in the period, the share with a saved scorecard.
  h_ivdone: async ({ from, to }) => {
    const HrInterview = modelOf('HrInterview', '../interviews/models/HrInterview');
    if (!HrInterview) return null;
    const done = await HrInterview.find({ status: 'Done', date: { $gte: from, $lte: to } }).select('scorecard').lean();
    return pct(done.filter((i) => i.scorecard).length, done.length);
  },
  // TRP decisions taken in the period that were "Select".
  h_trp: async ({ from, to }) => {
    const HrTrp = modelOf('HrTrp', '../joining/models/HrTrp');
    if (!HrTrp) return null;
    const decided = await HrTrp.find({ decision: { $in: ['Select', 'Extend', 'Not selected'] }, updatedAt: { $gte: dayStart(from), $lte: dayEnd(to) } }).select('decision').lean();
    return pct(decided.filter((t) => t.decision === 'Select').length, decided.length);
  },
  // Working days on which at least 80% of the working people were marked in the register.
  h_att: async ({ from, to, settings }) => {
    const HrAttendance = modelOf('HrAttendance', '../attendance/models/HrAttendance');
    if (!HrAttendance) return null;
    const now = todayOf();
    const days = R.daysIn(from, to < now ? to : now).filter((d) => R.isWorkingDay(d, settings));
    if (!days.length) return null;
    const expected = (await workingPeople(settings)).length;
    if (!expected) return null;
    const marks = await HrAttendance.aggregate([{ $match: { date: { $in: days } } }, { $group: { _id: '$date', people: { $addToSet: '$employee' } } }]);
    const marked = new Map(marks.map((m) => [m._id, m.people.length]));
    return pct(days.filter((d) => (marked.get(d) || 0) / expected >= 0.8).length, days.length);
  },
  // Of the last 3 months whose deadline (the 7th of the next month) has passed: payroll approved on time.
  h_pay: async ({ to }) => {
    const HrPayRun = modelOf('HrPayRun', '../attendance/models/HrPayRun');
    if (!HrPayRun) return null;
    const months = [];
    for (let back = 1; months.length < 3 && back <= 4; back += 1) {
      const month = addDays(`${to.slice(0, 7)}-01`, -1 - (back - 1) * 28).slice(0, 7);
      const deadline = `${addDays(`${month}-28`, 7).slice(0, 7)}-07`;
      if (deadline <= to && !months.some((m) => m.month === month)) months.push({ month, deadline });
    }
    if (!months.length) return null;
    const runs = await HrPayRun.find({ month: { $in: months.map((m) => m.month) } }).select('month status updatedAt').lean();
    const onTime = months.filter(({ month, deadline }) => {
      const run = runs.find((r) => r.month === month);
      return run && ['Approved', 'Paid'].includes(run.status) && todayOf(new Date(run.updatedAt)) <= deadline;
    });
    return pct(onTime.length, months.length);
  },
  // Grievances closed in the period by their resolve-by date.
  h_grv: async ({ from, to }) => {
    const HrGrievance = modelOf('HrGrievance', '../policy/models/index');
    if (!HrGrievance) return null;
    const closed = await HrGrievance.find({ closedAt: { $gte: dayStart(from), $lte: dayEnd(to) } }).select('closedAt resolveBy').lean();
    return pct(closed.filter((g) => !g.resolveBy || todayOf(new Date(g.closedAt)) <= g.resolveBy).length, closed.length);
  },
  // Working people who accepted the current version of every active policy.
  h_ack: async ({ settings }) => {
    const HrPolicy = modelOf('HrPolicy', '../policy/models/index');
    const HrPolicyAck = modelOf('HrPolicyAck', '../policy/models/index');
    if (!HrPolicy || !HrPolicyAck) return null;
    const policies = await HrPolicy.find({ isActive: true }).select('version').lean();
    const people = (await workingPeople(settings)).filter((p) => p.profileId);
    const total = policies.length * people.length;
    if (!total) return null;
    const acks = await HrPolicyAck.find({ policy: { $in: policies.map((p) => p._id) }, employee: { $in: people.map((p) => p.profileId) } }).select('policy employee version').lean();
    const current = new Map(policies.map((p) => [String(p._id), p.version]));
    const done = new Set(acks.filter((a) => current.get(String(a.policy)) === a.version).map((a) => `${a.policy}|${a.employee}`));
    return pct(done.size, total);
  },
};

module.exports = { autoChecks, kpiSources };
