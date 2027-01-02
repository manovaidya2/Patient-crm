// One way to change a candidate's stage, used by every page (Candidates, Interviews, Offers, Employees). It records
// the change with its reason, and when a candidate leaves the pipeline it closes what is still open for them:
// scheduled interviews are cancelled and open offers withdrawn, so nothing waits on someone who is gone.
const mongoose = require('mongoose');

const CLOSING = ['Rejected', 'Dropped'];
// The reasons offered in the forms. "Other" asks for a note.
const REJECT_REASONS = [
  'Did not clear the interview', 'Salary expectation too high', 'Not enough experience', 'Timing or days do not suit',
  'Notice period too long', 'Reference or background check failed', 'Integrity concern', 'Position filled', 'Other',
];
const DROP_REASONS = [
  'Not interested', 'Not reachable', 'Took another job', 'Declined the offer', 'Did not turn up', 'Did not join', 'Other',
];
const HOLD_REASONS = ['Second opinion needed', 'Waiting for a position', 'Candidate asked for time', 'Salary to be discussed', 'Other'];

// The pure part: the new fields for a stage change. `doc`: the candidate as it is. Returns {} with the changes, or
// { error }.
const stageChange = (doc, to, { reason = '', round = '', note = '', byName = '' } = {}) => {
  const from = doc.stage;
  if (!to || to === from) return { error: 'The candidate is already at this stage' };
  if (from === 'Joined (TRP)') return { error: 'This candidate has joined; their stage cannot change' };
  if ([...CLOSING, 'Hold'].includes(to) && !reason) return { error: `Choose why the candidate is ${to === 'Hold' ? 'on hold' : to.toLowerCase()}` };
  if (reason === 'Other' && !note) return { error: 'Write the reason in the note' };
  const set = { stage: to, stageAt: new Date() };
  if ([...CLOSING, 'Hold'].includes(to)) Object.assign(set, { closedReason: reason, closedRound: round, closedNote: note });
  else Object.assign(set, { closedReason: '', closedRound: '', closedNote: '' });
  if (to === 'Hold') set.holdFrom = from === 'Hold' ? doc.holdFrom : from;
  else if (from === 'Hold') set.holdFrom = '';
  if (CLOSING.includes(to)) set.nextFollowUp = '';
  return { set, entry: { at: new Date(), from, to, reason, round, note, byName } };
};

// Applies a stage change to a candidate document (not saved) and, for a candidate leaving the pipeline, cancels
// their scheduled interviews and withdraws their open offers. Returns { error } or { closed: [texts] }.
const applyStage = async (doc, to, options = {}) => {
  const change = stageChange(doc, to, options);
  if (change.error) return change;
  doc.set(change.set);
  doc.stageHistory = [...(doc.stageHistory || []), change.entry];
  const closed = [];
  if (CLOSING.includes(to)) {
    const why = `${to}: ${options.reason}${options.note ? ` (${options.note})` : ''}`;
    const HrInterview = mongoose.models.HrInterview;
    if (HrInterview) {
      const result = await HrInterview.updateMany({ candidate: doc._id, status: { $in: ['Scheduled', 'Rescheduled'] } }, { $set: { status: 'Cancelled', note: `Cancelled - candidate ${why}` } });
      if (result.modifiedCount) closed.push(`${result.modifiedCount} scheduled interview${result.modifiedCount === 1 ? '' : 's'} cancelled`);
    }
    const HrOffer = mongoose.models.HrOffer || require('../models/HrOffer');
    const offers = await HrOffer.updateMany({ candidate: doc._id, status: { $in: ['Draft', 'Sent', 'Negotiating'] }, employee: null }, { $set: { status: 'Withdrawn', updatedByName: options.byName || '' } });
    if (offers.modifiedCount) closed.push(`${offers.modifiedCount} open offer${offers.modifiedCount === 1 ? '' : 's'} withdrawn`);
  }
  return { closed };
};

module.exports = { CLOSING, REJECT_REASONS, DROP_REASONS, HOLD_REASONS, stageChange, applyStage };
