// Takes the day's reports by itself. Every minute it asks "is a report due that is not taken yet?" - so it is safe to
// run twice, and a server that was down at the report time catches up when it is back (with the numbers as of the
// report time, because every record carries its own time).
const { runDue, closeDays } = require('./service');

const tick = () => { runDue(); closeDays(); };

let timer = null;
const start = () => {
  if (timer || process.env.NODE_ENV === 'test') return;
  timer = setInterval(tick, 60 * 1000);
  timer.unref?.();
  setTimeout(tick, 15 * 1000).unref?.();
};
const stop = () => { if (timer) clearInterval(timer); timer = null; };

module.exports = { start, stop };
