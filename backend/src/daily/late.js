// A report of the system that was taken after its time (the server was off at 10:30, so the 10:30 report is made at
// 12:40). What was DONE by the report time is still known exactly, because every record carries its own time. What
// there was TO DO at that time cannot be read back, so it is worked out from now: the work still open now, plus the
// work that got done since the report time (it was still to do then). Work that only arrived after the report time
// is counted with it; the report says that it was taken late. Pure rules (no database), tested in late.test.js.
const { isOldWork } = require('./rules');
const { isPairedWork, totalOf, percent, SHEET_RULES } = require('./sheet');

// The count sheet of the report time.
//   now   the sheet of the day as it stands now (everything done today, and the open work)
//   then  the sheet of what was done by the report time (no open work, so without "of how many")
// Each row: "to do" as it is known now, "done" as it was at the report time, the rest is what was left then.
const sheetAt = (now, then, takenAt) => {
  const was = new Map((then.rows || []).map((r) => [r.key, r]));
  const seen = new Set();
  const rows = [];
  for (const r of now.rows || []) {
    const t = was.get(r.key); seen.add(r.key);
    // Work that is only counted when done (calls, bookings): what was done by the report time, if any.
    if (r.todo === null) { if (t) rows.push(t); continue; }
    const done = Math.min(t?.done || 0, r.todo); const oldDone = t?.oldDone || 0;
    rows.push({ ...r, done, left: r.todo - done, pct: percent(done, r.todo), oldDone, oldLeft: Math.max(0, (r.oldLeft || 0) + (r.oldDone || 0) - oldDone) });
  }
  for (const t of then.rows || []) if (!seen.has(t.key)) rows.push(t);
  rows.sort((a, b) => a.order - b.order);
  return { rows, total: totalOf(rows), rules: SHEET_RULES, pendingKnown: true, lateAt: takenAt, unread: now.unread || [], unavailable: then.unavailable || [] };
};

// The open work of the report time, as a report keeps it.
//   kept  the open work as it stands now ({ total, today, before, nodate, list ... })
//   log   the day's log as it stands now (rules.logOf)
// Work of the CRM that was finished after the report time is put back in the list, each with the time it got done.
const openAt = ({ kept, log = [], role, asOf, day, takenAt }) => {
  const from = new Date(asOf).getTime();
  const since = log.filter((r) => r.source === 'crm' && r.at && new Date(r.at).getTime() > from && isPairedWork(role, r));
  const items = since.map((r) => ({
    group: isOldWork(r, day) ? 'before' : 'today', page: '', step: r.what || '', key: `done:${r.id}`, title: r.title || '', detail: r.detail || '',
    due: r.due || r.came || null, since: !r.due && Boolean(r.came), href: r.href || '', doneAt: r.at,
  }));
  const count = (group) => items.filter((i) => i.group === group).length;
  const before = (kept.before || 0) + count('before');
  const list = [...items, ...(kept.list || [])].sort((a, b) => (a.due ? new Date(a.due) : Infinity) - (b.due ? new Date(b.due) : Infinity));
  return { ...kept, total: (kept.total || 0) + items.length, today: (kept.today || 0) + count('today'), before, overdue: before, list, late: takenAt };
};

module.exports = { sheetAt, openAt };
