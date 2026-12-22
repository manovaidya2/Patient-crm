const test = require('node:test');
const assert = require('node:assert/strict');
const { ROLES, STORED_ROLES, CREATABLE_ROLES, ALL_ROLES, ROLE_LABELS, isRetiredRole } = require('../constants/roles');
const { systemOfRole, apiOpenToRole, SUPER_ADMIN, BUILT_SYSTEM_KEYS } = require('../constants/platform');
const { HR_ROLES, HR_LEVELS } = require('./constants');
const { hrLevelOf, canManageHrLogin, permissionsOf } = require('./utils/access');
const { describeRole, connectedRoles, defaultDepartments } = require('./connectors');
const input = require('./utils/input');
const { viewSettings, readSettings } = require('./utils/settings');
const { buildPerson, overviewOf } = require('./utils/person');
const { readProfile, checkProfile, changedLabels } = require('./utils/employeeInput');
const { addDays, daysBetween, weekdayOf } = require('./utils/dates');

const settings = viewSettings(null);

test('HR roles can be stored on a login but are not Operation roles', () => {
  assert.ok(STORED_ROLES.includes(HR_ROLES.ADMIN) && STORED_ROLES.includes(HR_ROLES.STAFF));
  assert.ok(!ALL_ROLES.includes(HR_ROLES.ADMIN) && !CREATABLE_ROLES.includes(HR_ROLES.STAFF));
  assert.ok(!Object.values(ROLES).includes(HR_ROLES.ADMIN), 'not in ROLES: pages open to "every role" stay Operation only');
  assert.equal(ROLE_LABELS[HR_ROLES.ADMIN], 'HR Admin');
  assert.equal(isRetiredRole(HR_ROLES.STAFF), false);
  assert.equal(isRetiredRole(ROLES.HR), true, 'the old hr role stays retired');
});

test('each role belongs to one business system', () => {
  assert.deepEqual(BUILT_SYSTEM_KEYS, ['hr', 'sales']);
  assert.equal(systemOfRole(HR_ROLES.ADMIN), 'hr');
  assert.equal(systemOfRole(HR_ROLES.STAFF), 'hr');
  assert.equal(systemOfRole(ROLES.RECEPTIONIST), 'operation');
  assert.equal(systemOfRole(SUPER_ADMIN), 'operation');
});

test('an HR login reaches only the HR API and its own login', () => {
  assert.equal(apiOpenToRole(HR_ROLES.STAFF, '/api/hr/employees?x=1'), true);
  assert.equal(apiOpenToRole(HR_ROLES.STAFF, '/api/hr'), true);
  assert.equal(apiOpenToRole(HR_ROLES.ADMIN, '/api/auth/me'), true);
  assert.equal(apiOpenToRole(HR_ROLES.ADMIN, '/api/patients'), false);
  assert.equal(apiOpenToRole(HR_ROLES.ADMIN, '/api/hrx/anything'), false);
  assert.equal(apiOpenToRole(HR_ROLES.STAFF, '/api/knowledge'), false);
  assert.equal(apiOpenToRole(ROLES.DOCTOR, '/api/patients'), true);
});

test('the Super Admin is above the HR Admin; the Operation Admin has no place in HR', () => {
  assert.equal(hrLevelOf({ role: ROLES.ADMIN, isSuperAdmin: true }), HR_LEVELS.OWNER);
  assert.equal(hrLevelOf({ role: SUPER_ADMIN }), HR_LEVELS.OWNER);
  assert.equal(hrLevelOf({ role: HR_ROLES.ADMIN }), HR_LEVELS.ADMIN);
  assert.equal(hrLevelOf({ role: HR_ROLES.STAFF }), HR_LEVELS.STAFF);
  assert.equal(hrLevelOf({ role: ROLES.ADMIN }), '');
  assert.equal(hrLevelOf({ role: ROLES.MANAGER }), '');
});

test('only the Super Admin manages an HR Admin login', () => {
  assert.equal(canManageHrLogin(HR_LEVELS.OWNER, HR_ROLES.ADMIN), true);
  assert.equal(canManageHrLogin(HR_LEVELS.OWNER, HR_ROLES.STAFF), true);
  assert.equal(canManageHrLogin(HR_LEVELS.ADMIN, HR_ROLES.ADMIN), false);
  assert.equal(canManageHrLogin(HR_LEVELS.ADMIN, HR_ROLES.STAFF), true);
  assert.equal(canManageHrLogin(HR_LEVELS.STAFF, HR_ROLES.STAFF), false);
  assert.equal(canManageHrLogin(HR_LEVELS.OWNER, ROLES.DOCTOR), false, 'never an Operation login');
  assert.equal(permissionsOf(HR_LEVELS.STAFF).editSettings, false);
  assert.equal(permissionsOf(HR_LEVELS.ADMIN).addHrAdmin, false);
  assert.equal(permissionsOf(HR_LEVELS.OWNER).addHrAdmin, true);
});

test('connectors give each role its system, department and designation', () => {
  assert.deepEqual(describeRole(ROLES.ASSISTANT_DOCTOR), { system: 'operation', systemName: 'Operation', department: 'PCC & Care', designation: 'Patient Care Coordinator', managedAt: 'Operation > Team Members' });
  assert.equal(describeRole(HR_ROLES.STAFF).system, 'hr');
  assert.equal(describeRole(HR_ROLES.STAFF).department, 'HR');
  assert.equal(describeRole(SUPER_ADMIN).system, '', 'the Super Admin is the owner, not an employee');
  assert.ok(!connectedRoles().includes(SUPER_ADMIN));
  assert.ok(connectedRoles().includes(ROLES.RECEPTIONIST) && connectedRoles().includes(HR_ROLES.ADMIN));
  assert.ok(defaultDepartments().includes('Reception') && defaultDepartments().includes('HR'));
});

test('form values: days, times, numbers and phones', () => {
  assert.equal(input.day('2026-12-09'), '2026-12-09');
  assert.equal(input.day(''), '');
  assert.equal(input.day('2026-02-30'), undefined);
  assert.equal(input.day('09-12-2026'), undefined);
  assert.equal(input.time('9:05'), '09:05');
  assert.equal(input.time('24:00'), undefined);
  assert.equal(input.wholeNumber('3', 0, 6), 3);
  assert.equal(input.wholeNumber('', 0, 6), null);
  assert.equal(input.wholeNumber(7, 0, 6), undefined);
  assert.equal(input.phone('98765 43210'), '98765 43210');
  assert.equal(input.phone('12'), undefined);
  assert.equal(input.email('A@B.co'), 'a@b.co');
  assert.equal(input.email('nope'), undefined);
});

test('calendar days', () => {
  assert.equal(addDays('2026-12-09', 90), '2027-03-09');
  assert.equal(daysBetween('2026-12-09', '2026-12-01'), -8);
  assert.equal(weekdayOf('2026-12-09'), 3, '9 Dec 2026 is a Wednesday');
});

test('settings: defaults until saved, Wednesday off', () => {
  assert.equal(settings.weeklyOff, 3);
  assert.equal(settings.shiftStart, '10:00');
  assert.equal(settings.saved, false);
  assert.ok(settings.departments.includes('Housekeeping & Support'));
  assert.equal(viewSettings({ weeklyOff: 0, graceMinutes: 0, departments: ['A'] }).weeklyOff, 0);
  assert.equal(viewSettings({ weeklyOff: 0, graceMinutes: 0 }).graceMinutes, 0);
});

test('settings form', () => {
  assert.deepEqual(readSettings({ shiftStart: '9:30', shiftEnd: '18:00' }).value, { shiftStart: '09:30', shiftEnd: '18:00' });
  assert.match(readSettings({ shiftStart: '18:00', shiftEnd: '09:00' }).error, /after the start/);
  assert.match(readSettings({ weeklyOff: 9 }).error, /weekly off/);
  assert.deepEqual(readSettings({ departments: ['Sales', ' sales ', '', 'HR'] }).value.departments, ['Sales', 'HR']);
  assert.deepEqual(readSettings({ holidays: [{ date: '2027-01-26', name: 'Republic Day' }, { date: '2026-12-25', name: 'Christmas' }] }).value.holidays.map((h) => h.date), ['2026-12-25', '2027-01-26']);
  assert.match(readSettings({ holidays: [{ date: '2027-01-26', name: 'A' }, { date: '2027-01-26', name: 'B' }] }).error, /twice/);
  assert.match(readSettings({}).error, /Nothing to save/);
});

test('a login with no HR record yet shows with what its role gives', () => {
  const person = buildPerson({ user: { _id: 'u1', name: 'Asha', email: 'asha@x.in', phone: '9999999999', role: ROLES.RECEPTIONIST, isActive: true }, settings });
  assert.equal(person.id, 'u1');
  assert.equal(person.hasProfile, false);
  assert.equal(person.system, 'operation');
  assert.equal(person.department, 'Reception');
  assert.equal(person.designation, 'Receptionist');
  assert.equal(person.status, 'active');
  assert.equal(person.weeklyOff, 3);
  assert.deepEqual(person.completeness.missing, ['Joining date', 'Date of birth', 'Address', 'Emergency contact']);
  assert.equal(person.completeness.percent, 43);
});

test('a login turned off reads as exited until HR says otherwise', () => {
  const off = { _id: 'u2', name: 'Ravi', email: 'r@x.in', role: ROLES.SALES_TEAM, isActive: false };
  assert.equal(buildPerson({ user: off, settings }).status, 'exited');
  const kept = buildPerson({ user: off, profile: { _id: 'p2', user: 'u2', status: 'notice' }, settings });
  assert.equal(kept.status, 'notice');
  assert.equal(kept.loginOffButWorking, true);
});

test('HR details win over the role; staff without a login use their HR record', () => {
  const person = buildPerson({
    user: { _id: 'u3', name: 'Meena', email: 'm@x.in', role: ROLES.ASSISTANT_DOCTOR, isActive: true },
    profile: { _id: 'p3', user: 'u3', code: 'MV-0003', department: 'Clinical', status: 'probation', joiningDate: '2026-11-01', weeklyOff: 0, shiftStart: '09:00', shiftEnd: '17:00' },
    settings,
  });
  assert.equal(person.department, 'Clinical');
  assert.equal(person.designation, 'Patient Care Coordinator');
  assert.equal(person.weeklyOff, 0);
  assert.equal(person.ownShift, true);
  assert.equal(person.probationEnds, '2027-01-30');
  const helper = buildPerson({ profile: { _id: 'p4', name: 'Sunita', system: 'operation', department: 'Housekeeping & Support', designation: 'Housekeeping' }, settings });
  assert.equal(helper.id, 'p4');
  assert.equal(helper.hasLogin, false);
  assert.equal(helper.loginActive, null);
  assert.equal(helper.name, 'Sunita');
});

test('dashboard numbers leave out exited and set-aside people', () => {
  const people = [
    buildPerson({ user: { _id: 'a', name: 'A', role: ROLES.RECEPTIONIST, isActive: true }, settings }),
    buildPerson({ user: { _id: 'b', name: 'B', role: ROLES.DOCTOR, isActive: false }, settings }),
    buildPerson({ user: { _id: 'c', name: 'C', role: ROLES.ADMIN, isActive: true }, profile: { _id: 'pc', user: 'c', excluded: true, excludedReason: 'Owner' }, settings }),
    buildPerson({ user: { _id: 'd', name: 'D', role: HR_ROLES.STAFF, isActive: true }, profile: { _id: 'pd', user: 'd', status: 'probation', joiningDate: '2026-12-01' }, settings }),
  ];
  const result = overviewOf(people, { settings: { ...settings, holidays: [{ date: '2026-12-25', name: 'Christmas' }, { date: '2027-06-01', name: 'Far' }] }, today: '2026-12-09', systems: [{ key: 'operation', name: 'Operation' }, { key: 'hr', name: 'HR' }] });
  assert.equal(result.headcount, 2);
  assert.equal(result.exited, 1);
  assert.equal(result.onProbation, 1);
  assert.deepEqual(result.bySystem.map((s) => s.count), [1, 1]);
  assert.deepEqual(result.joinedLast30.map((p) => p.name), ['D']);
  assert.deepEqual(result.upcomingHolidays.map((h) => h.name), ['Christmas']);
  assert.equal(result.incomplete.length, 2);
  assert.equal(result.probationEnding.length, 0, 'ends 1 Mar 2027, more than 30 days away');
});

test('employee form: a login keeps its name; codes and contacts are checked', () => {
  assert.deepEqual(readProfile({ name: 'X', department: 'Sales' }, { hasLogin: true }).value, { department: 'Sales' });
  assert.match(readProfile({ name: ' ' }, { hasLogin: false }).error, /name/);
  assert.equal(readProfile({ code: 'mv-0042' }, { hasLogin: true }).value.code, 'MV-0042');
  assert.match(readProfile({ code: '!' }, { hasLogin: true }).error, /Employee code/);
  assert.match(readProfile({ emergency: { name: 'Ma', phone: '1' } }, { hasLogin: true }).error, /emergency contact/);
  assert.equal(readProfile({ weeklyOff: '' }, { hasLogin: true }).value.weeklyOff, null);
  assert.match(readProfile({ excluded: true }, { hasLogin: true }).error, /HR Admin or the Super Admin/);
  assert.equal(readProfile({ excluded: true, excludedReason: 'Owner' }, { hasLogin: true, canSetAside: true }).value.excluded, true);
  assert.match(readProfile({}, { hasLogin: true }).error, /Nothing to save/);
});

test('employee record rules', () => {
  const today = '2026-12-09';
  assert.equal(checkProfile({ joiningDate: '2026-01-01', confirmationDate: '2026-04-01' }, { hasLogin: true, today }), '');
  assert.match(checkProfile({ joiningDate: '2026-05-01', confirmationDate: '2026-04-01' }, { hasLogin: true, today }), /confirmation date/);
  assert.match(checkProfile({ status: 'exited' }, { hasLogin: true, today }), /last working day/);
  assert.match(checkProfile({ shiftStart: '09:00' }, { hasLogin: true, today }), /both the start and the end/);
  assert.match(checkProfile({ dob: '2026-12-09' }, { hasLogin: true, today }), /date of birth/);
  assert.match(checkProfile({ excluded: true }, { hasLogin: true, today }), /why/);
  assert.match(checkProfile({ name: 'Sunita' }, { hasLogin: false, today }), /department/);
});

test('change history lists only what changed', () => {
  const before = { department: 'Sales', shiftStart: '', emergency: { name: '', relation: '', phone: '' } };
  assert.deepEqual(changedLabels(before, { department: 'Sales', shiftStart: '09:00', shiftEnd: '17:00', emergency: { name: 'Ma', relation: '', phone: '9999999999' } }), ['Timing', 'Emergency contact']);
  assert.deepEqual(changedLabels({}, { weeklyOff: null, notes: '' }), []);
});

test('settings form: every module setting, with rules across fields', () => {
  const { readSettings: read, checkSettings } = require('./utils/settings');
  assert.deepEqual(read({ lateToHalfDay: '3', pipDays: 45 }).value, { lateToHalfDay: 3, pipDays: 45 });
  assert.match(read({ pipDays: 2 }).error, /PIP length/);
  assert.match(read({ trpSelect: 1.5 }).error, /TRP select/);
  assert.equal(read({ pfRate: '12.5' }).value.pfRate, 12.5);
  assert.equal(read({ esiOn: 'true' }).value.esiOn, true);
  assert.match(read({ unmarkedDay: 'maybe' }).error, /unmarked days/);
  // Hold below advance, extend below select, weights adding to 100 (checked against the saved settings).
  assert.match(read({ ivHold: 80 }).error, /hold score must be below/);
  assert.equal(read({ ivHold: 80, ivAdvance: 85 }).error, undefined);
  assert.match(read({ trpExtend: 70 }).error, /extend score must be below/);
  assert.match(read({ ivCommonWeight: 50 }).error, /add up to 100/);
  assert.equal(read({ ivCommonWeight: 50, ivRoleWeight: 50 }).error, undefined);
  assert.match(read({ wKpi: 70 }).error, /performance weights/);
  assert.equal(read({ wKpi: 70, wFeedback: 10 }).error, undefined);
  assert.match(read({ wKpi: 70 }, { ...settings, wAttendance: 10, wFeedback: 10, wKpi: 80 }).error, /performance weights/);
  assert.equal(read({ wKpi: 80 }, { ...settings, wAttendance: 10, wFeedback: 10 }).error, undefined);
  assert.equal(checkSettings(settings), '', 'the defaults pass');
});

test('settings form: leave types', () => {
  const { readSettings: read } = require('./utils/settings');
  const ok = read({ leaveTypes: [{ code: 'cl', name: 'Casual leave', daysPerYear: '12', paid: true }, { code: 'LOP', name: 'Leave without pay', daysPerYear: 0, paid: false }] });
  assert.deepEqual(ok.value.leaveTypes, [{ code: 'CL', name: 'Casual leave', daysPerYear: 12, paid: true }, { code: 'LOP', name: 'Leave without pay', daysPerYear: 0, paid: false }]);
  assert.match(read({ leaveTypes: [] }).error, /at least one leave type/);
  assert.match(read({ leaveTypes: [{ code: 'C', name: 'X' }] }).error, /code of 2 to 6/);
  assert.match(read({ leaveTypes: [{ code: 'CL', name: 'A' }, { code: 'cl', name: 'B' }] }).error, /twice/);
  assert.match(read({ leaveTypes: [{ code: 'CL', name: '' }] }).error, /Name the leave type CL/);
  assert.match(read({ leaveTypes: [{ code: 'CL', name: 'A', daysPerYear: 400 }] }).error, /Days a year/);
});
