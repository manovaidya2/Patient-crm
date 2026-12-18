// Staff marking their own day (asked 2026-12-09: "wha wo mark karenge start time and end time", built 2026-12-10):
// the pure rules, kept apart so they are tested without a database.
const { minutesOf } = require('../../utils/input');
const R = require('./rules');

// The clock in the clinic's time zone, 'HH:MM' (the server's time, never the browser's).
const clockNow = (now = new Date()) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);

// What "Start day" does, given today's mark (or none). Returns { error } or { code, note }.
// A full-day leave stays a leave (HR changes it); a worked weekly off or holiday becomes a worked day with a note.
const planStart = ({ mark, inTime, shiftStart, graceMinutes, offToday }) => {
  if (mark?.inTime) return { error: `You already started your day at ${mark.inTime}.` };
  if (mark && ['V', 'U'].includes(mark.code) && !mark.half) return { error: 'You are on leave today. If you came in, ask HR to change it.' };
  if (mark && mark.code === 'A') return { error: 'HR has marked you absent today. If you came in, ask HR to change it.' };
  const code = R.lateCode(inTime, shiftStart, graceMinutes);
  const note = offToday ? `Worked on ${offToday === 'O' ? 'a holiday' : 'the weekly off'}` : '';
  return { code, note };
};

// What "End day" does. Returns { error } or {}.
const planEnd = ({ mark, outTime }) => {
  if (!mark?.inTime) return { error: 'Start your day first.' };
  if (mark.outTime) return { error: `You already ended your day at ${mark.outTime}.` };
  if (minutesOf(outTime) <= minutesOf(mark.inTime)) return { error: 'Your day can end only after the minute it started.' };
  return {};
};

// Minutes between two clocks as "8 h 05 min".
const workedText = (inTime, outTime) => {
  if (!inTime || !outTime) return '';
  const minutes = Math.max(0, minutesOf(outTime) - minutesOf(inTime));
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
};

module.exports = { clockNow, planStart, planEnd, workedText };
