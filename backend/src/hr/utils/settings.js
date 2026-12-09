const input = require('./input');
const { defaultDepartments } = require('../connectors');

// What applies until HR Settings is saved the first time. Wednesday off: the clinic is closed that day.
const DEFAULTS = Object.freeze({ shiftStart: '10:00', shiftEnd: '19:00', graceMinutes: 10, weeklyOff: 3, probationDays: 90 });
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
  saved: Boolean(doc),
  updatedByName: doc?.updatedByName || '',
  updatedAt: doc?.updatedAt || null,
});

// Reads the settings form. Returns { value } with only the fields that were sent, or { error }.
const readSettings = (body = {}) => {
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
  if (!Object.keys(value).length) return { error: 'Nothing to save' };
  return { value };
};

module.exports = { DEFAULTS, viewSettings, readSettings };
