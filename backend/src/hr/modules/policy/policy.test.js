const test = require('node:test');
const assert = require('node:assert/strict');
const defaults = require('./utils/defaults');
const r = require('./utils/rules');

const settings = { probationDays: 90, noticeProbationDays: 15, noticeConfirmedDays: 30 };

test('starting libraries match the sample', () => {
  assert.equal(defaults.templates.length, 23); // the sample's 22 + Regret after interview (2026-12-11)
  assert.equal(defaults.policies.length, 12);
  // The sample's 8 plus two added 2026-12-11 (contract or internship ends, death of an employee).
  assert.equal(defaults.scenarios.length, 10);
  assert.equal(defaults.checklist.length, 10);
  defaults.scenarios.filter((s) => s.template).forEach((s) => assert.ok(defaults.templates.some((t) => t.key === s.template), `${s.title} -> ${s.template}`));
  assert.ok(new Set(defaults.templates.map((t) => t.key)).size === defaults.templates.length);
});

test('merge fields are found once, in order', () => {
  assert.deepEqual(r.mergeFields('Offer: {{designation}}', 'Dear {{name}}, {{ designation }} from {{joining}}'), ['designation', 'name', 'joining']);
  assert.deepEqual(r.mergeFields('no fields'), []);
});

test('a template fills what it can and shows what is missing', () => {
  const out = r.fillTemplate({ subject: 'Offer: {{designation}}', body: 'Dear {{name}}, joining {{joining}}.' }, { name: 'Asha', designation: 'Receptionist', joining: '' });
  assert.equal(out.subject, 'Offer: Receptionist');
  assert.equal(out.body, 'Dear Asha, joining [joining].');
  assert.deepEqual(out.missing, ['joining']);
});

test('letters fill themselves from the HR record, the offer and the exit case', () => {
  const person = { name: 'Asha', designation: 'Receptionist', department: 'Reception', code: 'MV-0001', joiningDate: '2026-01-05', pay: { ctc: 18000 }, exitDate: '' };
  const v = r.autoValues({ person, managerName: 'Meena', settings, today: '2026-12-09' });
  assert.equal(v.name, 'Asha');
  assert.equal(v.joining, '05 Jan 2026');
  assert.equal(v.ctc, 'Rs 18,000 per month');
  assert.equal(v.manager, 'Meena');
  assert.equal(v.date, '09 Dec 2026');
  assert.equal(v.noticeConfirmed, '30');
  const exitCase = { resignationDate: '2026-12-01', noticeDays: 30, lastWorkingDay: '2026-12-31', daysServed: 10, fnf: { result: { pending: 5000, incentive: 0, recovery: 1200, advance: 0, other: 0, net: 3800 } } };
  const e = r.autoValues({ person, exitCase, settings, today: '2026-12-09' });
  assert.equal(e.lwd, '31 Dec 2026');
  assert.equal(e.shortfall, '20');
  assert.equal(e.net, 'Rs 3,800');
  const c = r.autoValues({ candidate: { name: 'Ravi', role: 'Sales Counsellor' }, offer: { ctc: 20000, joiningDate: '2027-01-02' }, settings, today: '2026-12-09' });
  assert.equal(c.designation, 'Sales Counsellor');
  assert.equal(c.joining, '02 Jan 2027');
  assert.equal(c.manager, undefined, 'unknown values are left for HR to type');
});

test('notice is shorter on probation; last working day = resignation + notice', () => {
  assert.equal(r.noticeDaysFor('probation', settings), 15);
  assert.equal(r.noticeDaysFor('active', settings), 30);
  assert.equal(r.lastWorkingDayFrom('2026-12-09', 30), '2027-01-08');
  assert.equal(r.lastWorkingDayFrom('', 30), '');
});

test('full and final: pending pay, shortfall, advance and other deductions', () => {
  const f = r.fullAndFinal({ pay: { basic: 18000, hra: 7500, allowance: 5500 }, lastWorkingDay: '2026-12-15', noticeDays: 30, daysServed: 20, incentive: 1000, advance: 2000, other: 500 });
  assert.equal(f.gross, 31000);
  assert.equal(f.daysInMonth, 31);
  assert.equal(f.daily, 1000);
  assert.equal(f.payDays, 15, 'paid days default to the days up to the last working day');
  assert.equal(f.pending, 15000);
  assert.equal(f.shortfallDays, 10);
  assert.equal(f.recovery, 10000);
  assert.equal(f.net, 15000 + 1000 - 10000 - 2000 - 500);
  const owes = r.fullAndFinal({ pay: { ctc: 30000 }, lastWorkingDay: '2026-11-03', payDays: 0, noticeDays: 30, daysServed: 0 });
  assert.ok(owes.net < 0, 'a minus amount: the person owes the clinic');
  assert.equal(r.fullAndFinal({ pay: { basic: 30000 }, lastWorkingDay: '2026-11-30', payDays: 10 }).pending, 10000);
});

test('days served and grievance deadlines', () => {
  assert.equal(r.daysServedBy('2026-12-01', '2026-12-31', '2026-12-09'), 8);
  assert.equal(r.daysServedBy('2026-12-01', '2026-12-05', '2026-12-09'), 4);
  assert.equal(r.resolveByFor('2026-12-09', 'Low', defaults.lists.slaDays), '2026-12-16');
  assert.equal(r.resolveByFor('2026-12-09', 'Critical', defaults.lists.slaDays), '2026-12-09');
});

test('celebrations in the next 30 days; anniversaries only after a full year', () => {
  const people = [
    { id: 'a', name: 'Asha', dob: '1995-12-20', joiningDate: '2024-12-10' },
    { id: 'b', name: 'Ravi', dob: '1990-03-01', joiningDate: '2026-12-15' },
    { id: 'c', name: 'Meena', dob: '1992-12-09', joiningDate: '' },
  ];
  const list = r.celebrations(people, '2026-12-09', 30);
  assert.deepEqual(list.map((x) => `${x.name}:${x.kind}`), ['Meena:Birthday', 'Asha:Work anniversary', 'Asha:Birthday']);
  assert.equal(list[0].today, true);
  assert.equal(list[1].years, 2);
});

test('pulse averages and eNPS', () => {
  const s = r.pulseScores([{ week: 4, clarity: 3, support: 5, recommend: 10 }, { week: 2, clarity: 3, support: 4, recommend: 5 }, { week: 3, recommend: 9 }]);
  assert.equal(s.week, 3);
  assert.equal(s.support, 4.5);
  assert.equal(s.enps, 33);
  assert.equal(s.band, 'Strong');
  assert.equal(r.pulseScores([]).enps, null);
});
