const mongoose = require('mongoose');
const User = require('../../models/User');
const HrEmployee = require('../models/HrEmployee');
const HrSettings = require('../models/HrSettings');
const { connectedRoles } = require('../connectors');
const { viewSettings } = require('../utils/settings');
const { buildPerson } = require('../utils/person');

// The parts of a login HR reads (never the password).
const LOGIN_FIELDS = 'name email phone role isActive deactivatedAt createdAt';
const loginFilter = () => ({ role: { $in: connectedRoles() } });

const loadSettings = async () => viewSettings(await HrSettings.findOne({ key: 'main' }).lean());

// Everyone HR keeps: every login of the connected systems (fetched live, so a new Team Member shows at once) joined
// with HR's own record, and the staff added by hand who work without a login.
const loadPeople = async (settings) => {
  const [users, profiles] = await Promise.all([
    User.find(loginFilter()).select(LOGIN_FIELDS).lean(),
    HrEmployee.find({}).select('-history').lean(),
  ]);
  const byUser = new Map(profiles.filter((profile) => profile.user).map((profile) => [String(profile.user), profile]));
  const seen = new Set(users.map((user) => String(user._id)));
  const people = users.map((user) => buildPerson({ user, profile: byUser.get(String(user._id)) || null, settings }));
  // No login, or a login that was removed since: the HR record alone (the name it kept).
  profiles.filter((profile) => !profile.user || !seen.has(String(profile.user))).forEach((profile) => people.push(buildPerson({ profile, settings })));
  return people.sort((a, b) => a.name.localeCompare(b.name));
};

// One person by the id the lists give (a login's id, or the HR record's id). Null when there is nobody.
const findPerson = async (id) => {
  if (!mongoose.isValidObjectId(id)) return null;
  const profile = await HrEmployee.findOne({ $or: [{ _id: id }, { user: id }] });
  const userId = profile ? profile.user : id;
  const user = userId ? await User.findOne({ _id: userId, ...loginFilter() }).select(LOGIN_FIELDS).lean() : null;
  if (!profile && !user) return null;
  return { user, profile };
};

// The next free employee code: MV-0001, MV-0002 ...
const nextCode = async () => {
  const last = await HrEmployee.findOne({ code: /^MV-\d{4}$/ }).sort({ code: -1 }).select('code').lean();
  return `MV-${String((last ? Number(last.code.slice(3)) : 0) + 1).padStart(4, '0')}`;
};

module.exports = { loadSettings, loadPeople, findPerson, nextCode, LOGIN_FIELDS };

// The HR record of a person, made now if HR has none yet (a login HR never saved anything for). Every module stores
// people by this record's id. `id`: a login's id or an HR record's id. Returns null when there is nobody.
const ensureProfile = async (id, req) => {
  const found = await findPerson(id);
  if (!found) return null;
  if (found.profile) return found.profile;
  const { describeRole } = require('../connectors');
  const { user } = found;
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await HrEmployee.create({
        user: user._id, system: describeRole(user.role).system || 'operation', name: user.name, email: user.email, code: await nextCode(),
        createdBy: req?.user?._id || null, createdByName: req?.user?.name || '', updatedByName: req?.user?.name || '',
        history: [{ at: new Date(), by: req?.user?._id || null, byName: req?.user?.name || '', changes: ['HR profile started'] }],
      });
    } catch (error) {
      if (error?.code === 11000 && error.keyPattern?.user) return HrEmployee.findOne({ user: user._id });
      if (!(error?.code === 11000 && error.keyPattern?.code) || attempt >= 4) throw error;
    }
  }
};

// The people a module shows in a picker or a register: everyone working (not exited, not set aside), with the id to
// send back (login id or HR record id), the HR record id when there is one, and the basics.
const workingPeople = async (settings) => {
  const { isWorking } = require('../utils/person');
  const people = await loadPeople(settings || await loadSettings());
  return people.filter(isWorking);
};

module.exports.ensureProfile = ensureProfile;
module.exports.workingPeople = workingPeople;
