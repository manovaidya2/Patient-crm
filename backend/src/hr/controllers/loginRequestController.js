// Login requests: a person HR hired who has no login yet shows, as a request, where the logins of their system are
// made - Operation > Team Members for an Operation job, HR > Roles & Access for an HR job, Sales > Team & Access for a
// Sales job. Creating the login there
// joins it to the person's HR record, so HR keeps ONE person (Attendance, Employees 360°) and not a second, empty one.
const mongoose = require('mongoose');
const User = require('../../models/User');
const HrEmployee = require('../models/HrEmployee');
const { asyncHandler } = require('../../middleware/errorHandler');
const { ROLES, ROLE_LABELS, TEAM_MEMBER_ROLES } = require('../../constants/roles');
const { isSuperAdmin } = require('../../constants/platform');
const { HR_ROLES, HR_ROLE_LIST, HR_ROLE_LABELS, roleFamilyOf } = require('../constants');
const { hrLevelOf, isHrAdminLevel, canManageHrLogin } = require('../utils/access');
const { logActivity } = require('../services/activity');
const input = require('../utils/input');
const { connectorOf, loginPlaceOf } = require('../connectors');

const fail = (res, status, message, extra = {}) => res.status(status).json({ success: false, message, ...extra });
const SYSTEM_NAMES = { operation: 'Operation', hr: 'HR', sales: 'Sales' };
const WHERE = { operation: 'Operation > Team Members', hr: 'HR > Roles & Access', sales: 'Sales > Team & Access' };
const SYSTEMS = Object.keys(SYSTEM_NAMES);
// Said to someone who may not make a system's logins.
const ONLY = { operation: 'Only the Admin or the Super Admin makes Operation logins', hr: 'Only the HR Admin or the Super Admin makes HR logins', sales: 'Only the Super Admin makes Sales logins' };
const labelOf = (role) => ROLE_LABELS[role] || HR_ROLE_LABELS[role] || role;
// The login a job gets, and the system it is made in ('' = this job has no login).
const loginOfFamily = (family) => {
  const role = roleFamilyOf(family).login;
  return role ? { role, label: labelOf(role), system: loginPlaceOf(role)?.system || 'operation' } : null;
};

// Who may make the logins of a system: Operation's by its Admin, HR's by the HR Admin, Sales' by the Super Admin
// only; the Super Admin all of them. (The HR Admin may also make an Operation login for a hire, as on "Create employee".)
const mayOf = (req) => {
  const level = hrLevelOf(req.user);
  const owner = isSuperAdmin(req.user);
  return { level, operation: owner || req.user.role === ROLES.ADMIN || isHrAdminLevel(level), hr: isHrAdminLevel(level), sales: owner };
};
// A login that can belong to a staff member of this system (never an Admin's or the Super Admin's).
const staffRolesOf = (system) => (system === 'hr' ? HR_ROLE_LIST : system === 'operation' ? TEAM_MEMBER_ROLES : connectorOf(system)?.roles || []);
const staffLoginOf = (system, role) => staffRolesOf(system).includes(role);
// The roles this person may give in a system.
const rolesOf = (system, level) => (system === 'hr'
  ? [HR_ROLES.STAFF, HR_ROLES.ADMIN].filter((role) => canManageHrLogin(level, role))
  : staffRolesOf(system)).map((role) => ({ value: role, label: labelOf(role) }));

// Waiting = hired from a candidate (or asked by HR), still working, no login, the job has one, and nobody said
// "no login needed".
const WAITING = {
  user: null, status: { $ne: 'exited' }, excluded: { $ne: true },
  'loginRequest.state': { $nin: ['dismissed', 'done'] },
  $or: [{ candidate: { $ne: null } }, { 'loginRequest.state': 'pending' }],
};
const viewRequest = (profile) => {
  const login = loginOfFamily(profile.roleFamily);
  return {
    id: String(profile._id), name: profile.name, code: profile.code || '', designation: profile.designation || '', department: profile.department || '',
    roleFamilyName: roleFamilyOf(profile.roleFamily).name, joiningDate: profile.joiningDate || '', status: profile.status, phone: profile.phone || '', email: profile.email || '',
    role: login.role, roleLabel: login.label, system: login.system,
    askedAt: profile.loginRequest?.at || profile.createdAt || null, askedByName: profile.loginRequest?.byName || profile.createdByName || '',
  };
};
const waitingList = async (system) => (await HrEmployee.find(WAITING).select('name code designation department roleFamily joiningDate status phone email loginRequest createdAt createdByName').sort({ createdAt: 1 }).lean())
  .filter((profile) => loginOfFamily(profile.roleFamily)?.system === system).map(viewRequest);

// @route GET /api/hr/login-requests?system=operation|hr|sales
const listRequests = asyncHandler(async (req, res) => {
  const system = SYSTEMS.includes(req.query.system) ? req.query.system : 'operation';
  const may = mayOf(req);
  if (!may[system]) return fail(res, 403, ONLY[system]);
  res.json({ success: true, system, requests: await waitingList(system), roles: rolesOf(system, may.level) });
});

const findWaiting = async (id) => (mongoose.isValidObjectId(id) ? HrEmployee.findOne({ _id: id, ...WAITING }) : null);

// @route POST /api/hr/login-requests/:id/create   { email, password, role, phone }  or  { linkUser } (a login already made)
const createLogin = asyncHandler(async (req, res) => {
  const profile = await findWaiting(req.params.id);
  if (!profile) return fail(res, 404, 'This login request was not found. The login may already be made.');
  const wanted = loginOfFamily(profile.roleFamily);
  if (!wanted) return fail(res, 400, 'This job has no login in any system');
  const may = mayOf(req);
  if (!may[wanted.system]) return fail(res, 403, ONLY[wanted.system] || ONLY.operation);
  const body = req.body || {};
  const by = req.user.name || '';
  const join = async (user, text) => {
    profile.set({ user: user._id, email: user.email, updatedByName: by, 'loginRequest.state': 'done', 'loginRequest.doneAt': new Date(), 'loginRequest.doneByName': by });
    profile.history.push({ at: new Date(), by: req.user._id, byName: by, changes: [text] });
    await profile.save();
    logActivity(req, { area: 'employees', action: 'Login created', text: `${profile.name}: ${text}`, refType: 'employee', refId: profile._id });
    res.status(201).json({ success: true, user: { id: String(user._id), name: user.name, email: user.email, role: user.role, roleLabel: labelOf(user.role) }, employee: { id: String(user._id), profileId: String(profile._id), code: profile.code || '' } });
  };

  // A login that already exists (made from Team Members before the request was seen): join it to this person.
  if (body.linkUser) {
    const user = mongoose.isValidObjectId(body.linkUser) ? await User.findById(body.linkUser) : null;
    if (!user || !staffLoginOf(wanted.system, user.role)) return fail(res, 400, 'That login cannot be joined to this person');
    if (await HrEmployee.exists({ user: user._id })) return fail(res, 400, `${user.name}'s login already belongs to another HR record`);
    return join(user, `${labelOf(user.role)} login (${user.email}) joined to this person`);
  }

  const roles = rolesOf(wanted.system, may.level).map((r) => r.value);
  const role = body.role ? String(body.role) : wanted.role;
  if (!roles.includes(role)) return fail(res, 400, `Choose the role of the login. You can give: ${roles.map(labelOf).join(', ') || 'none'}`);
  const email = input.email(body.email || profile.email);
  if (!email) return fail(res, 400, 'Enter the login email (the person signs in with it)');
  const existing = await User.findOne({ email }).select('name email role').lean();
  if (existing) {
    const free = staffLoginOf(wanted.system, existing.role) && !(await HrEmployee.exists({ user: existing._id }));
    return fail(res, 409, free ? `A login with this email already exists (${existing.name}, ${labelOf(existing.role)}). Join that login to ${profile.name}?` : 'A login with this email already exists', { existing: free ? { id: String(existing._id), name: existing.name, roleLabel: labelOf(existing.role) } : null });
  }
  const password = String(body.password || '');
  if (password.length < 6) return fail(res, 400, 'The temporary password must be at least 6 characters');
  const phone = input.phone(body.phone || profile.phone) || '';
  let user;
  try {
    user = await User.create({ name: profile.name, email, password, role, phone, createdBy: req.user._id });
  } catch (error) {
    if (error?.code === 11000) return fail(res, 409, 'A login with this email already exists');
    throw error;
  }
  return join(user, `${labelOf(role)} login created in ${SYSTEM_NAMES[wanted.system]} (${email})`);
});

// @route POST /api/hr/login-requests/:id/dismiss   { note }   This person works without a login.
const dismissRequest = asyncHandler(async (req, res) => {
  const profile = await findWaiting(req.params.id);
  if (!profile) return fail(res, 404, 'This login request was not found');
  const wanted = loginOfFamily(profile.roleFamily);
  const may = mayOf(req);
  if (!wanted || !may[wanted.system]) return fail(res, 403, 'You cannot close this request');
  const note = input.text(req.body?.note, 200);
  if (note.length < 3) return fail(res, 400, 'Write why no login is needed');
  const by = req.user.name || '';
  profile.set({ updatedByName: by, 'loginRequest.state': 'dismissed', 'loginRequest.note': note, 'loginRequest.doneAt': new Date(), 'loginRequest.doneByName': by });
  profile.history.push({ at: new Date(), by: req.user._id, byName: by, changes: [`No login needed: ${note}`] });
  await profile.save();
  logActivity(req, { area: 'employees', action: 'Login not needed', text: `${profile.name}: no login needed - ${note}`, refType: 'employee', refId: profile._id });
  res.json({ success: true });
});

module.exports = { listRequests, createLogin, dismissRequest, loginOfFamily, WAITING, WHERE };
