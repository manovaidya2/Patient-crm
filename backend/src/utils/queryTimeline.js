// The timeline of a patient query (AdviceRequest) and its Query Follow-ups (QF, CareSession kind "query" linked by
// query.advice). Shared by the Patient Queries API (adviceController) and the Care Schedule (careController), so a QF
// made, done or closed is written on the query it follows (user, 2026-12-18).
const clean = (v, max = 2000) => String(v ?? '').trim().slice(0, max);

const adviceSummary = (entry) => [entry.advice, entry.adviceVoice?.url ? 'Voice advice recorded' : ''].filter(Boolean).join(' | ');

// Every step with its time. Queries made before the timeline existed get theirs from the saved fields.
const timelineOf = (e) => {
  if (e.timeline?.length) return e.timeline.map((t) => ({ at: t.at, action: t.action, details: t.details || '', byName: t.byName || '', byRole: t.byRole || '' }));
  const out = [{ at: e.createdAt || new Date(), action: 'Query raised', details: e.query || '', byName: e.requestedByName || '', byRole: e.requestedByRole || '' }];
  if (e.adviceGivenAt) out.push({ at: e.adviceGivenAt, action: 'Doctor answered', details: adviceSummary(e), byName: e.adviceGivenByName || '', byRole: 'doctor' });
  return out;
};

// Writes one step (with its time) on the query.
const track = (entry, user, action, details = '') => {
  if (!entry.timeline?.length) entry.timeline = timelineOf(entry);
  entry.timeline.push({ at: new Date(), action, details: clean(details, 1000), byName: user?.name || 'System', byRole: user?.role || '' });
};

// A step of a QF written on its query (never stops the QF itself: a failure is only logged).
const noteOnQuery = async (adviceId, user, action, details = '') => {
  if (!adviceId) return;
  try {
    const AdviceRequest = require('../models/AdviceRequest');
    const entry = await AdviceRequest.findById(adviceId);
    if (!entry) return;
    track(entry, user, action, details);
    await entry.save();
  } catch (error) {
    console.error(`Query timeline not updated: ${error.message}`);
  }
};

const IST_DAY = (day) => new Date(`${day}T00:00:00+05:30`).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' });
const IST_AT = (at) => new Date(at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
// "QF-02 on 20 Dec 2026 (call 20 Dec, 11:00 am)" for the timeline.
const qfWhen = (session) => `${session.code} on ${IST_DAY(session.targetDate)}${session.callAt ? ` (call ${IST_AT(session.callAt)})` : ''}`;

// The QFs of these queries, by query id: [{ id, code, targetDate, callAt, status, result, resultNote, closedReason, assigneeName }].
const followUpsOfQueries = async (ids) => {
  const map = new Map();
  // No database (tests, a start before it connects): no QFs, never waiting on it.
  if (!ids.length || require('mongoose').connection.readyState !== 1) return map;
  const CareSession = require('../models/CareSession');
  const rows = await CareSession.find({ kind: 'query', 'query.advice': { $in: ids } })
    .select('code targetDate callAt status confirmation closed assigneeName query.advice query.note').sort({ targetDate: 1 }).lean();
  for (const s of rows) {
    const key = String(s.query.advice);
    map.set(key, [...(map.get(key) || []), {
      id: String(s._id), code: s.code, targetDate: s.targetDate, callAt: s.callAt || null, status: s.status, note: s.query?.note || '',
      result: s.confirmation?.label || '', resultNote: s.confirmation?.note || '', closedReason: s.closed?.reason || '', assigneeName: s.assigneeName || '',
    }]);
  }
  return map;
};

module.exports = { adviceSummary, timelineOf, track, noteOnQuery, qfWhen, followUpsOfQueries };
