// Clinic time. Every day, cutoff and report of the Daily Work system is in India time (Asia/Kolkata); the database
// keeps moments in UTC as everywhere else.
const IST_OFFSET_MS = 330 * 60000;
const DAY_MS = 86400000;

const isDay = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''));
const isTime = (value) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(value || ''));
// 'YYYY-MM-DD' of a moment, as the clinic's wall calendar reads it.
const dayOf = (date = new Date()) => new Date(new Date(date).getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
// The moment of a clinic day and clock time.
const atIst = (day, time = '00:00') => new Date(`${day}T${time}:00+05:30`);
const rangeOf = (day) => { const from = atIst(day); return { from, to: new Date(from.getTime() + DAY_MS) }; };
const addDays = (day, n) => dayOf(new Date(atIst(day, '12:00').getTime() + n * DAY_MS));
// 0 Sunday ... 6 Saturday
const weekdayOf = (day) => new Date(`${day}T12:00:00Z`).getUTCDay();
// 'HH:MM' on the clinic's clock.
const clockOf = (date) => new Date(new Date(date).getTime() + IST_OFFSET_MS).toISOString().slice(11, 16);

module.exports = { DAY_MS, isDay, isTime, dayOf, atIst, rangeOf, addDays, weekdayOf, clockOf };
