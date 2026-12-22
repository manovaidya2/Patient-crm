const mongoose = require('mongoose');
const User = require('../../models/User');
const { asyncHandler } = require('../../middleware/errorHandler');
const { dropOtherSockets } = require('../../utils/sessionGuard');
const input = require('../utils/input');
const { SALES_ROLES, SALES_ROLE_LIST, SALES_ROLE_LABELS } = require('../constants');
const { canManageSalesLogin, permissionsOf } = require('../utils/access');

// The Sales system's logins (asked 2026-12-19: "the Super Admin makes the Sales logins from the Sales tab"). The
// logins made earlier in Operation > Team Members with the Sales Team role are the same logins: they show here and
// are changed here from now on. A Sales login signs in on the same login page as everyone.
const fail = (res, status, message) => res.status(status).json({ success: false, message });
const FIELDS = 'name email phone role isActive deactivatedAt deactivatedByName createdAt';

const formatLogin = (user) => ({
  id: String(user._id),
  name: user.name,
  email: user.email,
  phone: user.phone || '',
  role: user.role,
  roleLabel: SALES_ROLE_LABELS[user.role] || user.role,
  isActive: user.isActive !== false,
  deactivatedAt: user.deactivatedAt || null,
  deactivatedByName: user.deactivatedByName || '',
  createdAt: user.createdAt || null,
});

const allLogins = async () => (await User.find({ role: { $in: SALES_ROLE_LIST } }).select(FIELDS).sort({ isActive: -1, name: 1 }).lean()).map(formatLogin);

// @route GET /api/sales/team   (Super Admin)
const listTeam = asyncHandler(async (req, res) => {
  res.json({ success: true, logins: await allLogins(), can: permissionsOf(req.sales.level) });
});

// @route POST /api/sales/team   { name, email, password, phone }   (Super Admin)
const createLogin = asyncHandler(async (req, res) => {
  const body = req.body || {};
  const role = SALES_ROLES.TEAM;
  if (!canManageSalesLogin(req.sales.level, role)) return fail(res, 403, 'Only the Super Admin can add a Sales login');
  const name = input.text(body.name, 100);
  const email = input.email(body.email);
  const phone = input.phone(body.phone);
  const password = String(body.password || '');
  if (name.length < 2) return fail(res, 400, 'Enter the name');
  if (!email) return fail(res, 400, 'Enter a valid email (the person signs in with it)');
  if (phone === undefined) return fail(res, 400, 'Enter a valid phone number');
  if (password.length < 6) return fail(res, 400, 'The password must be at least 6 characters');
  if (await User.exists({ email })) return fail(res, 400, 'A login with this email already exists');
  let user;
  try {
    user = await User.create({ name, email, password, role, phone, createdBy: req.user._id });
  } catch (error) {
    if (error?.code === 11000) return fail(res, 400, 'A login with this email already exists');
    throw error;
  }
  res.status(201).json({ success: true, login: formatLogin(user), logins: await allLogins() });
});

// @route PATCH /api/sales/team/:id   { name?, email?, phone?, password?, isActive? }   (Super Admin)
const updateLogin = asyncHandler(async (req, res) => {
  const user = mongoose.isValidObjectId(req.params.id) ? await User.findById(req.params.id) : null;
  if (!user || !SALES_ROLE_LIST.includes(user.role)) return fail(res, 404, 'This Sales login was not found');
  if (!canManageSalesLogin(req.sales.level, user.role)) return fail(res, 403, 'Only the Super Admin can change a Sales login');
  const body = req.body || {};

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
  let switchedOff = false;
  if (body.isActive !== undefined) {
    const active = body.isActive === true || body.isActive === 'true';
    switchedOff = user.isActive !== false && !active;
    if (switchedOff) Object.assign(user, { deactivatedAt: new Date(), deactivatedByName: req.user.name || '' });
    if (active) Object.assign(user, { deactivatedAt: null, deactivatedByName: '' });
    user.isActive = active;
  }
  const passwordChanged = body.password !== undefined && body.password !== '';
  if (passwordChanged) {
    if (String(body.password).length < 6) return fail(res, 400, 'The password must be at least 6 characters');
    user.password = String(body.password); // signs the person out everywhere (passwordChangedAt)
  }
  await user.save();
  // The person is signed out on every device they were working on.
  if (passwordChanged || switchedOff) dropOtherSockets(req.app?.get?.('io'), user._id);
  res.json({ success: true, login: formatLogin(user), logins: await allLogins(), ...(passwordChanged ? { loggedOutEverywhere: true } : {}) });
});

module.exports = { listTeam, createLogin, updateLogin, formatLogin };
