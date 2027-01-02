const HrEmployee = require('../models/HrEmployee');
const { asyncHandler } = require('../../middleware/errorHandler');
const { systemsList, describeRole } = require('../connectors');
const { permissionsOf } = require('../utils/access');
const { buildPerson, overviewOf } = require('../utils/person');
const { readProfile, checkProfile, changedLabels } = require('../utils/employeeInput');
const { today } = require('../utils/dates');
const { loadSettings, loadPeople, findPerson, nextCode, ensureProfile } = require('../services/people');

// "Reports to" comes as any person id (a login's or an HR record's); it is stored as the senior's HR record.
const resolveSenior = async (value, req) => {
  if (!value.reportsTo) return '';
  const senior = await ensureProfile(String(value.reportsTo), req);
  if (!senior) return 'The senior chosen in "Reports to" was not found';
  value.reportsTo = senior._id;
  return '';
};

const fail = (res, status, message) => res.status(status).json({ success: false, message });
const plain = (doc) => (doc?.toObject ? doc.toObject() : doc);
const officeOf = (settings) => ({ shiftStart: settings.shiftStart, shiftEnd: settings.shiftEnd, graceMinutes: settings.graceMinutes, weeklyOff: settings.weeklyOff, probationDays: settings.probationDays });
const historyOf = (profile) => [...(profile?.history || [])].reverse().slice(0, 50).map((entry) => ({ at: entry.at, byName: entry.byName, changes: entry.changes }));

// @route GET /api/hr/me   Who the signed-in person is inside HR, and whether the Super Admin has HR switched on.
const me = asyncHandler(async (req, res) => {
  const { level, system } = req.hr;
  res.json({ success: true, level, can: permissionsOf(level), system: { on: system.on, added: Boolean(system.added), name: system.name } });
});

// @route GET /api/hr/overview   The HR Dashboard's numbers.
const overview = asyncHandler(async (req, res) => {
  const settings = await loadSettings();
  const people = await loadPeople(settings);
  res.json({ success: true, overview: overviewOf(people, { settings, today: today(), systems: systemsList() }), office: officeOf(settings) });
});

// @route GET /api/hr/employees   Everyone: the logins of the connected systems and the staff without a login.
const listEmployees = asyncHandler(async (req, res) => {
  const settings = await loadSettings();
  const people = await loadPeople(settings);
  res.json({ success: true, people, systems: systemsList(), departments: settings.departments, office: officeOf(settings), can: permissionsOf(req.hr.level) });
});

// @route GET /api/hr/employees/:id
const getEmployee = asyncHandler(async (req, res) => {
  const found = await findPerson(req.params.id);
  if (!found) return fail(res, 404, 'This person was not found');
  const settings = await loadSettings();
  res.json({
    success: true,
    person: buildPerson({ user: found.user, profile: plain(found.profile), settings }),
    history: historyOf(found.profile),
    systems: systemsList(), departments: settings.departments, office: officeOf(settings), can: permissionsOf(req.hr.level),
  });
});

// Saves a new HR record with the next employee code (tried again if two people save at the same moment).
const createWithCode = async (fields) => {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await HrEmployee.create({ ...fields, code: fields.code || await nextCode() });
    } catch (error) {
      const codeClash = error?.code === 11000 && error.keyPattern?.code;
      if (!codeClash || fields.code || attempt >= 4) throw error;
    }
  }
};
const codeTaken = (error) => error?.code === 11000 && error.keyPattern?.code;

// @route POST /api/hr/employees   A person who works without a login (housekeeping, security ...).
const createEmployee = asyncHandler(async (req, res) => {
  const { value, error } = readProfile(req.body, { hasLogin: false, canSetAside: false });
  if (error) return fail(res, 400, error);
  const seniorProblem = await resolveSenior(value, req);
  if (seniorProblem) return fail(res, 400, seniorProblem);
  const record = { system: 'operation', employmentType: 'full_time', status: 'active', ...value };
  const problem = checkProfile(record, { hasLogin: false, today: today() });
  if (problem) return fail(res, 400, problem);
  try {
    const profile = await createWithCode({
      ...record, user: null, createdBy: req.user._id, createdByName: req.user.name || '', updatedByName: req.user.name || '',
      history: [{ at: new Date(), by: req.user._id, byName: req.user.name || '', changes: ['Added to HR'] }],
    });
    const settings = await loadSettings();
    res.status(201).json({ success: true, person: buildPerson({ profile: plain(profile), settings }) });
  } catch (err) {
    if (codeTaken(err)) return fail(res, 400, `Employee code ${record.code} is already used by someone else`);
    throw err;
  }
});

// @route PATCH /api/hr/employees/:id   HR's details of a person. The first save for a login makes its HR record.
const updateEmployee = asyncHandler(async (req, res) => {
  const found = await findPerson(req.params.id);
  if (!found) return fail(res, 404, 'This person was not found');
  const { user } = found;
  let { profile } = found;
  const hasLogin = Boolean(user);
  const { value, error } = readProfile(req.body, { hasLogin, canSetAside: permissionsOf(req.hr.level).setAside });
  if (error) return fail(res, 400, error);
  // A login cannot be set aside while HR keeps no login for it (staff without a login are simply marked Exited).
  if (!hasLogin && value.excluded) return fail(res, 400, 'Only a login can be marked as not an employee. For staff without a login, set the status to Exited.');

  const seniorProblem = await resolveSenior(value, req);
  if (seniorProblem) return fail(res, 400, seniorProblem);
  if (value.reportsTo && ((profile && String(value.reportsTo) === String(profile._id)) || (user && (await findPerson(String(value.reportsTo)))?.user?._id?.toString() === String(user._id)))) return fail(res, 400, 'A person cannot report to themselves');
  const before = plain(profile) || {};
  // A raise or a cut goes through Performance & Growth (HR proposes, the HR Admin / Super Admin approves). Once a
  // salary is set, HR can change only its split here; the HR Admin and the Super Admin may change the total too.
  if (value.pay && value.pay.monthDays === undefined) value.pay.monthDays = Number(before.pay?.monthDays) || 0;
  const total = (pay) => ['basic', 'hra', 'allowance'].reduce((sum, key) => sum + (Number(pay?.[key]) || 0), 0);
  if (value.pay && total(before.pay) > 0 && total(value.pay) !== total(before.pay) && !permissionsOf(req.hr.level).setAside) {
    return fail(res, 403, 'A salary change (raise or cut) is proposed in Performance & Growth and approved by the HR Admin. Here you can only change how the same total is split.');
  }
  const record = { ...before, ...value };
  const problem = checkProfile(record, { hasLogin, today: today() });
  if (problem) return fail(res, 400, problem);
  const changes = changedLabels(before, value);
  const stamp = { at: new Date(), by: req.user._id, byName: req.user.name || '' };

  try {
    if (!profile) {
      profile = await createWithCode({
        ...value, user: user._id, system: describeRole(user.role).system || 'operation', name: user.name, email: user.email,
        createdBy: req.user._id, createdByName: req.user.name || '', updatedByName: req.user.name || '',
        history: [{ ...stamp, changes: ['HR profile started', ...changes] }],
      });
    } else {
      if (!changes.length) return fail(res, 400, 'Nothing was changed');
      profile.set(value);
      // The login's name is kept here too, so the record still reads if the login is ever removed.
      if (user) profile.set({ name: user.name, email: user.email, system: describeRole(user.role).system || profile.system });
      profile.updatedByName = req.user.name || '';
      profile.history.push({ ...stamp, changes });
      await profile.save();
    }
  } catch (err) {
    if (codeTaken(err)) return fail(res, 400, `Employee code ${value.code} is already used by someone else`);
    throw err;
  }
  const settings = await loadSettings();
  res.json({ success: true, person: buildPerson({ user, profile: plain(profile), settings }), history: historyOf(profile) });
});

module.exports = { me, overview, listEmployees, getEmployee, createEmployee, updateEmployee };
