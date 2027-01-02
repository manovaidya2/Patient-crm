const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('./rules');

const settings = { weeklyOff: 3, lateToHalfDay: 3, unmarkedDay: 'paid', pfOn: false, pfRate: 12, esiOn: false, esiRate: 0.75, esiCeiling: 21000 };
const marks = (obj) => new Map(Object.entries(obj).map(([day, code]) => [day, typeof code === 'string' ? { code } : code]));

test('months and days', () => {
  assert.equal(R.daysInMonth('2026-02'), 28);
  assert.equal(R.daysInMonth('2028-02'), 29);
  assert.equal(R.monthDays('2026-12').length, 31);
  assert.equal(R.monthLabel('2026-12'), 'Dec 2026');
  assert.equal(R.isMonth('2026-13'), false);
});

test('late after shift start + grace', () => {
  assert.equal(R.lateCode('10:10', '10:00', 10), 'P');
  assert.equal(R.lateCode('10:11', '10:00', 10), 'L');
  assert.equal(R.lateCode('09:30', '10:00', 0), 'P');
});

test('auto codes: holiday first, then the weekly off', () => {
  const holidays = new Set(['2026-12-25']);
  assert.equal(R.autoCode('2026-12-09', { holidays, weeklyOff: 3 }), 'W', '9 Dec 2026 is a Wednesday');
  assert.equal(R.autoCode('2026-12-25', { holidays, weeklyOff: 5 }), 'O');
  assert.equal(R.autoCode('2026-12-10', { holidays, weeklyOff: 3 }), null);
});

test('eligible window follows joining and last working day', () => {
  assert.deepEqual(R.eligibleWindow({ joiningDate: '2026-12-10' }, '2026-12'), { from: '2026-12-10', to: '2026-12-31' });
  assert.deepEqual(R.eligibleWindow({ exitDate: '2026-12-05' }, '2026-12'), { from: '2026-12-01', to: '2026-12-05' });
  assert.equal(R.eligibleWindow({ joiningDate: '2027-01-02' }, '2026-12'), null);
});

test('month: paid days, short-leave days paid in full, unmarked per setting, future days paid', () => {
  // Feb 2026: 28 days, Wednesdays 4, 11, 18, 25. Today 2026-02-10.
  const m = marks({ '2026-02-02': 'P', '2026-02-03': 'L', '2026-02-05': 'L', '2026-02-06': 'L', '2026-02-07': 'A', '2026-02-09': 'H' });
  const result = R.monthAttendance({ person: {}, month: '2026-02', marks: m, settings, today: '2026-02-10' });
  assert.equal(result.counts.W, 4);
  assert.equal(result.counts.L, 3);
  // L = a short-leave day inside the allowance: no cut (the one after the allowance is marked H by the day rules).
  assert.equal(result.lateHalf, 0);
  // unmarked up to today: 1, 8, 10 = 3; future 11..28 except Wednesdays 11,18,25 = 15.
  assert.equal(result.unmarked, 3);
  assert.equal(result.future, 15);
  // paid = P1 + L3 + H0.5 + W4 + unmarked 3 + future 15 = 26.5
  assert.equal(result.paid, 26.5);
  assert.equal(result.lop, 1.5);
  const unpaid = R.monthAttendance({ person: {}, month: '2026-02', marks: m, settings: { ...settings, unmarkedDay: 'unpaid' }, today: '2026-02-10' });
  assert.equal(unpaid.paid, 23.5);
  // A half day taken from the leave balance is paid in full.
  const charged = new Map(m); charged.set('2026-02-09', { code: 'H', chargedTo: 'CL' });
  assert.equal(R.monthAttendance({ person: {}, month: '2026-02', marks: charged, settings, today: '2026-02-10' }).paid, 27);
  assert.equal(result.punct, 25);
});

test('month: one short leave and one half day are free, the next ones cut a quarter and a half', () => {
  const rules = { ...settings, shortLeavesFree: 1, halfDaysFree: 1, shortLeaveCutDays: 0.25, unmarkedDay: 'unpaid' };
  // Feb 2026, everything marked up to the 10th (no future days: today is the 28th and the rest is unmarked = unpaid).
  const m = marks({ '2026-02-02': 'L', '2026-02-03': 'L', '2026-02-05': 'L', '2026-02-06': 'H', '2026-02-07': 'H', '2026-02-09': 'P' });
  const result = R.monthAttendance({ person: {}, month: '2026-02', marks: m, settings: rules, today: '2026-02-28' });
  assert.equal(result.shortFree, 1);
  assert.equal(result.shortCut, 0.5, 'two short leaves after the free one: a quarter each');
  assert.equal(result.halfFree, 1);
  // paid = L 3 - 0.5 + H (1 free + 0.5) + P 1 + W 4 = 9
  assert.equal(result.paid, 9);
  // A half day taken from a leave balance is not one of the free ones.
  const charged = new Map(m); charged.set('2026-02-06', { code: 'H', chargedTo: 'CL' });
  const c = R.monthAttendance({ person: {}, month: '2026-02', marks: charged, settings: rules, today: '2026-02-28' });
  assert.equal(c.halfFree, 1);
  assert.equal(c.paid, 9.5);
});

test('a day\'s pay comes from the days set on the salary (30, 31 or the calendar days)', () => {
  const full31 = { dim: 31, days: 31, paid: 31 };
  // 30,000 on 30 days = 1,000 a day. A full month is the full salary, in a 31-day and in a 28-day month.
  assert.deepEqual(R.earnedFor({ gross: 30000, monthDays: 30, attendance: full31 }), { basis: 30, perDay: 1000, earned: 30000 });
  assert.equal(R.earnedFor({ gross: 30000, monthDays: 30, attendance: { dim: 28, days: 28, paid: 28 } }).earned, 30000);
  // One absent day costs one day's pay; a half day half; a short leave a quarter.
  assert.equal(R.earnedFor({ gross: 30000, monthDays: 30, attendance: { dim: 31, days: 31, paid: 30 } }).earned, 29000);
  assert.equal(R.earnedFor({ gross: 30000, monthDays: 30, attendance: { dim: 31, days: 31, paid: 30.5 } }).earned, 29500);
  assert.equal(R.earnedFor({ gross: 30000, monthDays: 30, attendance: { dim: 31, days: 31, paid: 30.75 } }).earned, 29750);
  // On 31 days the day's pay is smaller.
  assert.equal(R.earnedFor({ gross: 31000, monthDays: 31, attendance: { dim: 30, days: 30, paid: 29 } }).earned, 30000);
  // Not set: the calendar days of the month, as before.
  assert.equal(R.earnedFor({ gross: 31000, monthDays: 0, attendance: { dim: 31, days: 31, paid: 30 } }).earned, 30000);
  // Joined on the 21st of a 31-day month (11 days in service, all paid): 11 days of pay, never above the salary.
  assert.equal(R.earnedFor({ gross: 30000, monthDays: 30, attendance: { dim: 31, days: 11, paid: 11 } }).earned, 11000);
  assert.equal(R.earnedFor({ gross: 30000, monthDays: 26, attendance: { dim: 31, days: 30, paid: 30 } }).earned, 30000);
  const line = R.payLine({ pay: { basic: 30000, monthDays: 30 }, attendance: { dim: 31, days: 31, paid: 30.5 }, settings });
  assert.equal(line.earned, 29500);
  assert.equal(line.perDay, 1000);
  assert.equal(line.monthDays, 30);
});

test('half-day leave: paid half = a full paid day, unpaid half = half a day', () => {
  const m = marks({ '2026-02-02': { code: 'V', half: true }, '2026-02-03': { code: 'U', half: true }, '2026-02-05': { code: 'U' } });
  const result = R.monthAttendance({ person: {}, month: '2026-02', marks: m, settings, today: '2026-02-28' });
  // marked: V1, U-half (0.5 paid), U full (0). Unmarked others paid. 28 - 4 W - 3 = 21 unmarked.
  assert.equal(result.paid, 1 + 0.5 + 4 + 21);
  assert.equal(result.lop, 1.5);
});

test('not in service: nothing paid', () => {
  const result = R.monthAttendance({ person: { joiningDate: '2027-01-05' }, month: '2026-12', settings, today: '2026-12-09' });
  assert.equal(result.inService, false);
  assert.equal(result.paid, 0);
});

test('leave days skip offs; half day counts 0.5', () => {
  const isOff = (day) => day === '2026-12-09';
  assert.equal(R.leaveDays({ from: '2026-12-08', to: '2026-12-10', isOff }).count, 2);
  assert.equal(R.leaveDays({ from: '2026-12-08', to: '2026-12-08', halfDay: true, isOff }).count, 0.5);
  assert.equal(R.leaveDays({ from: '2026-12-09', to: '2026-12-09', halfDay: true, isOff }).count, 0);
});

test('leave accrues every month from joining', () => {
  assert.equal(R.accruedLeave({ daysPerYear: 12, uptoMonth: '2026-03' }), 3);
  assert.equal(R.accruedLeave({ daysPerYear: 6, uptoMonth: '2026-03' }), 1.5);
  assert.equal(R.accruedLeave({ daysPerYear: 12, joiningDate: '2026-11-20', uptoMonth: '2026-12' }), 2);
  assert.equal(R.accruedLeave({ daysPerYear: 12, joiningDate: '2025-05-01', uptoMonth: '2026-01' }), 1);
  assert.equal(R.accruedLeave({ daysPerYear: 12, joiningDate: '2027-02-01', uptoMonth: '2026-12' }), 0);
});

test('incentive slabs stack (sample: 14 conversions = 8,200)', () => {
  const rules = [
    { roleFamily: 'counsellor', metric: 'Package conversions', from: 1, to: 10, payout: 'Per unit', value: 500 },
    { roleFamily: 'counsellor', metric: 'Package conversions', from: 11, to: 999, payout: 'Per unit', value: 800 },
    { roleFamily: 'counsellor', metric: 'Collections', from: 100000, to: null, payout: 'Percent of value', value: 1 },
    { roleFamily: 'counsellor', metric: 'Reviews', from: 5, to: 10, payout: 'Fixed amount', value: 1000 },
    { roleFamily: 'reception', metric: 'Package conversions', from: 1, to: 999, payout: 'Per unit', value: 999 },
  ];
  assert.equal(R.incentiveFor({ entries: [{ metric: 'package conversions', achieved: 14 }], rules, roleFamily: 'counsellor' }), 8200);
  assert.equal(R.incentiveFor({ entries: [{ metric: 'Collections', achieved: 150000 }], rules, roleFamily: 'counsellor' }), 1500);
  assert.equal(R.incentiveFor({ entries: [{ metric: 'Reviews', achieved: 11 }], rules, roleFamily: 'counsellor' }), 0);
  assert.equal(R.incentiveFor({ entries: [{ metric: 'Reviews', achieved: 7 }], rules: rules.map((r) => ({ ...r, active: false })), roleFamily: 'counsellor' }), 0);
});

test('advance: running balance, never more than owed', () => {
  const advance = { date: '2026-10-05', amount: 5000, recoveryPerMonth: 2000, status: 'Active', recoveries: [{ month: '2026-10', amount: 2000 }, { month: '2026-11', amount: 2000 }] };
  assert.equal(R.advanceBalance(advance, '2026-12'), 1000);
  assert.equal(R.advanceRecovery([advance], '2026-12'), 1000);
  assert.equal(R.advanceRecovery([advance], '2026-11'), 2000, 'a recorded month keeps its figure');
  assert.equal(R.advanceRecovery([{ ...advance, date: '2027-01-02', recoveries: [] }], '2026-12'), 0, 'not given yet');
  assert.equal(R.advanceRecovery([{ ...advance, status: 'Closed' }], '2026-12'), 0);
});

test('payroll line: prorated, PF on basic, ESI under the ceiling, net', () => {
  const attendance = { dim: 30, paid: 27 };
  const pay = { basic: 12000, hra: 5000, allowance: 3000 };
  const plain = R.payLine({ pay, attendance, incentive: 1500, advanceAuto: 1000, adj: { bonus: 500, penalty: 200, tds: 0 }, settings });
  assert.equal(plain.gross, 20000);
  assert.equal(plain.earned, 18000);
  assert.equal(plain.net, 18000 + 1500 + 500 - 1000 - 200);
  const statutory = R.payLine({ pay, attendance, adj: { advance: 0, tds: 300 }, settings: { ...settings, pfOn: true, esiOn: true } });
  assert.equal(statutory.pf, 1296);
  assert.equal(statutory.esi, 135);
  assert.equal(statutory.advance, 0);
  assert.equal(statutory.advanceManual, true);
  assert.equal(statutory.net, 18000 - 1296 - 135 - 300);
  const rich = R.payLine({ pay: { basic: 30000 }, attendance, settings: { ...settings, esiOn: true } });
  assert.equal(rich.esi, 0, 'over the ESI ceiling');
  assert.equal(R.payLine({ pay: { ctc: 15000 }, attendance, settings }).earned, 13500, 'only the CTC filled');
  assert.equal(R.payLine({ pay: {}, attendance, settings }).missing, true);
});

test('pay run moves: HR verifies and pays, only the HR Admin approves or reopens', () => {
  assert.equal(R.canMoveRun('Draft', 'Verified', false), true);
  assert.equal(R.canMoveRun('Verified', 'Approved', false), false);
  assert.equal(R.canMoveRun('Verified', 'Approved', true), true);
  assert.equal(R.canMoveRun('Approved', 'Paid', false), true);
  assert.equal(R.canMoveRun('Approved', 'Draft', false), false);
  assert.equal(R.canMoveRun('Approved', 'Draft', true), true);
  assert.equal(R.canMoveRun('Paid', 'Draft', true), false);
  assert.equal(R.canMoveRun('Draft', 'Paid', true), false);
});

test('pay in force: a raise that starts after the month is not paid yet', () => {
  const pay = { ctc: 24000, basic: 14400, hra: 6000, allowance: 3600 };
  assert.deepEqual(R.payInForce(pay, []), { ...pay, changed: false });
  const before = R.payInForce(pay, [{ fromCtc: 22000, effectiveFrom: '2027-03-01' }, { fromCtc: 20000, effectiveFrom: '2027-01-01' }]);
  assert.equal(before.ctc, 20000);
  assert.equal(before.basic, 12000);
  assert.equal(before.hra, 5000);
  assert.equal(before.changeFrom, '2027-01-01');
});
