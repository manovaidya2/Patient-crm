// The small rules of Daily Work, kept free of the database so they can be tested alone.
const { atIst, clockOf, dayOf, weekdayOf } = require('./time');

const DEFAULT_SLOTS = [
  { key: 'morning', label: 'Morning report', time: '10:30' },
  { key: 'midday', label: 'Midday report', time: '14:30' },
];
const ITEM_LIMIT = 150;

// Settings as the code uses them (a missing document or field falls back to the defaults).
const settingsView = (doc) => ({
  slots: (doc?.slots?.length ? doc.slots : DEFAULT_SLOTS).map((s) => ({ key: s.key, label: s.label, time: s.time })).sort((a, b) => a.time.localeCompare(b.time)),
  eod: { time: doc?.eod?.time || '19:00', graceMinutes: Number.isFinite(doc?.eod?.graceMinutes) ? doc.eod.graceMinutes : 30 },
  weeklyOff: Array.isArray(doc?.weeklyOff) ? doc.weeklyOff : [3],
});

// The weekdays a person is off: their own weekly off where HR has set one on their profile, else the closed days of
// the setup. `own`: 0 Sunday ... 6 Saturday, or nothing.
const offDaysOf = (settings, own) => (Number.isInteger(own) && own >= 0 && own <= 6 ? [own] : settings.weeklyOff);
const isOffDay = (day, days) => days.includes(weekdayOf(day));

// When open work came or was due, seen from a day: 'today' | 'before' (left over from an earlier day) | 'later' | 'nodate'.
const groupOf = (due, day) => { if (!due) return 'nodate'; const d = dayOf(due); return d < day ? 'before' : d > day ? 'later' : 'today'; };
// Did a finished record belong to an earlier day (planned for it, or waiting since then)?
const isOldWork = (row, day) => { const d = row.due || (row.wait ? row.came : null); return Boolean(d) && (/^\d{4}-\d{2}-\d{2}$/.test(d) ? d : dayOf(d)) < day; };

// A short, stable name for one record of a line, so the manager's mark stays on it when the day is read again.
const hash = (text) => { let h = 5381; for (const ch of String(text)) h = ((h * 33) ^ ch.codePointAt(0)) >>> 0; return h.toString(36); };
const recordId = (key, r) => `${key}|${r.at ? new Date(r.at).getTime().toString(36) : '0'}|${hash(r.title)}`;

// The records of a line counted by their kind (tag and own name of the work), each with how many of them were work of
// an earlier day ("old"). The count sheet reads these, so it stays exact when the list itself is cut to the newest.
const partsOf = (records, day = '') => {
  const parts = new Map();
  for (const r of records) {
    const id = `${r.tag || ''}|${r.what || ''}`;
    const part = parts.get(id) || { tag: r.tag || '', what: r.what || '', n: 0, old: 0 };
    part.n += 1;
    if (day && isOldWork(r, day)) part.old += 1;
    parts.set(id, part);
  }
  return [...parts.values()];
};

// A metric's records as one line of a report: the count, the split by tag and the newest records.
const lineOf = (metric, records, day = '') => {
  const sorted = [...records].sort((a, b) => new Date(b.at || 0) - new Date(a.at || 0));
  const tags = {};
  for (const r of sorted) if (r.tag) tags[r.tag] = (tags[r.tag] || 0) + 1;
  return { key: metric.key, label: metric.label, what: metric.what || metric.label, group: metric.group || 'done', live: Boolean(metric.live), noLog: Boolean(metric.noLog), count: sorted.length, tags, parts: partsOf(sorted, day), items: sorted.slice(0, ITEM_LIMIT).map((r) => ({ ...r, id: recordId(metric.key, r) })), more: Math.max(0, sorted.length - ITEM_LIMIT) };
};
// A source that could not be read: shown as "not available", never as 0.
const unavailableLine = (metric) => ({ key: metric.key, label: metric.label, group: metric.group || 'done', live: Boolean(metric.live), count: null, unavailable: true, tags: {}, items: [], more: 0 });

// What a routine entry read at a moment of the day (its history keeps every change with the time).
const entryAt = (entry, asOf) => {
  if (!entry) return { done: false, count: 0, at: null, note: '' };
  const past = (entry.history || []).filter((h) => new Date(h.at) <= asOf);
  if (!past.length) return (entry.at && new Date(entry.at) <= asOf) ? { done: entry.done, count: entry.count, at: entry.at, note: entry.note } : { done: false, count: 0, at: null, note: '' };
  const last = past[past.length - 1];
  return { done: Boolean(last.done), count: last.count || 0, at: last.at, note: entry.note || '' };
};
const routineDone = (line) => (line.kind === 'count' ? line.count > 0 : Boolean(line.done));

// Proof for work that the CRM cannot see (written down by hand, or a given task): a photo or a file, or else what was
// done in words. A few letters, or the name of the work once more, is not a proof.
const PROOF_WORDS = 10;
const isProofText = (note, what = '') => { const text = String(note || '').replace(/\s+/g, ' ').trim(); return text.length >= PROOF_WORDS && text.toLowerCase() !== String(what).replace(/\s+/g, ' ').trim().toLowerCase(); };
const proofProblem = ({ files = 0, note = '', what = '' }) => (files > 0 || isProofText(note, what) ? '' : `Proof is needed: add a photo or a file, or write the details of what you did (at least ${PROOF_WORDS} letters). Any one of the two is enough.`);


// The day as one list, first to last: what was done, for whom, when, how long it took and how long it waited.
//   source: 'crm' recorded by the CRM | 'self' written down or ticked by the person | 'task' a task given to them
const logOf = ({ numbers = [], work = [], tasks = null, routine = [] }) => {
  const rows = numbers.filter((n) => n.group !== 'due' && !n.noLog).flatMap((n) => (n.items || []).map(({ what, ...r }) => ({ ...r, key: n.key, what: what || n.what || n.label, source: 'crm' })));
  // A phone call that is already on a session's call list is shown once.
  const onSessions = new Set(rows.filter((r) => r.phone && r.key !== 'phone.calls').map((r) => r.phone));
  const crm = rows.filter((r) => !(r.key === 'phone.calls' && onSessions.has(r.phone)));
  const self = [
    ...work.map((w) => ({ id: `work:${w.id}`, key: 'self.work', at: w.at, what: w.what, title: w.who, detail: w.note, tag: '', took: w.minutes ? w.minutes * 60 : null, source: 'self', enteredAt: w.enteredAt, proof: w.proof || [], proofText: isProofText(w.note, w.what) })),
    ...routine.filter(routineDone).map((r) => ({ id: `routine:${r.item}`, key: 'self.routine', at: r.at, what: r.label, title: '', detail: r.note || '', tag: r.kind === 'count' ? String(r.count) : '', source: 'self' })),
  ];
  const given = (tasks?.done || []).map((t) => ({ id: `task:${t.id}`, key: 'task.done', at: t.doneAt, what: 'Task done', title: t.title, detail: [t.who ? `For ${t.who}` : '', t.note].filter(Boolean).join(' · '), tag: '', came: t.createdAt || null, cameWhat: `Given by ${t.byName}`, due: t.dueAt || null, began: t.startedAt || null, wait: t.createdAt ? Math.round((new Date(t.doneAt) - new Date(t.createdAt)) / 1000) : null, late: Boolean(t.late), source: 'task', proof: t.proof || [], proofText: isProofText(t.note, t.title) }));
  return [...crm, ...self, ...given].sort((a, b) => new Date(a.at || 0) - new Date(b.at || 0));
};

// ---- The checker's flags ----
// 'green' correct | 'red' wrong, or sent back and not yet sent again | 'again' sent back and sent again: look once more | '' no flag
const flagOf = (mark) => (!mark ? '' : mark.flag === 'green' ? 'green' : mark.resentAt ? 'again' : 'red');
// Is every entry of the report green?
const allGreen = (ids, marks) => { const green = new Set(marks.filter((m) => flagOf(m) === 'green').map((m) => m.key)); return ids.length > 0 && ids.every((id) => green.has(id)); };
// The flags after the person sent the report again: an entry that was sent back waits for a new look, and a green flag
// stays only on an entry that still reads the same.
const sameEntry = (a, b) => { const read = (r) => JSON.stringify([r.what, r.title || '', r.detail || '', r.tag || '', r.at ? new Date(r.at).getTime() : 0, r.took || 0, (r.proof || []).map((p) => p.url)]); return Boolean(a && b) && read(a) === read(b); };
const carryMarks = (marks, before, after, now) => {
  const old = new Map(before.map((r) => [r.id, r])); const fresh = new Map(after.map((r) => [r.id, r]));
  return marks.filter((m) => flagOf(m) !== 'green' || sameEntry(old.get(m.key), fresh.get(m.key))).map((m) => (m.back && !m.resentAt && flagOf(m) === 'red' ? { ...m, resentAt: now } : m));
};

// The headline of a day: work done (and how much of it was left over from before), calls, known time, own entries, tasks.
const summaryOf = (body, callKeys = [], day = '') => {
  const log = logOf(body);
  const calls = (body.numbers || []).filter((n) => callKeys.includes(n.key)).reduce((sum, n) => sum + (n.count || 0), 0);
  return {
    done: totalsOf(body).done, doneOld: day ? log.filter((r) => r.source === 'crm' && r.key !== 'phone.calls' && isOldWork(r, day)).length : null, calls, tookSec: log.reduce((sum, r) => sum + (r.tookInCalls ? 0 : r.took || 0), 0),
    own: (body.work || []).length, ownSec: (body.work || []).reduce((sum, w) => sum + (w.minutes || 0) * 60, 0),
    tasksDone: (body.tasks?.done || []).length, tasksOpen: body.tasks?.open || 0, tasksOverdue: body.tasks?.overdue || 0,
    unavailable: (body.numbers || []).filter((n) => n.unavailable).length,
  };
};

// Is an end-of-day report late, and by how many minutes? Due at eod.time of its own day, plus the grace. On a closed
// day or a leave day a report is the person's own choice, so it is never late.
const lateness = (day, eod, sentAt, optional = false) => {
  if (optional) return { late: false, lateByMinutes: 0 };
  const limit = atIst(day, eod.time).getTime() + eod.graceMinutes * 60000;
  const minutes = Math.floor((new Date(sentAt).getTime() - limit) / 60000);
  return minutes > 0 ? { late: true, lateByMinutes: minutes } : { late: false, lateByMinutes: 0 };
};
// The end-of-day report can be sent once the last report of the day by the system has been taken.
const eodOpensAt = (day, settings) => atIst(day, settings.slots.length ? settings.slots[settings.slots.length - 1].time : '12:00');

// The counts of a report: work done, routine items done of how many, entries with a red flag.
const totalsOf = (report) => {
  const done = (report.numbers || []).filter((n) => n.group !== 'due' && !n.unavailable && !n.noLog && n.key !== 'phone.calls').reduce((sum, n) => sum + (n.count || 0), 0);
  const routine = report.routine || [];
  return { done, routineDone: routine.filter(routineDone).length, routineTotal: routine.length, marks: (report.marks || []).filter((m) => flagOf(m) === 'red').length };
};

// How one person's end-of-day report stands on a day, in one word the screens can show.
//   none (before the system was used, or before the person joined) | leave | off | verified | returned | waiting (sent, the manager has not checked) | not_sent (past its time) | due (not yet time)
const eodState = ({ report, day, settings, now, off, leave = false, before = false }) => {
  if (report) return report.reviewState || 'waiting';
  if (leave) return 'leave';
  if (off) return 'off';
  if (before) return 'none';
  const limit = atIst(day, settings.eod.time).getTime() + settings.eod.graceMinutes * 60000;
  return now.getTime() > limit ? 'not_sent' : 'due';
};

module.exports = { offDaysOf, isOffDay, partsOf, flagOf, allGreen, carryMarks, PROOF_WORDS, isProofText, proofProblem, groupOf, isOldWork, DEFAULT_SLOTS, ITEM_LIMIT, settingsView, lineOf, unavailableLine, entryAt, routineDone, logOf, summaryOf, recordId, lateness, eodOpensAt, totalsOf, eodState, clockOf };
