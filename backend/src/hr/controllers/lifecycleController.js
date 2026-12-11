const User = require('../../models/User');
const HrEmployee = require('../models/HrEmployee');
const HrCandidate = require('../models/HrCandidate');
const HrRequest = require('../models/HrRequest');
const HrOffer = require('../models/HrOffer');
const { asyncHandler } = require('../../middleware/errorHandler');
const { HR_LEVELS } = require('../constants');
const { isHrAdminLevel } = require('../utils/access');
const { loadSettings, findPerson } = require('../services/people');
const { buildPerson } = require('../utils/person');
const { logActivity } = require('../services/activity');
const { today, daysBetween } = require('../utils/dates');
const input = require('../utils/input');
const { isSuperAdmin } = require('../../constants/platform');

// The exceptions of an employee's life that are not an ordinary exit: hired but never came (or left in the first
// days), hired again after leaving, and "never hire again". Asked 2026-12-11.
const fail = (res, status, message) => res.status(status).json({ success: false, message });
const stamp = (req, changes) => ({ at: new Date(), by: req.user._id, byName: req.user.name || '', changes });

// Switches a login off or on (never the Super Admin's or the Operation Admin's own). Returns a text or ''.
const setLogin = async (userId, on, req) => {
  if (!userId) return '';
  const user = await User.findById(userId);
  if (!user || isSuperAdmin(user) || user.role === 'admin') return '';
  if (on === user.isActive) return '';
  Object.assign(user, on ? { isActive: true, deactivatedAt: null, deactivatedByName: '' } : { isActive: false, deactivatedAt: new Date(), deactivatedByName: req.user.name || '' });
  await user.save();
  return on ? 'login switched on' : 'login switched off';
};
const personView = async (profile) => {
  const found = await findPerson(String(profile._id));
  return buildPerson({ user: found?.user || null, profile: profile.toObject ? profile.toObject() : profile, settings: await loadSettings() });
};
const loadProfile = async (id) => {
  const found = await findPerson(String(id || ''));
  return found?.profile ? HrEmployee.findById(found.profile._id) : null;
};

// The pure rule: may this person be marked "did not join"? Returns '' or the problem.
const didNotJoinProblem = (profile, day) => {
  if (profile.status !== 'probation') return 'Only someone on probation (just hired) can be marked "did not join". For anyone else, start an exit.';
  if (!profile.joiningDate) return 'This person has no joining date';
  if (daysBetween(profile.joiningDate, day) > 30) return 'This is for the first 30 days after joining. After that, start an exit.';
  return '';
};

// @route POST /api/hr/employees/:id/did-not-join   { note, switchOffLogin }
// Hired from an offer but never came, or left in the first days: the person is closed as Exited ("Did not join"),
// the manpower request gets the place back, and the candidate is marked Dropped with that reason.
const didNotJoin = asyncHandler(async (req, res) => {
  const profile = await loadProfile(req.params.id);
  if (!profile) return fail(res, 404, 'This person was not found');
  const problem = didNotJoinProblem(profile, today());
  if (problem) return fail(res, 400, problem);
  const note = input.text(req.body?.note, 300);
  const switchOff = req.body?.switchOffLogin === true || req.body?.switchOffLogin === 'true';
  if (switchOff && !isHrAdminLevel(req.hr.level)) return fail(res, 403, 'Only the HR Admin or the Super Admin can switch a login off');
  const lines = [];
  profile.set({ status: 'exited', exitDate: profile.joiningDate > today() ? today() : profile.joiningDate, exitReason: `Did not join${note ? `: ${note}` : ''}`, updatedByName: req.user.name || '' });
  profile.history.push(stamp(req, [`Did not join${note ? ` (${note})` : ''}`]));
  await profile.save();
  if (profile.candidate) {
    const candidate = await HrCandidate.findById(profile.candidate);
    if (candidate) {
      candidate.stageHistory.push({ at: new Date(), from: candidate.stage, to: 'Dropped', reason: 'Did not join', round: 'Joining', note, byName: req.user.name || '' });
      candidate.set({ stage: 'Dropped', stageAt: new Date(), closedReason: 'Did not join', closedRound: 'Joining', closedNote: note, employee: null, updatedByName: req.user.name || '' });
      await candidate.save();
      lines.push('candidate marked Dropped');
      if (candidate.request) {
        const request = await HrRequest.findById(candidate.request);
        if (request && (request.filled || 0) > 0) {
          request.filled -= 1;
          if (request.status === 'Filled' && request.filled < request.positions) request.status = 'Open';
          request.updatedByName = req.user.name || '';
          await request.save();
          lines.push(`request "${request.role}" open again (${request.filled} of ${request.positions})`);
        }
      }
    }
  }
  if (profile.offer) await HrOffer.updateOne({ _id: profile.offer }, { $set: { notes: `Did not join${note ? `: ${note}` : ''}`, updatedByName: req.user.name || '' } });
  if (switchOff) { const text = await setLogin(profile.user, false, req); if (text) lines.push(text); }
  logActivity(req, { area: 'employees', action: 'Did not join', text: `${profile.name} did not join${lines.length ? `; ${lines.join(', ')}` : ''}`, refType: 'employee', refId: profile._id });
  res.json({ success: true, person: await personView(profile), done: lines });
});

// @route POST /api/hr/employees/:id/rehire   { joiningDate, note, switchOnLogin }   (HR Admin / Super Admin)
// Someone who left comes back: the old spell is kept, they start again on probation from the new joining date.
const rehire = asyncHandler(async (req, res) => {
  if (!isHrAdminLevel(req.hr.level)) return fail(res, 403, 'Only the HR Admin or the Super Admin can rehire');
  const profile = await loadProfile(req.params.id);
  if (!profile) return fail(res, 404, 'This person was not found');
  if (profile.status !== 'exited') return fail(res, 400, `${profile.name} has not left`);
  if (profile.doNotRehire && req.hr.level !== HR_LEVELS.OWNER) return fail(res, 403, `${profile.name} is marked DO NOT REHIRE${profile.doNotRehireReason ? ` (${profile.doNotRehireReason})` : ''}. Only the Super Admin can rehire them.`);
  const joiningDate = input.day(req.body?.joiningDate);
  if (!joiningDate) return fail(res, 400, 'Enter the new joining date');
  if (profile.exitDate && joiningDate <= profile.exitDate) return fail(res, 400, 'The new joining date must be after the last working day');
  const note = input.text(req.body?.note, 300);
  profile.pastSpells.push({ joiningDate: profile.joiningDate, exitDate: profile.exitDate, exitReason: profile.exitReason, code: profile.code });
  profile.set({ status: 'probation', joiningDate, exitDate: '', confirmationDate: '', exitReason: '', updatedByName: req.user.name || '' });
  profile.history.push(stamp(req, [`Rehired from ${joiningDate}${note ? ` (${note})` : ''}`]));
  await profile.save();
  const lines = [];
  if (req.body?.switchOnLogin === true || req.body?.switchOnLogin === 'true') { const text = await setLogin(profile.user, true, req); if (text) lines.push(text); }
  logActivity(req, { area: 'employees', action: 'Rehired', text: `${profile.name} rehired from ${joiningDate}${lines.length ? `; ${lines.join(', ')}` : ''}`, refType: 'employee', refId: profile._id });
  res.json({ success: true, person: await personView(profile), done: lines });
});

// @route POST /api/hr/employees/:id/do-not-rehire   { on, reason }   (HR Admin / Super Admin)
const setDoNotRehire = asyncHandler(async (req, res) => {
  if (!isHrAdminLevel(req.hr.level)) return fail(res, 403, 'Only the HR Admin or the Super Admin can set this');
  const profile = await loadProfile(req.params.id);
  if (!profile) return fail(res, 404, 'This person was not found');
  const on = req.body?.on === true || req.body?.on === 'true';
  const reason = input.text(req.body?.reason, 300);
  if (on && !reason) return fail(res, 400, 'Write why this person must not be hired again');
  profile.set({ doNotRehire: on, doNotRehireReason: on ? reason : '', updatedByName: req.user.name || '' });
  profile.history.push(stamp(req, [on ? `Marked DO NOT REHIRE: ${reason}` : 'DO NOT REHIRE removed']));
  await profile.save();
  logActivity(req, { area: 'employees', action: on ? 'Do not rehire' : 'Do not rehire removed', text: `${profile.name}: ${on ? `marked DO NOT REHIRE (${reason})` : 'DO NOT REHIRE removed'}`, refType: 'employee', refId: profile._id });
  res.json({ success: true, person: await personView(profile) });
});

module.exports = { didNotJoin, rehire, setDoNotRehire, didNotJoinProblem };
