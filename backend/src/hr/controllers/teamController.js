const mongoose = require('mongoose');
const User = require('../../models/User');
const { asyncHandler } = require('../../middleware/errorHandler');
const input = require('../utils/input');
const { HR_ROLES, HR_ROLE_LIST, HR_ROLE_LABELS, HR_LEVELS } = require('../constants');
const { canManageHrLogin, permissionsOf } = require('../utils/access');
const { logActivity } = require('../services/activity');

// The HR system's own logins. The Super Admin makes the HR Admin; the HR Admin (or the Super Admin) makes the HR
// logins. They sign in on the same login page as everyone and land in HR.
const fail = (res, status, message) => res.status(status).json({ success: false, message });
const FIELDS = 'name email phone role isActive deactivatedAt deactivatedByName createdAt createdBy';

const formatLogin = (user, req) => ({
  id: String(user._id),
  name: user.name,
  email: user.email,
  phone: user.phone || '',
  role: user.role,
  roleLabel: HR_ROLE_LABELS[user.role],
  isActive: user.isActive !== false,
  deactivatedAt: user.deactivatedAt || null,
  deactivatedByName: user.deactivatedByName || '',
  createdAt: user.createdAt || null,
  isYou: String(user._id) === String(req.user._id),
  // Whether the signed-in person may change this login.
  canManage: String(user._id) !== String(req.user._id) && canManageHrLogin(req.hr.level, user.role),
});

const allLogins = async (req) => {
  const users = await User.find({ role: { $in: HR_ROLE_LIST } }).select(FIELDS).sort({ role: 1, name: 1 }).lean();
  return users.map((user) => formatLogin(user, req));
};

// @route GET /api/hr/team
// Logins of the HR pages removed on 2026-12-08 (retired role 'hr'): they cannot sign in until the Super Admin makes
// them an HR login here.
const oldHrLogins = async () => (await User.find({ role: 'hr' }).select('name email phone isActive createdAt').sort({ name: 1 }).lean())
  .map((u) => ({ id: String(u._id), name: u.name, email: u.email, phone: u.phone || '', isActive: u.isActive !== false, createdAt: u.createdAt || null }));

const listTeam = asyncHandler(async (req, res) => {
  res.json({ success: true, logins: await allLogins(req), oldLogins: req.hr.level === HR_LEVELS.OWNER ? await oldHrLogins() : [], level: req.hr.level, can: permissionsOf(req.hr.level) });
});

// @route POST /api/hr/team/:id/convert   { role: hr_admin | hr_staff }   (Super Admin) An old HR login becomes a login of
// the new HR system. Its password, history and records stay; it signs in again from now on.
const convertOldLogin = asyncHandler(async (req, res) => {
  if (req.hr.level !== HR_LEVELS.OWNER) return fail(res, 403, 'Only the Super Admin can do this');
  const user = mongoose.isValidObjectId(req.params.id) ? await User.findById(req.params.id) : null;
  if (!user || user.role !== 'hr') return fail(res, 404, 'This old HR login was not found');
  const role = HR_ROLE_LIST.includes(req.body?.role) ? req.body.role : '';
  if (!role) return fail(res, 400, 'Choose the role: HR Admin or HR');
  user.role = role;
  await user.save();
  logActivity(req, { area: 'access', action: 'Old login converted', text: `${user.name}'s old HR login is now ${HR_ROLE_LABELS[role]}`, refType: 'user', refId: user._id });
  res.json({ success: true, logins: await allLogins(req), oldLogins: await oldHrLogins() });
});

// @route POST /api/hr/team   { name, email, password, role, phone }
const createLogin = asyncHandler(async (req, res) => {
  const body = req.body || {};
  const role = HR_ROLE_LIST.includes(body.role) ? body.role : '';
  if (!role) return fail(res, 400, 'Choose the role: HR Admin or HR');
  if (!canManageHrLogin(req.hr.level, role)) return fail(res, 403, role === HR_ROLES.ADMIN ? 'Only the Super Admin can add an HR Admin' : 'You cannot add this login');
  const name = input.text(body.name, 100);
  const email = input.email(body.email);
  const phone = input.phone(body.phone);
  const password = String(body.password || '');
  if (name.length < 2) return fail(res, 400, 'Enter the name');
  if (!email) return fail(res, 400, 'Enter a valid email (the person signs in with it)');
  if (phone === undefined) return fail(res, 400, 'Enter a valid phone number');
  if (password.length < 6) return fail(res, 400, 'The password must be at least 6 characters');
  if (await User.exists({ email })) return fail(res, 400, 'A login with this email already exists');
  const user = await User.create({ name, email, password, role, phone, createdBy: req.user._id });
  logActivity(req, { area: 'access', action: 'Login added', text: `${HR_ROLE_LABELS[role]} login added for ${name}`, refType: 'login', refId: user._id });
  res.status(201).json({ success: true, login: formatLogin(user, req), logins: await allLogins(req) });
});

// @route PATCH /api/hr/team/:id   { name?, email?, phone?, password?, isActive?, role? }
const updateLogin = asyncHandler(async (req, res) => {
  const user = mongoose.isValidObjectId(req.params.id) ? await User.findById(req.params.id) : null;
  if (!user || !HR_ROLE_LIST.includes(user.role)) return fail(res, 404, 'This HR login was not found');
  if (String(user._id) === String(req.user._id)) return fail(res, 400, 'You cannot change your own login from this list');
  if (!canManageHrLogin(req.hr.level, user.role)) return fail(res, 403, 'Only the Super Admin can change an HR Admin\'s login');
  const body = req.body || {};

  if (body.role !== undefined && body.role !== user.role) {
    // HR Admin <-> HR is the Super Admin's decision.
    if (req.hr.level !== HR_LEVELS.OWNER) return fail(res, 403, 'Only the Super Admin can change who is the HR Admin');
    if (!HR_ROLE_LIST.includes(body.role)) return fail(res, 400, 'Choose the role: HR Admin or HR');
    user.role = body.role;
  }
  if (body.name !== undefined) {
    const name = input.text(body.name, 100);
    if (name.length < 2) return fail(res, 400, 'Enter the name');
    user.name = name;
  }
  if (body.email !== undefined) {
    const email = input.email(body.email);
    if (!email) return fail(res, 400, 'Enter a valid email');
    if (email !== user.email && await User.exists({ email, _id: { $ne: user._id } })) return fail(res, 400, 'A login with this email already exists');
    user.email = email;
  }
  if (body.phone !== undefined) {
    const phone = input.phone(body.phone);
    if (phone === undefined) return fail(res, 400, 'Enter a valid phone number');
    user.phone = phone;
  }
  if (body.isActive !== undefined) {
    const active = body.isActive === true || body.isActive === 'true';
    if (user.isActive && !active) Object.assign(user, { deactivatedAt: new Date(), deactivatedByName: req.user.name || '' });
    if (active) Object.assign(user, { deactivatedAt: null, deactivatedByName: '' });
    user.isActive = active;
  }
  const passwordChanged = body.password !== undefined && body.password !== '';
  if (passwordChanged) {
    if (String(body.password).length < 6) return fail(res, 400, 'The password must be at least 6 characters');
    user.password = String(body.password); // signs the person out everywhere (passwordChangedAt)
  }
  const changed = user.modifiedPaths().filter((p) => !['passwordChangedAt', 'deactivatedAt', 'deactivatedByName'].includes(p));
  await user.save();
  if (changed.length) logActivity(req, { area: 'access', action: body.isActive === false ? 'Login switched off' : body.isActive === true ? 'Login switched on' : 'Login changed', text: `${user.name}'s HR login: ${changed.map((p) => (p === 'password' ? 'new password' : p === 'isActive' ? (user.isActive ? 'switched on' : 'switched off') : p)).join(', ')}`, refType: 'login', refId: user._id });
  res.json({ success: true, login: formatLogin(user, req), logins: await allLogins(req), ...(passwordChanged ? { loggedOutEverywhere: true } : {}) });
});

module.exports = { listTeam, createLogin, updateLogin, convertOldLogin };
