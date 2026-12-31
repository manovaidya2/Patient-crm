// The timeline of a patient query (AdviceRequest) and its Query Follow-ups (QF, CareSession kind "query" linked by
// query.advice). Shared by the Patient Queries API (adviceController) and the Care Schedule (careController), so a QF
// made, done or closed is written on the query it follows (user, 2026-12-18).
const clean = (v, max = 2000) => String(v ?? '').trim().slice(0, max);

const adviceSummary = (entry) => [entry.advice, entry.adviceVoice?.url ? 'Voice advice recorded' : ''].filter(Boolean).join(' | ');

// Until 2026-12-27 marking a query sent also set a follow-up time, written at the end of that step ("WhatsApp - note ·
// follow-up 28 Dec, 02:31 pm"). That follow-up is gone (the only one is a Query Follow-up), so the step is shown
// without it; what is saved is not changed.
const shownDetails = (t) => (t.action === 'Sent to the patient' ? String(t.details || '').replace(/ · follow-up [^·]*$/, '') : t.details || '');

// Every step with its time. Queries made before the timeline existed get theirs from the saved fields.
const timelineOf = (e) => {
  if (e.timeline?.length) return e.timeline.map((t) => ({ at: t.at, action: t.action, details: shownDetails(t), byName: t.byName || '', byRole: t.byRole || '' }));
  const out = [{ at: e.createdAt || new Date(), action: 'Query raised', details: e.query || '', byName: e.requestedByName || '', byRole: e.requestedByRole || '' }];
  if (e.adviceGivenAt) out.push({ at: e.adviceGivenAt, action: 'Doctor answered', details: adviceSummary(e), byName: e.adviceGivenByName || '', byRole: 'doctor' });
  return out;
};

// Writes one step (with its time) on the query.
const track = (entry, user, action, details = '') => {
  if (!entry.timeline?.length) entry.timeline = timelineOf(entry);
  entry.timeline.push({ at: new Date(), action, details: clean(details, 1000), byName: user?.name || 'System', byRole: user?.role || '' });
};

// Closes the query (the same step from Patient Queries and from the Query Follow-up that ended it).
const solveQuery = (entry, user, note = '', now = new Date(), how = '') => {
  Object.assign(entry, { resolvedAt: now, resolvedBy: user._id, resolvedByName: user.name, resolvedNote: note, nextFollowUpAt: null });
  track(entry, user, 'Query solved', note || how);
};
// A query can be closed once the doctor's answer is with the patient.
const canSolve = (entry) => Boolean(entry) && !entry.resolvedAt && entry.status === 'advice_given' && Boolean(entry.sentToPatientAt);

// A step of a QF written on its query (never stops the QF itself: a failure is only logged). `change(entry)` can do
// more on the same save (the QF that closes its query). Gives the saved query back, or null.
const noteOnQuery = async (adviceId, user, action, details = '', change = null) => {
  if (!adviceId) return null;
  try {
    const AdviceRequest = require('../models/AdviceRequest');
    const entry = await AdviceRequest.findById(adviceId);
    if (!entry) return null;
    track(entry, user, action, details);
    if (change) change(entry);
    await entry.save();
    return entry;
  } catch (error) {
    console.error(`Query timeline not updated: ${error.message}`);
    return null;
  }
};

// Patient Queries moves a query between its tabs when its QF is made, done or closed: the open pages reload.
const tellQuery = (req, entry) => {
  const io = req?.app?.get?.('io');
  if (!io || !entry) return;
  const payload = { id: String(entry._id) };
  ['advice:doctors', `enquiry:user:${entry.requestedBy}`, 'enquiry:admins', 'enquiry:managers'].forEach((room) => io.to(room).emit('advice:changed', payload));
};

const IST_DAY = (day) => new Date(`${day}T00:00:00+05:30`).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' });
const IST_AT = (at) => new Date(at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
// "QF-02 on 20 Dec 2026 (call 20 Dec, 11:00 am)" for the timeline.
const qfWhen = (session) => `${session.code} on ${IST_DAY(session.targetDate)}${session.callAt ? ` (call ${IST_AT(session.callAt)})` : ''}`;

// A QF still to do (its call is not made yet).
const isOpenQf = (qf) => ['pending', 'scheduled'].includes(qf?.status);

// The QFs of these queries, by query id: [{ id, code, targetDate, callAt, status, result, resultNote, closedReason, assigneeName, doneAt }].
const followUpsOfQueries = async (ids) => {
  const map = new Map();
  // No database (tests, a start before it connects): no QFs, never waiting on it.
  if (!ids.length || require('mongoose').connection.readyState !== 1) return map;
  const CareSession = require('../models/CareSession');
  const rows = await CareSession.find({ kind: 'query', 'query.advice': { $in: ids } })
    .select('code targetDate callAt status confirmation closed assigneeName completedAt missedAt cancelledAt query.advice query.note').sort({ targetDate: 1, _id: 1 }).lean();
  for (const s of rows) {
    const key = String(s.query.advice);
    map.set(key, [...(map.get(key) || []), {
      id: String(s._id), code: s.code, targetDate: s.targetDate, callAt: s.callAt || null, status: s.status, note: s.query?.note || '',
      result: s.confirmation?.label || '', resultNote: s.confirmation?.note || '', closedReason: s.closed?.reason || '', assigneeName: s.assigneeName || '',
      // When it ended (done on the call, or closed without one).
      doneAt: s.completedAt || s.missedAt || s.cancelledAt || s.closed?.at || null,
    }]);
  }
  return map;
};
// The QF of this query that is still to do, if any.
const openFollowUpOf = async (id) => ((await followUpsOfQueries([id])).get(String(id)) || []).find(isOpenQf) || null;

module.exports = { adviceSummary, timelineOf, track, noteOnQuery, qfWhen, followUpsOfQueries, solveQuery, canSolve, tellQuery, isOpenQf, openFollowUpOf };
