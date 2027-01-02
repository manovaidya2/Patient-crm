// Calendar days as 'YYYY-MM-DD' strings, in the clinic's time (India), whatever the server's own clock zone is.
const today = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
const toUtc = (dayString) => { const [y, m, d] = dayString.split('-').map(Number); return Date.UTC(y, m - 1, d); };
const addDays = (dayString, count) => new Date(toUtc(dayString) + count * 86400000).toISOString().slice(0, 10);
// Whole days from `from` to `to` (negative when `to` is earlier).
const daysBetween = (from, to) => Math.round((toUtc(to) - toUtc(from)) / 86400000);
const weekdayOf = (dayString) => new Date(toUtc(dayString)).getUTCDay();

module.exports = { today, addDays, daysBetween, weekdayOf };
