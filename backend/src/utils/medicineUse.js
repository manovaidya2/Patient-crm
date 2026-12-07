// The Medicine Use sheet: what went out of Stocks on a day, a week or a month, read straight from the stock ledger
// (nothing is typed on the sheet). "Used" is every stock entry that drew an item (preparation of a medicine job, or a
// "stock reduced" entry on the Stocks page); "returned" is what came back (a reverted preparation, a return entry).
const IST_MS = 330 * 60000;
const DAY_MS = 86400000;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const USE_TYPES = ['consume', 'return'];
const PERIODS = ['day', 'week', 'month'];
const round = (n) => Math.round(n * 1000) / 1000;
const fail = (message, statusCode = 400) => { throw Object.assign(new Error(message), { statusCode }); };

// India days as 'YYYY-MM-DD'.
const dayOf = (date) => new Date(new Date(date).getTime() + IST_MS).toISOString().slice(0, 10);
const dayStart = (day) => new Date(`${day}T00:00:00.000+05:30`);
const addDays = (day, n) => dayOf(new Date(dayStart(day).getTime() + n * DAY_MS));
const validDay = (day) => DAY.test(String(day || '')) && !Number.isNaN(dayStart(day).getTime()) && dayOf(dayStart(day)) === day;

// The days of a period around a day: that day, its Monday-to-Sunday week, or its calendar month.
function rangeFor(period, day) {
  if (!PERIODS.includes(period)) fail('Choose day, week or month');
  if (!validDay(day)) fail('Enter a valid date');
  let from = day; let to = day;
  if (period === 'week') {
    const weekday = new Date(`${day}T12:00:00.000Z`).getUTCDay(); // 0 = Sunday
    from = addDays(day, -((weekday + 6) % 7));
    to = addDays(from, 6);
  } else if (period === 'month') {
    const [y, m] = day.split('-').map(Number);
    from = `${day.slice(0, 8)}01`;
    to = `${day.slice(0, 8)}${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
  }
  const days = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  return { period, day, from, to, days, start: dayStart(from), end: dayStart(addDays(to, 1)), previous: period === 'month' ? addDays(from, -1) : addDays(day, period === 'week' ? -7 : -1), next: period === 'month' ? addDays(to, 1) : addDays(day, period === 'week' ? 7 : 1) };
}

const KIND_ORDER = { medicine: 0, component: 1, packing: 2 };

// One row per stock item for the ledger rows of a period.
// txs: [{ item, code, type, quantity, job, via, createdAt }]; items: Stocks items; returns rows sorted for the sheet.
function useRows(txs = [], items = []) {
  const byId = new Map(items.map((i) => [String(i._id), i]));
  const rows = new Map();
  for (const t of txs) {
    if (!USE_TYPES.includes(t.type)) continue;
    const key = String(t.item);
    const item = byId.get(key);
    const row = rows.get(key) || { itemId: key, code: item?.code || t.code || '', name: item?.name || t.code || '', kind: item?.kind || 'medicine', unit: item?.unit || '', inStock: item ? Number(item.currentStock || 0) : null, used: 0, returned: 0, entries: 0, jobs: new Set(), other: 0, with: new Set(), lastAt: null };
    const quantity = Number(t.quantity) || 0;
    if (t.type === 'consume') row.used = round(row.used + quantity); else row.returned = round(row.returned + quantity);
    row.entries += 1;
    if (t.job) row.jobs.add(String(t.job)); else row.other += 1;
    // A component drawn with a medicine by its formula says which medicine ("... (formula of GH-NM-1)").
    const formulaOf = /\(formula of ([^)]+)\)\s*$/.exec(t.via || '');
    if (formulaOf) row.with.add(formulaOf[1]); else if (t.via) row.with.add(String(t.via).split(' ')[0]);
    if (!row.lastAt || new Date(t.createdAt) > new Date(row.lastAt)) row.lastAt = t.createdAt;
    rows.set(key, row);
  }
  return [...rows.values()]
    .map((r) => ({ itemId: r.itemId, code: r.code, name: r.name, kind: r.kind, unit: r.unit, inStock: r.inStock, used: r.used, returned: r.returned, net: round(r.used - r.returned), entries: r.entries, patients: r.jobs.size, otherEntries: r.other, withMedicines: [...r.with], lastAt: r.lastAt }))
    .sort((a, b) => (KIND_ORDER[a.kind] ?? 9) - (KIND_ORDER[b.kind] ?? 9) || b.net - a.net || String(a.code).localeCompare(String(b.code)));
}

const stampView = (s) => (s?.at ? { at: new Date(s.at).toISOString(), byName: s.byName || '', byRole: s.byRole || '', note: s.note || '', entries: s.entries || 0, items: s.items || 0 } : null);

// The two checks of one day against that day's ledger rows. A stock entry made after a check puts that check out of
// date (it has to be done again); so does a verification made after the doctor's re-verification.
function checkState(check, dayTxs = [], { day, today } = {}) {
  const uses = dayTxs.filter((t) => USE_TYPES.includes(t.type));
  const after = (stamp) => (stamp?.at ? uses.filter((t) => new Date(t.createdAt) > new Date(stamp.at)).length : 0);
  const verified = stampView(check?.verified);
  const reverified = stampView(check?.reverified);
  const changedAfterVerify = after(check?.verified);
  const verifyValid = Boolean(verified) && !changedAfterVerify;
  const changedAfterReverify = reverified ? after(check?.reverified) + (verified && new Date(verified.at) > new Date(reverified.at) ? 1 : 0) : 0;
  const reverifyValid = Boolean(reverified) && verifyValid && !changedAfterReverify;
  const status = reverifyValid ? 'reverified' : verifyValid ? 'verified' : uses.length || verified ? 'pending' : 'empty';
  return {
    day, entries: uses.length, items: new Set(uses.map((t) => String(t.item))).size, jobs: new Set(uses.filter((t) => t.job).map((t) => String(t.job))).size,
    verified, reverified, changedAfterVerify, changedAfterReverify, status, future: Boolean(today && day > today),
  };
}

// The sheet of a period: its rows, the check of every day in it and the totals on top.
function buildSheet({ range, txs = [], items = [], checks = [], today }) {
  const byDay = new Map(range.days.map((d) => [d, []]));
  txs.forEach((t) => { const d = dayOf(t.createdAt); if (byDay.has(d)) byDay.get(d).push(t); });
  const checkOf = new Map(checks.map((c) => [c.day, c]));
  const days = range.days.map((d) => checkState(checkOf.get(d), byDay.get(d), { day: d, today }));
  const rows = useRows(txs, items);
  const uses = txs.filter((t) => USE_TYPES.includes(t.type));
  return {
    period: range.period, day: range.day, from: range.from, to: range.to, previous: range.previous, next: range.next, today,
    rows, days,
    totals: { items: rows.length, entries: uses.length, patients: new Set(uses.filter((t) => t.job).map((t) => String(t.job))).size, medicines: rows.filter((r) => r.kind === 'medicine').length, components: rows.filter((r) => r.kind === 'component').length },
  };
}

// The ledger rows of one item, newest first, each with the patient whose medicine it went into.
function historyRows(txs = [], jobs = []) {
  const jobOf = new Map(jobs.map((j) => [String(j._id), j]));
  return txs.filter((t) => USE_TYPES.includes(t.type)).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).map((t) => {
    const job = t.job ? jobOf.get(String(t.job)) : null;
    return {
      id: String(t._id), at: new Date(t.createdAt).toISOString(), day: dayOf(t.createdAt), type: t.type, quantity: Number(t.quantity) || 0, before: t.before, after: t.after,
      jobId: t.job ? String(t.job) : '', patientName: job?.patientName || '', patientCode: job?.patientCode || '', poNumber: job?.poNumber || '', phase: job?.phase ?? null,
      // An entry made on the Stocks page (no job): its reason is the note.
      ref: job ? '' : t.ref || '', via: t.via || '', note: t.note || '', byName: t.byName || '', byRole: t.byRole || '',
    };
  });
}

module.exports = { USE_TYPES, PERIODS, dayOf, dayStart, addDays, validDay, rangeFor, useRows, checkState, buildSheet, historyRows };
