// The day KRA & KPI counting starts: 22 December 2026, the day it was switched on (asked that day: "1 jan se nhi avi
// se start kardo but ... new work pe aaj se ... aaj se pehle waale pending pe nhi").
//   - Nothing before this day is counted and no scorecard is made for an earlier month. The month it starts in is
//     counted from this day on, and a monthly target is cut down to those days (facts.periodOf, service.scored).
//   - Work that was already pending before this day is not held against anyone: a record whose planned day or
//     deadline is before the start is never counted as "late" or "not done" (measures.js, facts.js).
// PERFORMANCE_START_DAY (YYYY-MM-DD) in the environment moves it, for trying the pages on a test database.
const { dayOf } = require('../daily/time');

const given = String(process.env.PERFORMANCE_START_DAY || '').trim();
const START_DAY = /^\d{4}-\d{2}-\d{2}$/.test(given) ? given : '2026-12-22';
const START_MONTH = START_DAY.slice(0, 7);
const hasStarted = (now = new Date()) => dayOf(now) >= START_DAY;

module.exports = { START_DAY, START_MONTH, hasStarted };
