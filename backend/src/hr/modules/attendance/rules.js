// The attendance, leave and payroll rules, with no database: the same rules as the sample HR system, fixed where it
// was weak (half-day leave, advances with a running balance, leave balance with monthly accrual).
const { addDays, weekdayOf } = require('../../utils/dates');
const { minutesOf } = require('../../utils/input');

const CODES = ['P', 'L', 'H', 'A', 'V', 'U', 'W', 'O'];
const MARKABLE = ['P', 'L', 'H', 'A', 'V', 'U', 'W', 'O'];
const RUN_STATUSES = ['Draft', 'Verified', 'Approved', 'Paid'];
const FROZEN_STATUSES = ['Approved', 'Paid'];
const PAYOUTS = ['Per unit', 'Fixed amount', 'Percent of value'];

const isMonth = (value) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(value || ''));
const monthOf = (day) => String(day || '').slice(0, 7);
const daysInMonth = (month) => { const [y, m] = month.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
const monthStart = (month) => `${month}-01`;
const monthEnd = (month) => `${month}-${String(daysInMonth(month)).padStart(2, '0')}`;
const monthDays = (month) => Array.from({ length: daysInMonth(month) }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
const daysFromTo = (from, to) => { const out = []; for (let d = from; d <= to; d = addDays(d, 1)) out.push(d); return out; };
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthLabel = (month) => (isMonth(month) ? `${MONTH_NAMES[Number(month.slice(5)) - 1]} ${month.slice(0, 4)}` : '');
const rupees = (value) => Math.round(Number(value) || 0);

// Present or Late from the start time: late after the shift start + the grace minutes.
const lateCode = (inTime, shiftStart, graceMinutes) => (minutesOf(inTime) > minutesOf(shiftStart) + Number(graceMinutes || 0) ? 'L' : 'P');

// The day's code when nobody marked it: holiday, then the person's weekly off; else null (not marked).
const autoCode = (day, { holidays, weeklyOff }) => (holidays.has(day) ? 'O' : weekdayOf(day) === weeklyOff ? 'W' : null);
const codeFor = (day, { marks, holidays, weeklyOff }) => marks.get(day)?.code || autoCode(day, { holidays, weeklyOff });

// The days of the month the person is paid for: from the later of the 1st and the joining date, to the earlier of the
// month end and the last working day. Null when they were not in service that month.
const eligibleWindow = ({ joiningDate, exitDate }, month) => {
  const from = joiningDate && joiningDate > monthStart(month) ? joiningDate : monthStart(month);
  const to = exitDate && exitDate < monthEnd(month) ? exitDate : monthEnd(month);
  return from <= to ? { from, to } : null;
};

// The first day a working day with nothing marked counts as Absent ('' = never).
const absentFromDay = (settings) => (settings.unmarkedDay === 'absent' && settings.absentFrom ? settings.absentFrom : '');

// One person's month. marks: Map(day -> { code, half }). Half-day leave: V half = a full paid day (half worked, half
// on paid leave); U half = half a day paid.
const monthAttendance = ({ person, month, marks = new Map(), holidays = new Set(), settings, today }) => {
  const counts = Object.fromEntries(CODES.map((c) => [c, 0]));
  const result = { month, dim: daysInMonth(month), days: 0, counts, unmarked: 0, autoAbsent: 0, future: 0, halfUnpaid: 0, halfOnLeave: 0, halfFree: 0, shortFree: 0, shortCut: 0, lateHalf: 0, paid: 0, lop: 0, attPct: null, punct: null };
  // Every month the first short leaves and half days are free (HR Settings); after that a short leave cuts a part
  // of a day (a quarter) and a half day cuts half a day. Counted in date order.
  const shortFree = settings.shortLeavesFree === undefined ? Infinity : Number(settings.shortLeavesFree) || 0;
  const halfFree = Number(settings.halfDaysFree) || 0;
  const shortCutDays = settings.shortLeaveCutDays === undefined ? 0.25 : Number(settings.shortLeaveCutDays) || 0;
  let shorts = 0; let halves = 0;
  const window = eligibleWindow(person, month);
  if (!window) return { ...result, inService: false };
  const weeklyOff = Number.isInteger(person.weeklyOff) ? person.weeklyOff : settings.weeklyOff;
  for (const day of daysFromTo(window.from, window.to)) {
    result.days += 1;
    const mark = marks.get(day);
    const code = mark?.code || autoCode(day, { holidays, weeklyOff });
    if (code) {
      counts[code] += 1;
      if (code === 'U' && mark?.half) result.halfUnpaid += 1;
      if (code === 'L') { shorts += 1; if (shorts <= shortFree) result.shortFree += 1; else result.shortCut += shortCutDays; }
      if (code === 'H') { if (mark?.chargedTo) result.halfOnLeave += 1; else { halves += 1; if (halves <= halfFree) result.halfFree += 1; } }
    // unmarkedDay 'absent' (asked 2026-12-17: "without leave apply kiye absent ho to absent mark ho"): a past working
    // day with no Start and no leave is Absent. Today stays open until it is over.
    } else if (absentFromDay(settings) && day >= absentFromDay(settings) && day < today) { counts.A += 1; result.autoAbsent += 1; } else if (day <= today) result.unmarked += 1; else result.future += 1;
  }
  // L = a short-leave day: paid in full inside the monthly allowance, less the short-leave cut after it. H = a half
  // day: paid in full when it is a free one or was taken from a leave balance, else half.
  result.lateHalf = 0;
  // Unmarked days are paid unless HR chose loss of pay (with 'absent', the days before its start date stay paid).
  const unmarkedPaid = settings.unmarkedDay === 'unpaid' ? 0 : result.unmarked;
  const paid = counts.P + counts.L - result.shortCut + 0.5 * counts.H + counts.V + counts.W + counts.O + 0.5 * result.halfUnpaid + 0.5 * result.halfOnLeave + 0.5 * result.halfFree - result.lateHalf + unmarkedPaid + result.future;
  result.paid = Math.min(Math.max(paid, 0), result.days);
  result.lop = Math.max(0, result.days - result.paid);
  const work = result.days - counts.W - counts.O;
  const marked = counts.P + counts.L + counts.H + counts.A + counts.V + counts.U;
  if (work > 0 && marked > 0) result.attPct = Math.round(((counts.P + counts.L + 0.5 * counts.H + counts.V + 0.5 * result.halfUnpaid) / work) * 100);
  if (counts.P + counts.L > 0) result.punct = Math.round((counts.P / (counts.P + counts.L)) * 100);
  return { ...result, inService: true };
};

// The working days a leave covers (weekly offs and holidays are not counted). Half day: one day, 0.5.
const leaveDays = ({ from, to, halfDay, isOff }) => {
  const days = daysFromTo(from, to).filter((day) => !isOff(day));
  return { days, count: halfDay ? (days.length ? 0.5 : 0) : days.length };
};

// Leave earned by the end of `uptoMonth` in its year: days per year / 12 for each month in service (from the joining
// month, if they joined that year), rounded down to half days. A type with 0 days a year has no balance to keep.
const accruedLeave = ({ daysPerYear, joiningDate, uptoMonth }) => {
  const year = uptoMonth.slice(0, 4);
  const firstMonth = joiningDate && joiningDate.slice(0, 4) === year ? Number(joiningDate.slice(5, 7)) : joiningDate && joiningDate.slice(0, 4) > year ? 13 : 1;
  const months = Math.max(0, Number(uptoMonth.slice(5)) - firstMonth + 1);
  return Math.floor(((Number(daysPerYear) || 0) * months / 12) * 2) / 2;
};

// Incentive for one person and month: every entry against every rule of the person's role family with the same
// metric (slabs stack, as in the sample: 14 conversions at 1-10 x 500 and 11+ x 800 = 8,200).
const incentiveFor = ({ entries, rules, roleFamily }) => {
  let total = 0;
  for (const entry of entries) {
    const achieved = Number(entry.achieved) || 0;
    for (const rule of rules) {
      if (rule.active === false || rule.roleFamily !== roleFamily || String(rule.metric).trim().toLowerCase() !== String(entry.metric).trim().toLowerCase()) continue;
      const from = Number(rule.from) || 0;
      const to = Number.isFinite(Number(rule.to)) && rule.to !== null && rule.to !== '' ? Number(rule.to) : 1e9;
      const value = Number(rule.value) || 0;
      if (rule.payout === 'Per unit') total += Math.max(0, Math.min(achieved, to) - from + 1) * value;
      else if (rule.payout === 'Fixed amount') { if (achieved >= from && achieved <= to) total += value; } else if (rule.payout === 'Percent of value') { if (achieved >= from) total += (achieved * value) / 100; }
    }
  }
  return rupees(total);
};

// What is still owed on an advance before `month` (recoveries of `month` itself left out).
const advanceBalance = (advance, month) => Math.max(0, (Number(advance.amount) || 0) - (advance.recoveries || []).filter((r) => !month || r.month < month).reduce((sum, r) => sum + (Number(r.amount) || 0), 0));
// This month's automatic recovery: per advance, the amount already recorded for the month, else the smaller of the
// monthly recovery and what is still owed. Advances given after the month are left out.
const advanceRecovery = (advances, month) => rupees(advances.reduce((sum, advance) => {
  if (monthOf(advance.date) > month) return sum;
  const recorded = (advance.recoveries || []).find((r) => r.month === month);
  if (recorded) return sum + (Number(recorded.amount) || 0);
  if (advance.status !== 'Active') return sum;
  return sum + Math.min(Number(advance.recoveryPerMonth) || 0, advanceBalance(advance, month));
}, 0));

// The salary earned in a month. A day's pay = the monthly gross / the days the salary is counted on (pay.monthDays:
// 30, 31, 26 ...; 0 = the calendar days of that month), set where the salary is defined. In service the whole month:
// gross less a day's pay for every day without pay (so a full month is the full salary in a 28-day and in a 31-day
// month alike). In service part of the month: a day's pay for every paid day, never above the gross.
const earnedFor = ({ gross, monthDays, attendance }) => {
  const basis = Number(monthDays) || attendance.dim || 30;
  const perDay = gross / basis;
  const whole = (attendance.days ?? attendance.dim) >= attendance.dim;
  const raw = whole ? gross - perDay * (attendance.dim - attendance.paid) : perDay * attendance.paid;
  return { basis, perDay: Math.round(perDay * 100) / 100, earned: rupees(Math.min(Math.max(raw, 0), gross)) };
};

// One payroll line. pay: { basic, hra, allowance, ctc, monthDays }. When only the CTC is filled, it is the gross.
// adj: { bonus, penalty, tds, advance (null = automatic) }.
const payLine = ({ pay = {}, attendance, incentive = 0, advanceAuto = 0, adj = {}, settings }) => {
  const parts = (Number(pay.basic) || 0) + (Number(pay.hra) || 0) + (Number(pay.allowance) || 0);
  const gross = parts || Number(pay.ctc) || 0;
  const basic = parts ? Number(pay.basic) || 0 : gross;
  const { basis, perDay, earned } = earnedFor({ gross, monthDays: pay.monthDays, attendance });
  const ratio = gross ? earned / gross : 0;
  const pf = settings.pfOn ? rupees((basic * ratio * Number(settings.pfRate || 0)) / 100) : 0;
  const esi = settings.esiOn && gross <= Number(settings.esiCeiling || 0) ? rupees((earned * Number(settings.esiRate || 0)) / 100) : 0;
  const advance = adj.advance === null || adj.advance === undefined ? rupees(advanceAuto) : rupees(adj.advance);
  const bonus = rupees(adj.bonus);
  const penalty = rupees(adj.penalty);
  const tds = rupees(adj.tds);
  const deductions = pf + esi + advance + penalty + tds;
  const net = earned + rupees(incentive) + bonus - deductions;
  return { gross, earned, perDay, monthDays: basis, incentive: rupees(incentive), bonus, pf, esi, advance, advanceAuto: rupees(advanceAuto), advanceManual: !(adj.advance === null || adj.advance === undefined), penalty, tds, deductions, net, missing: gross === 0 };
};

// The pay in force in a month. Approved salary changes are applied to the HR record at once, even when they start
// later; `later` = the person's approved changes starting after the month. The pay goes back to the CTC before the
// first of them, every part scaled alike.
const payInForce = (pay = {}, later = []) => {
  const list = [...later].filter((c) => c && c.effectiveFrom).sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  if (!list.length) return { ...pay, changed: false };
  const monthDays = Number(pay.monthDays) || 0;
  const parts = (Number(pay.basic) || 0) + (Number(pay.hra) || 0) + (Number(pay.allowance) || 0);
  const now = Number(pay.ctc) || parts;
  const before = Number(list[0].fromCtc) || 0;
  if (!now) return { ...pay, changed: false };
  const ratio = before / now;
  const scale = (v) => Math.round((Number(v) || 0) * ratio);
  return { ctc: scale(pay.ctc), basic: scale(pay.basic), hra: scale(pay.hra), allowance: scale(pay.allowance), monthDays, changed: true, changeFrom: list[0].effectiveFrom };
};

// The next status a pay run can move to from here, and who may move it.
const RUN_MOVES = {
  Draft: { Verified: 'hr' },
  Verified: { Draft: 'hr', Approved: 'admin' },
  Approved: { Paid: 'hr', Draft: 'admin' }, // back to Draft = reopen (HR Admin / Super Admin)
  Paid: {},
};
const canMoveRun = (from, to, isAdmin) => { const who = RUN_MOVES[from]?.[to]; return Boolean(who) && (who === 'hr' || isAdmin); };

module.exports = {
  CODES, MARKABLE, RUN_STATUSES, FROZEN_STATUSES, PAYOUTS,
  absentFromDay, isMonth, monthOf, daysInMonth, monthStart, monthEnd, monthDays, daysFromTo, monthLabel, rupees,
  lateCode, autoCode, codeFor, eligibleWindow, monthAttendance, leaveDays, accruedLeave,
  incentiveFor, advanceBalance, advanceRecovery, earnedFor, payLine, payInForce, RUN_MOVES, canMoveRun,
};
