// What the attendance module tells the shared HR pages (HR Dashboard, Owner Control Room, journey bars, Employee 360°).
// Nothing here throws for missing data: zeros and empty lists instead.
const HrLeave = require('./models/HrLeave');
const HrPayRun = require('./models/HrPayRun');
const { loadSettings, loadPeople } = require('../../services/people');
const { today: todayOf } = require('../../utils/dates');
const R = require('./rules');
const S = require('./service');

// Who should be marked today (not off, not on a holiday) and how many are marked.
const todayRegister = async (settings, today) => {
  const people = S.peopleBetween(await loadPeople(settings), today, today);
  const holidays = S.holidaySet(settings);
  const expected = people.filter((p) => !R.autoCode(today, { holidays, weeklyOff: S.weeklyOffOf(p, settings) }));
  const marks = await S.marksFor(expected.map((p) => p.profileId).filter(Boolean), today, today);
  const markOf = (p) => (p.profileId ? marks.get(p.profileId)?.get(today) : null);
  const codes = expected.map((p) => markOf(p)).filter(Boolean);
  const count = (test) => codes.filter(test).length;
  return {
    expected: expected.length, marked: codes.length, present: count((m) => ['P', 'L', 'H'].includes(m.code)),
    onTime: count((m) => m.code === 'P'), shortLeave: count((m) => m.code === 'L'), halfDay: count((m) => m.code === 'H'), absent: count((m) => m.code === 'A'),
    onLeave: count((m) => ['V', 'U'].includes(m.code)), notMarked: expected.length - codes.length,
    stillWorking: count((m) => m.inTime && !m.outTime && ['P', 'L', 'H'].includes(m.code)), byHand: count((m) => Boolean(m.regularised)),
  };
};
// The register of one day in numbers: { expected, marked, present, onTime, shortLeave, halfDay, absent, onLeave, notMarked, stillWorking, byHand }.
const dayRegister = async ({ day = todayOf(), settings } = {}) => todayRegister(settings || await loadSettings(), day);

// journey keys: markedToday, expectedToday, leaveWaiting, payrollMonth, payrollStatus
const journey = async ({ today = todayOf(), settings } = {}) => {
  const s = settings || await loadSettings();
  const month = today.slice(0, 7);
  const [register, leaveWaiting, run] = await Promise.all([todayRegister(s, today), HrLeave.countDocuments({ status: 'Pending' }), HrPayRun.findOne({ month }).select('status').lean()]);
  return { markedToday: register.marked, expectedToday: register.expected, leaveWaiting, payrollMonth: R.monthLabel(month), payrollStatus: run?.status || 'Not started' };
};

// Pay runs verified and waiting for the HR Admin / Super Admin.
const approvals = async ({ settings } = {}) => {
  const runs = await HrPayRun.find({ status: 'Verified' }).sort({ month: 1 }).lean();
  const s = settings || await loadSettings();
  const out = [];
  for (const run of runs) {
    const { totals } = await S.computePayroll(run.month, s);
    const verified = [...(run.history || [])].reverse().find((h) => h.to === 'Verified');
    out.push({
      kind: 'payroll', id: run.month, title: `Payroll ${R.monthLabel(run.month)}`,
      detail: `Net ₹${Number(totals.net || 0).toLocaleString('en-IN')} for ${totals.people} people${verified ? `, verified by ${verified.byName}` : ''}`,
      link: `/admin/hr/payroll?month=${run.month}`, approvePath: `/hr/attendance/payroll/${run.month}/approve`, rejectPath: `/hr/attendance/payroll/${run.month}/reject`, rejectLabel: 'Send back for changes',
    });
  }
  return out;
};

// Leave waiting, today's register not complete, payroll near month end.
const inbox = async ({ today = todayOf(), settings } = {}) => {
  const s = settings || await loadSettings();
  const items = [];
  const [pending, register, run] = await Promise.all([HrLeave.countDocuments({ status: 'Pending' }), todayRegister(s, today), HrPayRun.findOne({ month: today.slice(0, 7) }).select('status').lean()]);
  if (pending) items.push({ tone: 'warn', text: `${pending} leave request${pending === 1 ? '' : 's'} waiting for a decision`, link: '/admin/hr/attendance?tab=leave' });
  if (register.expected > register.marked) items.push({ tone: 'warn', text: `Attendance: ${register.expected - register.marked} of ${register.expected} not marked today`, link: '/admin/hr/attendance?tab=today' });
  if (Number(today.slice(8)) >= 25 && !R.FROZEN_STATUSES.includes(run?.status)) items.push({ tone: 'warn', text: `Payroll ${R.monthLabel(today.slice(0, 7))} is ${run?.status ? run.status.toLowerCase() : 'not started'}`, link: '/admin/hr/payroll' });
  return items;
};

// Today on the Control Room: who is present (Present, Late or Half day) and the month's projected net pay.
const today = async ({ today: day = todayOf(), settings } = {}) => {
  const s = settings || await loadSettings();
  const [register, payroll] = await Promise.all([todayRegister(s, day), S.computePayroll(day.slice(0, 7), s).catch(() => null)]);
  return { presentToday: register.present, payrollNet: payroll ? payroll.totals.net : null };
};

// Analytics: the month's payroll cost, once its pay run is approved or paid (else null).
const analytics = async ({ today: day = todayOf() } = {}) => {
  const run = await HrPayRun.findOne({ month: day.slice(0, 7), status: { $in: R.FROZEN_STATUSES } }).select('totals lines').lean();
  return { payrollCost: run ? Number(run.totals?.net ?? S.totalsOf(run.lines || []).net) : null };
};

const money = (value) => `₹${Number(value || 0).toLocaleString('en-IN')}`;
// This month's attendance, leave balance and requests, and the last payslips of one person (HR record id).
const forEmployee = async (profileId) => {
  const today = todayOf();
  const month = today.slice(0, 7);
  const settings = await loadSettings();
  const summary = await S.monthSummary(profileId, month);
  const people = await loadPeople(settings);
  const person = people.find((p) => p.profileId === String(profileId));
  const sections = [];
  if (summary) {
    const c = summary.counts;
    sections.push({ key: 'attendance', title: `Attendance, ${R.monthLabel(month)}`, link: `/admin/hr/attendance?tab=month&month=${month}`, rows: [
      { label: 'Attendance', value: summary.attPct === null ? 'Nothing marked yet' : `${summary.attPct}%`, tone: summary.attPct !== null && summary.attPct < 85 ? 'warn' : '' },
      { label: 'Present / Short leave / Half day', value: `${c.P} / ${c.L} / ${c.H}`, sub: summary.lateHalf ? `${summary.lateHalf} day lost to late marks` : '' },
      { label: 'Absent', value: String(c.A), tone: c.A ? 'bad' : '' },
      { label: 'Leave (paid / unpaid)', value: `${c.V} / ${c.U}` },
      { label: 'Paid days so far', value: String(summary.paid), sub: summary.unmarked ? `${summary.unmarked} day(s) not marked` : '' },
    ] });
  }
  if (person) {
    const year = today.slice(0, 4);
    const use = (await S.leaveUse([profileId], year)).get(String(profileId));
    const balances = S.balancesOf(person, settings, use, year, month);
    const recent = await HrLeave.find({ employee: profileId }).sort({ from: -1 }).limit(5).lean();
    sections.push({ key: 'leave', title: `Leave ${year}`, link: '/admin/hr/attendance?tab=balance', rows: [
      ...balances.map((b) => ({ label: `${b.name} (${b.code})`, value: b.left === null ? `${b.used} used` : `${b.left} left`, sub: b.left === null ? '' : `${b.accrued} earned, ${b.used} used${b.pending ? `, ${b.pending} waiting` : ''}`, tone: b.left !== null && b.left < 0 ? 'bad' : '' })),
      ...recent.map((l) => ({ label: `${l.type} ${l.from}${l.to !== l.from ? ` to ${l.to}` : ''}`, value: l.status, sub: `${l.days} day${l.days === 1 ? '' : 's'}${l.reason ? ` · ${l.reason}` : ''}`, tone: l.status === 'Pending' ? 'warn' : l.status === 'Rejected' ? 'bad' : '' })),
    ] });
  }
  const runs = await HrPayRun.find({ status: { $in: R.FROZEN_STATUSES }, 'lines.profileId': String(profileId) }).sort({ month: -1 }).limit(3).lean();
  if (runs.length) {
    sections.push({ key: 'payslips', title: 'Last payslips', link: '/admin/hr/payroll', rows: runs.map((run) => {
      const line = run.lines.find((l) => l.profileId === String(profileId));
      return { label: R.monthLabel(run.month), value: money(line.net), sub: `${line.attendance?.paid ?? ''} paid days · earned ${money(line.earned)} · ${run.status}` };
    }) });
  }
  return { sections };
};

// Sidebar counts of the HR login: leave requests waiting for a decision.
const navCounts = async () => ({ attendance: await HrLeave.countDocuments({ status: 'Pending' }) });

// What came back to HR from the HR Admin: a verified payroll sent back to draft (until HR verifies it again).
const returned = async () => {
  const drafts = await HrPayRun.find({ status: 'Draft', 'history.0': { $exists: true } }).select('month history').lean();
  return drafts.map((run) => ({ run, last: run.history[run.history.length - 1] })).filter(({ last }) => last?.from === 'Verified' && last?.to === 'Draft')
    .map(({ run, last }) => ({ kind: 'payroll', id: run.month, state: 'changes', title: `Payroll ${R.monthLabel(run.month)}`, note: last.note || '', byName: last.byName || '', at: last.at || null, link: `/admin/hr/payroll?month=${run.month}` }));
};

module.exports = { navCounts, returned, dayRegister, journey, approvals, inbox, forEmployee, today, analytics };
