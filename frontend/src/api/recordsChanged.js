// The server's live "records changed" message (backend realtime/recordSignal.js): { items: [[kind, id], [kind], ...] }
// or { all: true }. It carries which record changed, never the record. `null` stands for "the live connection has
// just come up": anything may have been missed while it was down.
// kinds: patient, purchase-order, medicine-job, stock-item, care-session, appointment.

// Does the message touch one of `wanted`? [kind] = any record of that kind; [kind, id] = that record only (an id not
// known yet matches nothing).
export const touches = (payload, wanted = []) => {
  if (!payload || payload.all) return true;
  return (payload.items || []).some(([kind, id]) => wanted.some((want) => want[0] === kind
    && (want.length === 1 || (want[1] != null && want[1] !== '' && (id == null || String(want[1]) === String(id))))));
};

// Joins a run of calls into one: `fn` runs `waitMs` after the first call of a run, and never again within `everyMs`
// of its last run (a later call is kept and run when that time is over). cancel() drops a run that is waiting.
export const joiner = (fn, { waitMs = 400, everyMs = 0, now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout } = {}) => {
  let timer = null;
  let last = -Infinity;
  const call = () => {
    if (timer !== null) return;
    timer = setTimer(() => { timer = null; last = now(); fn(); }, Math.max(waitMs, everyMs - (now() - last)));
  };
  call.cancel = () => { if (timer !== null) clearTimer(timer); timer = null; };
  return call;
};
