const mongoose = require('mongoose');
const User = require('../../../../models/User');
const HrEmployee = require('../../../models/HrEmployee');
const { loadSettings, loadPeople, findPerson, ensureProfile, LOGIN_FIELDS } = require('../../../services/people');
const { buildPerson } = require('../../../utils/person');
const { isHrAdminLevel } = require('../../../utils/access');

// Shared bits of the policy module's controllers.
const fail = (res, status, message) => res.status(status).json({ success: false, message });
const isId = (value) => mongoose.isValidObjectId(value);
const isAdmin = (req) => isHrAdminLevel(req.hr?.level);
const plain = (doc) => (doc?.toObject ? doc.toObject() : doc);

// Everyone HR keeps, by HR record id (only people who have one) and by list id.
const peopleIndex = async (settings) => {
  const people = await loadPeople(settings || await loadSettings());
  const byProfile = new Map(people.filter((p) => p.profileId).map((p) => [p.profileId, p]));
  return { people, byProfile };
};

// The joined person of an HR record id (null when gone).
const personOfProfile = async (profileId, settings) => {
  const profile = isId(profileId) ? await HrEmployee.findById(profileId).lean() : null;
  if (!profile) return null;
  const user = profile.user ? await User.findById(profile.user).select(LOGIN_FIELDS).lean() : null;
  return buildPerson({ user, profile, settings: settings || await loadSettings() });
};

// The joined person of any id the Employees list gives (login id or HR record id).
const personOfAnyId = async (id, settings) => {
  if (!isId(id)) return null;
  const found = await findPerson(id);
  if (!found) return null;
  return buildPerson({ user: found.user, profile: plain(found.profile), settings: settings || await loadSettings() });
};

// The name of the person someone reports to.
const managerNameOf = async (person) => {
  if (!person?.reportsTo || !isId(person.reportsTo)) return '';
  const boss = await HrEmployee.findById(person.reportsTo).select('name user').lean();
  if (!boss) return '';
  if (boss.user) { const user = await User.findById(boss.user).select('name').lean(); if (user) return user.name; }
  return boss.name || '';
};

// Changes the HR status (and last working day) of a person's HR record, with a line in its history.
const setEmployeeStatus = async (profileId, { status, exitDate, exitReason }, req, why) => {
  const profile = await HrEmployee.findById(profileId);
  if (!profile) return null;
  const changes = [];
  if (status !== undefined && profile.status !== status) { profile.status = status; changes.push('Status'); }
  if (exitDate !== undefined && profile.exitDate !== exitDate) { profile.exitDate = exitDate; changes.push('Last working day'); }
  if (exitReason !== undefined && profile.exitReason !== exitReason) { profile.exitReason = exitReason; changes.push('Reason for leaving'); }
  if (!changes.length) return profile;
  profile.updatedByName = req.user?.name || '';
  profile.history.push({ at: new Date(), by: req.user?._id || null, byName: req.user?.name || '', changes: [`${changes.join(', ')} (${why})`] });
  await profile.save();
  return profile;
};

const note = (req, text) => ({ at: new Date(), byName: req.user?.name || '', text });

module.exports = { fail, isId, isAdmin, plain, peopleIndex, personOfProfile, personOfAnyId, managerNameOf, setEmployeeStatus, ensureProfile, loadSettings, note };
