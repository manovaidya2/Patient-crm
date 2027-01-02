const input = require('./input');
const { defaultDepartments } = require('../connectors');

// What applies until HR Settings is saved the first time. Wednesday off: the clinic is closed that day.
const DEFAULTS = Object.freeze({
  shiftStart: '10:00', shiftEnd: '19:00', graceMinutes: 10, weeklyOff: 3, probationDays: 90,
  lateToHalfDay: 3, unmarkedDay: 'paid', absentFrom: '',
  shortLeaveUntilMinutes: 120, halfDayUntilMinutes: 240, halfDayLeaveAfterMinutes: 210, earlyShortLeaveMinutes: 120, shortLeavesFree: 1, halfDaysFree: 1, shortLeaveCutDays: 0.25, lunchMinutes: 45, teaMinutes: 15, fullDayHours: 8, absentBelowHours: 3, halfDayFrom: 'salary', leaveBlockAfter: 2, leaveBlockType: 'CL',
  trpDays: 2, trpSelect: 70, trpExtend: 55, noticeProbationDays: 15, noticeConfirmedDays: 30, incrementMonths: 12, minTenureMonths: 6, pipDays: 30,
  ivAdvance: 75, ivHold: 60, ivMinRated: 6, ivCommonWeight: 40, ivRoleWeight: 60,
  wKpi: 60, wAttendance: 20, wFeedback: 20,
  pfOn: false, pfRate: 12, esiOn: false, esiRate: 0.75, esiCeiling: 21000,
});
const DEFAULT_LEAVE_TYPES = [
  // Only casual leave (asked 2026-12-17: "sick leave kuch nhi hain sirf casual leave hain har mahine ek"): one a month,
  // earned month by month, the year starting again in January.
  { code: 'CL', name: 'Casual leave', daysPerYear: 12, paid: true },
];
// A number setting: the saved value when there is one, else the default.
const numberOr = (doc, key) => (Number.isFinite(doc?.[key]) ? doc[key] : DEFAULTS[key]);
const boolOr = (doc, key) => (typeof doc?.[key] === 'boolean' ? doc[key] : DEFAULTS[key]);
// Departments that have no role of their own in any system (staff without a login).
const EXTRA_DEPARTMENTS = ['Accounts', 'Housekeeping & Support'];

const sortHolidays = (holidays) => [...holidays].sort((a, b) => a.date.localeCompare(b.date));

// The settings as the pages use them, from the saved record (or none).
const viewSettings = (doc) => ({
  shiftStart: doc?.shiftStart || DEFAULTS.shiftStart,
  shiftEnd: doc?.shiftEnd || DEFAULTS.shiftEnd,
  graceMinutes: Number.isFinite(doc?.graceMinutes) ? doc.graceMinutes : DEFAULTS.graceMinutes,
  weeklyOff: Number.isInteger(doc?.weeklyOff) ? doc.weeklyOff : DEFAULTS.weeklyOff,
  probationDays: Number.isFinite(doc?.probationDays) ? doc.probationDays : DEFAULTS.probationDays,
  departments: doc?.departments?.length ? [...doc.departments] : [...defaultDepartments(), ...EXTRA_DEPARTMENTS],
  holidays: sortHolidays((doc?.holidays || []).map(({ date, name }) => ({ date, name }))),
  leaveTypes: doc?.leaveTypes?.length ? doc.leaveTypes.map(({ code, name, daysPerYear, paid }) => ({ code, name, daysPerYear, paid: paid !== false })) : DEFAULT_LEAVE_TYPES.map((t) => ({ ...t })),
  unmarkedDay: doc?.unmarkedDay || DEFAULTS.unmarkedDay,
  absentFrom: doc?.absentFrom || DEFAULTS.absentFrom,
  officeNetworks: (doc?.officeNetworks || []).map(({ key, ip, name, addedByName, addedAt }) => ({ key, ip, name, addedByName, addedAt })),
  officeNetworkOnly: Boolean(doc?.officeNetworkOnly),
  halfDayFrom: doc?.halfDayFrom || DEFAULTS.halfDayFrom,
  leaveBlockType: doc?.leaveBlockType || DEFAULTS.leaveBlockType,
  ...Object.fromEntries(['shortLeaveUntilMinutes', 'halfDayUntilMinutes', 'halfDayLeaveAfterMinutes', 'halfDaysFree', 'shortLeaveCutDays', 'earlyShortLeaveMinutes', 'shortLeavesFree', 'lunchMinutes', 'teaMinutes', 'fullDayHours', 'absentBelowHours', 'leaveBlockAfter', 'lateToHalfDay', 'trpDays', 'trpSelect', 'trpExtend', 'noticeProbationDays', 'noticeConfirmedDays', 'incrementMonths', 'minTenureMonths', 'pipDays', 'ivAdvance', 'ivHold', 'ivMinRated', 'ivCommonWeight', 'ivRoleWeight', 'wKpi', 'wAttendance', 'wFeedback', 'pfRate', 'esiRate', 'esiCeiling'].map((key) => [key, numberOr(doc, key)])),
  pfOn: boolOr(doc, 'pfOn'),
  esiOn: boolOr(doc, 'esiOn'),
  saved: Boolean(doc),
  updatedByName: doc?.updatedByName || '',
  updatedAt: doc?.updatedAt || null,
});

// Whole-number (or decimal) settings: [key, min, max, message, decimals allowed].
const NUMBER_RULES = [
  ['lateToHalfDay', 0, 31, 'Late marks for a half day: a number from 0 to 31 (0 = never)'],
  ['shortLeaveUntilMinutes', 0, 720, 'Short leave until: minutes after the shift start, 0 to 720'],
  ['halfDayUntilMinutes', 0, 1440, 'Half day until: minutes after the shift start, 0 to 1440'],
  ['halfDayLeaveAfterMinutes', 0, 1440, 'Half day by leaving early: minutes after the shift start, 0 to 1440'],
  ['halfDaysFree', 0, 31, 'Free half days a month: a number from 0 to 31'],
  ['shortLeaveCutDays', 0, 1, 'Pay cut of a short leave: part of a day from 0 to 1 (0.25 = a quarter)', true],
  ['earlyShortLeaveMinutes', 0, 720, 'Leaving early: minutes before the shift end, 0 to 720'],
  ['shortLeavesFree', 0, 31, 'Free short leaves a month: a number from 0 to 31'],
  ['lunchMinutes', 0, 240, 'Lunch: minutes from 0 to 240'],
  ['teaMinutes', 0, 120, 'Tea break: minutes from 0 to 120'],
  ['fullDayHours', 1, 24, 'Full day: hours from 1 to 24', true],
  ['absentBelowHours', 0, 24, 'Absent below: hours from 0 to 24', true],
  ['leaveBlockAfter', 0, 31, 'Close leave applying after: days from 0 to 31 (0 = never)'],
  ['trpDays', 0, 30, 'TRP days: a number from 0 to 30'],
  ['trpSelect', 1, 100, 'TRP select score: a percent from 1 to 100'],
  ['trpExtend', 0, 100, 'TRP extend score: a percent from 0 to 100'],
  ['noticeProbationDays', 0, 180, 'Notice during probation: days from 0 to 180'],
  ['noticeConfirmedDays', 0, 180, 'Notice after confirmation: days from 0 to 180'],
  ['incrementMonths', 1, 60, 'Increment cycle: months from 1 to 60'],
  ['minTenureMonths', 0, 60, 'Minimum service for an increment: months from 0 to 60'],
  ['pipDays', 7, 180, 'PIP length: days from 7 to 180'],
  ['ivAdvance', 1, 100, 'Interview advance score: a percent from 1 to 100'],
  ['ivHold', 0, 100, 'Interview hold score: a percent from 0 to 100'],
  ['ivMinRated', 1, 50, 'Questions to rate before a decision: a number from 1 to 50'],
  ['ivCommonWeight', 0, 100, 'Common questions weight: a percent from 0 to 100'],
  ['ivRoleWeight', 0, 100, 'Position questions weight: a percent from 0 to 100'],
  ['wKpi', 0, 100, 'KPI weight: a percent from 0 to 100'],
  ['wAttendance', 0, 100, 'Attendance weight: a percent from 0 to 100'],
  ['wFeedback', 0, 100, 'Feedback weight: a percent from 0 to 100'],
  ['pfRate', 0, 100, 'PF rate: a percent from 0 to 100', true],
  ['esiRate', 0, 100, 'ESI rate: a percent from 0 to 100', true],
  ['esiCeiling', 0, 10000000, 'ESI gross ceiling: rupees, 0 or more'],
];
const readNumber = (raw, min, max, decimals) => {
  if (raw === '' || raw === null || raw === undefined) return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min || n > max) return undefined;
  if (!decimals && !Number.isInteger(n)) return undefined;
  return decimals ? Math.round(n * 100) / 100 : n;
};

// The leave types table: code (2-6 capitals or digits, unique), name, days a year, paid or not.
const readLeaveTypes = (rows) => {
  if (!Array.isArray(rows)) return { error: 'Send the list of leave types' };
  if (!rows.length) return { error: 'Keep at least one leave type' };
  if (rows.length > 20) return { error: 'That is too many leave types (20 at most)' };
  const seen = new Set();
  const list = [];
  for (const row of rows) {
    const code = input.text(row?.code, 6).toUpperCase();
    const name = input.text(row?.name, 60);
    if (!/^[A-Z0-9]{2,6}$/.test(code)) return { error: 'Each leave type needs a code of 2 to 6 letters or numbers (e.g. CL)' };
    if (seen.has(code)) return { error: `Leave code ${code} is in the list twice` };
    if (!name) return { error: `Name the leave type ${code}` };
    const days = readNumber(row?.daysPerYear ?? 0, 0, 365, true);
    if (days === undefined) return { error: `Days a year for ${code}: a number from 0 to 365` };
    seen.add(code);
    list.push({ code, name, daysPerYear: days, paid: row?.paid !== false && row?.paid !== 'false' });
  }
  return { value: list };
};

// Rules across settings, on the settings as they will be after saving. Returns '' or the problem.
const checkSettings = (s) => {
  if (s.shortLeaveUntilMinutes < s.graceMinutes) return 'Short leave must end after the grace minutes';
  if (s.halfDayUntilMinutes < s.shortLeaveUntilMinutes) return 'The half-day limit must be after the short-leave limit';
  if (s.absentBelowHours >= s.fullDayHours) return 'The hours for Absent must be below the full-day hours';
  if (s.ivHold >= s.ivAdvance) return 'The interview hold score must be below the advance score';
  if (s.trpExtend >= s.trpSelect) return 'The TRP extend score must be below the select score';
  if (s.ivCommonWeight + s.ivRoleWeight !== 100) return 'Common and position question weights must add up to 100';
  if (s.unmarkedDay === 'absent' && !s.absentFrom) return 'Choose the day from which a day with nothing marked is Absent';
  if (s.wKpi + s.wAttendance + s.wFeedback !== 100) return 'The performance weights (KPI, attendance, feedback) must add up to 100';
  return '';
};

// Reads the settings form. `current`: the settings now (viewSettings), to check rules across fields.
// Returns { value } with only the fields that were sent, or { error }.
const readSettings = (body = {}, current = viewSettings(null)) => {
  const value = {};
  if (body.shiftStart !== undefined || body.shiftEnd !== undefined) {
    const start = input.time(body.shiftStart);
    const end = input.time(body.shiftEnd);
    if (!start || !end) return { error: 'Enter the office start and end time' };
    if (input.minutesOf(end) <= input.minutesOf(start)) return { error: 'The office end time must be after the start time' };
    Object.assign(value, { shiftStart: start, shiftEnd: end });
  }
  if (body.graceMinutes !== undefined) {
    const grace = input.wholeNumber(body.graceMinutes, 0, 120);
    if (grace === undefined || grace === null) return { error: 'Grace time is a number of minutes from 0 to 120' };
    value.graceMinutes = grace;
  }
  if (body.weeklyOff !== undefined) {
    const off = input.wholeNumber(body.weeklyOff, 0, 6);
    if (off === undefined || off === null) return { error: 'Choose the weekly off day' };
    value.weeklyOff = off;
  }
  if (body.probationDays !== undefined) {
    const days = input.wholeNumber(body.probationDays, 0, 365);
    if (days === undefined || days === null) return { error: 'Probation is a number of days from 0 to 365' };
    value.probationDays = days;
  }
  if (body.departments !== undefined) {
    if (!Array.isArray(body.departments)) return { error: 'Send the list of departments' };
    const seen = new Set();
    const departments = body.departments.map((name) => input.text(name, 60)).filter((name) => {
      const key = name.toLowerCase();
      if (!name || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    if (!departments.length) return { error: 'Keep at least one department' };
    if (departments.length > 60) return { error: 'That is too many departments (60 at most)' };
    value.departments = departments;
  }
  if (body.holidays !== undefined) {
    if (!Array.isArray(body.holidays)) return { error: 'Send the list of holidays' };
    if (body.holidays.length > 200) return { error: 'That is too many holidays (200 at most)' };
    const byDate = new Map();
    for (const row of body.holidays) {
      const date = input.day(row?.date);
      const name = input.text(row?.name, 80);
      if (!date) return { error: 'Every holiday needs a date' };
      if (!name) return { error: `Name the holiday on ${date}` };
      if (byDate.has(date)) return { error: `${date} is in the holiday list twice` };
      byDate.set(date, { date, name });
    }
    value.holidays = sortHolidays([...byDate.values()]);
  }
  for (const [key, min, max, message, decimals] of NUMBER_RULES) {
    if (body[key] === undefined) continue;
    const n = readNumber(body[key], min, max, decimals);
    if (n === undefined) return { error: message };
    value[key] = n;
  }
  for (const key of ['pfOn', 'esiOn']) {
    if (body[key] !== undefined) value[key] = body[key] === true || body[key] === 'true';
  }
  if (body.halfDayFrom !== undefined) {
    if (!['leave', 'salary'].includes(body.halfDayFrom)) return { error: 'Choose where a half day is taken from: leave balance or salary' };
    value.halfDayFrom = body.halfDayFrom;
  }
  if (body.leaveBlockType !== undefined) {
    const code = String(body.leaveBlockType || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{2,6}$/.test(code)) return { error: 'Choose the leave type that closes leave applying' };
    value.leaveBlockType = code;
  }
  if (body.unmarkedDay !== undefined) {
    if (!['paid', 'unpaid', 'absent'].includes(body.unmarkedDay)) return { error: 'Choose how unmarked days count in payroll' };
    value.unmarkedDay = body.unmarkedDay;
  }
  if (body.absentFrom !== undefined) {
    const from = body.absentFrom ? input.day(body.absentFrom) : '';
    if (from === null || from === undefined) return { error: 'Choose the day from which a day with nothing marked is Absent' };
    value.absentFrom = from;
  }
  if (body.leaveTypes !== undefined) {
    const read = readLeaveTypes(body.leaveTypes);
    if (read.error) return { error: read.error };
    value.leaveTypes = read.value;
  }
  if (!Object.keys(value).length) return { error: 'Nothing to save' };
  const problem = checkSettings({ ...current, ...value });
  if (problem) return { error: problem };
  return { value };
};

module.exports = { DEFAULTS, DEFAULT_LEAVE_TYPES, viewSettings, readSettings, checkSettings };
