// A patient given to another PCC from the patient details page (user, 2026-12-17): everything still to be done for the
// patient goes to the new PCC and leaves the old one; what was already done stays marked with who did it.
// - Care Schedule sessions still open (pending / scheduled): the case owner becomes the new PCC, and so does the one who
//   does the session, unless it is covered by a third PCC (that cover stays). Each gets a log line. Completed, missed
//   and cancelled sessions keep their PCC.
// - The medicine explanation of a phase not yet explained goes to the new PCC (who acknowledges it again); an
//   explanation already given keeps its PCC.
// - Old follow-ups / family sessions (before the Care Schedule) follow patient.assignedDoctor, so they move with it.
// Call after patient.assignedDoctor is set and before the patient is saved; returns what moved.
const C = require('./careSchedule');

async function handOverPatient({ patient, from = null, to, user, now = new Date() }) {
  const fromName = from?.name || '';
  const line = `PCC changed${fromName ? ` from ${fromName}` : ''} to ${to.name} by ${user?.name || 'someone'}`;

  let explanations = 0;
  for (const stage of patient.stages || []) {
    const t = stage.transit;
    if (!t?.explanationDoctor || t.explanationCompletedAt || t.activatedAt) continue;
    if (String(t.explanationDoctor) === String(to._id)) continue;
    Object.assign(t, { explanationDoctor: to._id, explanationAckAt: null, explanationAckByName: '' });
    explanations += 1;
  }

  const CareSession = require('../models/CareSession');
  const open = (await CareSession.find({ patient: patient._id })).filter((s) => C.isOpen(s));
  let sessions = 0;
  for (const s of open) {
    // Already the new PCC's case: nothing to move.
    if (s.owner && String(s.owner) === String(to._id)) continue;
    // The one doing it: the old owner (or nobody) hands it on; a cover by a third PCC stays; a cover by the new PCC ends.
    const coveredByOther = s.assignee && String(s.assignee) !== String(s.owner || '') && String(s.assignee) !== String(to._id);
    s.owner = to._id; s.ownerName = to.name;
    if (!coveredByOther) { s.assignee = to._id; s.assigneeName = to.name; s.cover = undefined; }
    s.log.push({ at: now, byName: user?.name || '', text: line });
    // eslint-disable-next-line no-await-in-loop
    await s.save();
    sessions += 1;
  }
  return { sessions, explanations };
}

module.exports = { handOverPatient };
