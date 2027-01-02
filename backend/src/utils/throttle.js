// Runs `fn` at once when it has not run for `ms`. Calls that come sooner are joined into one run at the end of the
// wait, so the last change is never lost. Used for the live "pending work changed" signal: one save is told at once,
// a busy minute of saves is told a few times, not after every save (each signal makes every open page ask again).
const leadingTrailing = (fn, ms, { now = Date.now, setTimer = setTimeout } = {}) => {
  let last = -Infinity;
  let timer = null;
  const run = () => { last = now(); timer = null; fn(); };
  return () => {
    if (timer) return;
    const wait = ms - (now() - last);
    if (wait <= 0) { run(); return; }
    timer = setTimer(run, wait);
    timer?.unref?.();
  };
};

module.exports = { leadingTrailing };
