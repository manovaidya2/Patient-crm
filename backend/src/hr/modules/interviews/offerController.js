const mongoose = require('mongoose');
const { asyncHandler } = require('../../../middleware/errorHandler');
const User = require('../../../models/User');
const { ROLE_LABELS } = require('../../../constants/roles');
const HrCandidate = require('../../models/HrCandidate');
const HrOffer = require('../../models/HrOffer');
const HrRequest = require('../../models/HrRequest');
const HrEmployee = require('../../models/HrEmployee');
const HrScorecard = require('./models/HrScorecard');
const { OFFER_STATUSES, CLOSED_STAGES, roleFamilyOf } = require('../../constants');
const { loadSettings, nextCode } = require('../../services/people');
const { logActivity } = require('../../services/activity');
const { isHrAdminLevel } = require('../../utils/access');
const { HR_LEVELS } = require('../../constants');
const { loginPlaceOf } = require('../../connectors');
const input = require('../../utils/input');
const { today } = require('../../utils/dates');
const { viewCandidate } = require('./interviewController');
const { rulesOf } = require('./scoring');
const { applyStage } = require('../../services/candidateStage');

const fail = (res, status, message, extra = {}) => res.status(status).json({ success: false, message, ...extra });
const validId = (id) => mongoose.isValidObjectId(id);
const OPEN_OFFER = ['Draft', 'Sent', 'Negotiating'];
const FINAL_STAGES = ['Round 2 (Role)', 'Final round', 'Offer'];
const REFERENCES = ['No', 'Partial', 'Yes'];

// Monthly CTC split as the sample does on joining: basic 60%, HRA 25%, the rest allowance.
const splitPay = (ctc) => {
  const total = Math.max(0, Math.round(Number(ctc) || 0));
  const basic = Math.round(total * 0.6);
  const hra = Math.round(total * 0.25);
  return { ctc: total, basic, hra, allowance: total - basic - hra };
};
// The business system a hire works in, and the login they would get there.
// (A job without a login is kept with Operation. `where` / `by`: where that system's logins are made and who makes
// them; `ownerOnly`: only the Super Admin makes them, e.g. a Sales login.)
const placeOfFamily = (family) => loginPlaceOf(roleFamilyOf(family).login) || { system: 'operation', systemName: 'Operation', where: 'Operation > Team Members', by: 'Admin', ownerOnly: false };
const systemOfFamily = (family) => placeOfFamily(family).system;
const loginOf = (family) => {
  const role = roleFamilyOf(family).login;
  return role ? { role, label: ROLE_LABELS[role] || role, ...placeOfFamily(family) } : null;
};

const viewOffer = (offer, candidate) => ({
  id: String(offer._id), candidateId: String(offer.candidate), candidateName: offer.candidateName || candidate?.name || '',
  role: offer.role || '', department: offer.department || '', ctc: offer.ctc || 0, joiningDate: offer.joiningDate || '', offerDate: offer.offerDate || '',
  status: offer.status, referencesChecked: offer.referencesChecked || 'No', notes: offer.notes || '',
  employeeId: offer.employee ? String(offer.employee) : '', createdByName: offer.createdByName || '', updatedByName: offer.updatedByName || '', updatedAt: offer.updatedAt,
  candidate: candidate ? { stage: candidate.stage, roleFamily: candidate.roleFamily || 'other', roleFamilyName: roleFamilyOf(candidate.roleFamily).name, expectedSalary: candidate.expectedSalary || 0, email: candidate.email || '', phone: candidate.phone || '' } : null,
  login: candidate ? loginOf(candidate.roleFamily) : null,
});

const readOffer = (body = {}, { partial = false } = {}) => {
  const value = {};
  const problems = [];
  const sent = (key) => body[key] !== undefined;
  if (!partial || sent('role')) { value.role = input.text(body.role, 80); if (!value.role) problems.push('Enter the role offered'); }
  if (!partial || sent('ctc')) {
    const ctc = Number(body.ctc);
    if (!Number.isFinite(ctc) || ctc <= 0 || ctc > 10000000) problems.push('Enter the monthly CTC in rupees');
    else value.ctc = Math.round(ctc);
  }
  if (!partial || sent('joiningDate')) { const d = input.day(body.joiningDate); if (d === undefined) problems.push('Enter a valid joining date'); else value.joiningDate = d; }
  if (!partial || sent('offerDate')) { const d = input.day(body.offerDate || (partial ? '' : today())); if (d === undefined) problems.push('Enter a valid offer date'); else value.offerDate = d; }
  if (!partial || sent('status')) { const s = body.status || 'Draft'; if (!OFFER_STATUSES.includes(s)) problems.push('Choose the offer status'); else value.status = s; }
  if (!partial || sent('referencesChecked')) { const r = body.referencesChecked || 'No'; if (!REFERENCES.includes(r)) problems.push('Choose whether the references were checked'); else value.referencesChecked = r; }
  if (!partial || sent('notes')) value.notes = input.longText(body.notes, 1000);
  if (sent('department')) value.department = input.text(body.department, 60);
  return problems.length ? { error: problems[0] } : { value };
};
const checkOffer = (offer) => {
  if (offer.status === 'Accepted' && !offer.joiningDate) return 'Enter the joining date before marking the offer Accepted';
  if (offer.joiningDate && offer.offerDate && offer.joiningDate < offer.offerDate) return 'The joining date cannot be before the offer date';
  return '';
};

// @route GET /api/hr/interviews/offers   Every tab of Final Round & Offers.
const listOffers = asyncHandler(async (req, res) => {
  const [settings, offers, candidates, cards] = await Promise.all([
    loadSettings(),
    HrOffer.find({}).sort({ createdAt: -1 }).lean(),
    HrCandidate.find({}).select('name phone email role roleFamily stage source experienceYears currentSalary expectedSalary noticeDays location request employee').lean(),
    HrScorecard.find({}).select('candidate round pct decision createdAt').sort({ createdAt: 1 }).lean(),
  ]);
  const byId = new Map(candidates.map((c) => [String(c._id), c]));
  const latestOffer = new Map();
  offers.forEach((o) => { if (!latestOffer.has(String(o.candidate))) latestOffer.set(String(o.candidate), o); });
  const latestRound = new Map();
  cards.forEach((card) => { latestRound.set(`${card.candidate}|${card.round}`, card); });
  const roundCell = (cid, round) => { const card = latestRound.get(`${cid}|${round}`); return card ? { pct: card.pct, decision: card.decision || null } : null; };

  const finalDecisions = candidates.filter((c) => FINAL_STAGES.includes(c.stage)).map((c) => {
    const offer = latestOffer.get(String(c._id));
    return {
      ...viewCandidate(c),
      rounds: { 'Round 1 (HR)': roundCell(c._id, 'Round 1 (HR)'), 'Round 2 (Role)': roundCell(c._id, 'Round 2 (Role)') || roundCell(c._id, 'Trial or task'), 'Final round': roundCell(c._id, 'Final round') },
      offer: offer ? { id: String(offer._id), status: offer.status, referencesChecked: offer.referencesChecked } : null,
    };
  }).sort((a, b) => FINAL_STAGES.indexOf(b.stage) - FINAL_STAGES.indexOf(a.stage) || a.name.localeCompare(b.name));

  const employees = await HrEmployee.find({ _id: { $in: offers.map((o) => o.employee).filter(Boolean) } }).select('code user status loginRequest').lean();
  const employeeOf = new Map(employees.map((e) => [String(e._id), e]));
  res.json({
    success: true,
    today: today(),
    offers: offers.map((o) => viewOffer(o, byId.get(String(o.candidate)))),
    finalDecisions,
    joining: offers.filter((o) => o.status === 'Accepted').map((o) => {
      const e = o.employee ? employeeOf.get(String(o.employee)) : null;
      const view = viewOffer(o, byId.get(String(o.candidate)));
      // Joined, login not made yet: where the request waits.
      const waitsAt = e && !e.user && e.status !== 'exited' && e.loginRequest?.state !== 'dismissed' && view.login ? view.login.where : '';
      return { ...view, employee: e ? { id: e.user ? String(e.user) : String(e._id), code: e.code || '', hasLogin: Boolean(e.user), loginWaitsAt: waitsAt } : null };
    }),
    candidates: candidates.filter((c) => !CLOSED_STAGES.includes(c.stage)).map(viewCandidate).sort((a, b) => a.name.localeCompare(b.name)),
    statuses: OFFER_STATUSES, references: REFERENCES,
    departments: settings.departments,
    canCreateLogin: isHrAdminLevel(req.hr.level),
    // A login only the Super Admin makes (Sales) is offered at joining to the Super Admin alone.
    isOwner: req.hr.level === HR_LEVELS.OWNER,
    rules: rulesOf(settings),
  });
});

// @route POST /api/hr/interviews/offers   { candidate, role, ctc, joiningDate, offerDate, status, referencesChecked, notes }
const createOffer = asyncHandler(async (req, res) => {
  const candidate = validId(req.body?.candidate) ? await HrCandidate.findById(req.body.candidate) : null;
  if (!candidate) return fail(res, 400, 'Choose the candidate');
  if (CLOSED_STAGES.includes(candidate.stage)) return fail(res, 400, `${candidate.name} is ${candidate.stage}. An offer is only for an active candidate.`);
  const open = await HrOffer.findOne({ candidate: candidate._id, $or: [{ status: { $in: OPEN_OFFER } }, { status: 'Accepted', employee: null }] }).lean();
  if (open) return fail(res, 400, `${candidate.name} already has an offer that is ${open.status}. Edit that offer instead.`);
  const { value, error } = readOffer({ role: candidate.role || roleFamilyOf(candidate.roleFamily).name, ctc: candidate.expectedSalary || undefined, ...req.body });
  if (error) return fail(res, 400, error);
  const problem = checkOffer(value);
  if (problem) return fail(res, 400, problem);
  const request = candidate.request ? await HrRequest.findById(candidate.request).select('department').lean() : null;
  const offer = await HrOffer.create({
    ...value, candidate: candidate._id, candidateName: candidate.name, request: candidate.request || null,
    department: value.department || request?.department || roleFamilyOf(candidate.roleFamily).department || '',
    createdByName: req.user.name || '', updatedByName: req.user.name || '',
  });
  const moved = candidate.stage !== 'Offer';
  if (moved) { await applyStage(candidate, 'Offer', { note: `Offer made: ${offer.role}`, byName: req.user.name || '' }); candidate.updatedByName = req.user.name || ''; await candidate.save(); }
  logActivity(req, { area: 'offers', action: 'Offer created', text: `Offer for ${candidate.name}: ${offer.role}, ₹${offer.ctc.toLocaleString('en-IN')} a month (${offer.status})${moved ? '; moved to Offer' : ''}`, refType: 'candidate', refId: candidate._id });
  res.status(201).json({ success: true, offer: viewOffer(offer, candidate) });
});

// @route PATCH /api/hr/interviews/offers/:id
const updateOffer = asyncHandler(async (req, res) => {
  const offer = validId(req.params.id) ? await HrOffer.findById(req.params.id) : null;
  if (!offer) return fail(res, 404, 'This offer was not found');
  const { value, error } = readOffer(req.body, { partial: true });
  if (error) return fail(res, 400, error);
  // Once the person is an employee, the offer is a record: only its notes can change.
  if (offer.employee && Object.keys(value).some((key) => key !== 'notes')) return fail(res, 400, 'The employee has been created from this offer, so only its notes can change. Change pay on the employee\'s profile.');
  if (!Object.keys(value).length) return fail(res, 400, 'Nothing to save');
  const before = offer.status;
  offer.set(value);
  const problem = checkOffer(offer);
  if (problem) return fail(res, 400, problem);
  offer.updatedByName = req.user.name || '';
  // Declined by the candidate (or accepted and then did not join) / withdrawn by us: the candidate leaves the
  // pipeline with that reason.
  const reasonText = input.text(req.body?.statusReason, 200);
  if (['Declined', 'Withdrawn'].includes(offer.status) && before !== offer.status && reasonText.length > 200) return fail(res, 400, 'Keep the reason short');
  await offer.save();
  if (['Declined', 'Withdrawn'].includes(offer.status) && before !== offer.status) {
    const person = await HrCandidate.findById(offer.candidate);
    if (person && !CLOSED_STAGES.includes(person.stage)) {
      const didNotJoin = req.body?.didNotJoin === true || req.body?.didNotJoin === 'true';
      const to = offer.status === 'Declined' ? 'Dropped' : 'Rejected';
      const reason = offer.status === 'Declined' ? (didNotJoin ? 'Did not join' : 'Declined the offer') : 'Position filled';
      await applyStage(person, to, { reason, round: 'Offer', note: reasonText || (offer.status === 'Withdrawn' ? 'Offer withdrawn' : ''), byName: req.user.name || '' });
      person.updatedByName = req.user.name || '';
      await person.save();
    }
  }
  logActivity(req, { area: 'offers', action: before !== offer.status ? `Offer ${offer.status.toLowerCase()}` : 'Offer updated', text: `${offer.candidateName}: ${offer.role}, ₹${(offer.ctc || 0).toLocaleString('en-IN')} a month · ${before !== offer.status ? `${before} → ${offer.status}` : offer.status}`, refType: 'candidate', refId: offer.candidate });
  const candidate = await HrCandidate.findById(offer.candidate).lean();
  res.json({ success: true, offer: viewOffer(offer, candidate) });
});

// Saves the HR record with the next free employee code (tried again if two people save at the same moment).
const createEmployeeRecord = async (fields) => {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await HrEmployee.create({ ...fields, code: await nextCode() });
    } catch (error) {
      if (!(error?.code === 11000 && error.keyPattern?.code) || attempt >= 4) throw error;
    }
  }
};

// @route POST /api/hr/interviews/offers/:id/hire   { joiningDate, department, designation, createLogin, email, password }
// "Create employee and start TRP": the HR record (on probation, so Onboarding & TRP picks it up), the candidate marked
// Joined, the manpower request counted, and - for the HR Admin / Super Admin - the login in the system they will work in.
const hireFromOffer = asyncHandler(async (req, res) => {
  const offer = validId(req.params.id) ? await HrOffer.findById(req.params.id) : null;
  if (!offer) return fail(res, 404, 'This offer was not found');
  if (offer.status !== 'Accepted') return fail(res, 400, 'Only an accepted offer can become an employee. Mark the offer Accepted first.');
  if (offer.employee) return fail(res, 400, 'The employee has already been created from this offer');
  const candidate = await HrCandidate.findById(offer.candidate);
  if (!candidate) return fail(res, 404, 'The candidate of this offer was not found');
  if (candidate.employee) return fail(res, 400, `${candidate.name} is already an employee`);

  const body = req.body || {};
  if (candidate.request) {
    const request = await HrRequest.findById(candidate.request).select('role positions filled status').lean();
    const full = request && (request.status === 'Cancelled' || (request.filled || 0) >= (request.positions || 1));
    const overFill = body.overFill === true || body.overFill === 'true';
    if (full && !(overFill && isHrAdminLevel(req.hr.level))) {
      return fail(res, 409, request.status === 'Cancelled'
        ? `The manpower request "${request.role}" is cancelled. ${isHrAdminLevel(req.hr.level) ? 'Tick "Hire anyway" to go ahead.' : 'Ask the HR Admin.'}`
        : `The manpower request "${request.role}" is already full (${request.filled} of ${request.positions}). ${isHrAdminLevel(req.hr.level) ? 'Tick "Hire anyway" to hire one more.' : 'Ask the HR Admin.'}`, { full: true });
    }
  }
  const joiningDate = input.day(body.joiningDate || offer.joiningDate);
  if (!joiningDate) return fail(res, 400, 'Enter the joining date');
  const family = candidate.roleFamily || 'other';
  const department = input.text(body.department, 60) || offer.department || roleFamilyOf(family).department || '';
  if (!department) return fail(res, 400, 'Choose the department');
  const designation = input.text(body.designation, 80) || offer.role || candidate.role || roleFamilyOf(family).name;
  const phone = input.phone(candidate.phone) || '';

  // The login, checked before anything is saved.
  const wantsLogin = body.createLogin === true || body.createLogin === 'true';
  let login = null;
  if (wantsLogin) {
    if (!isHrAdminLevel(req.hr.level)) return fail(res, 403, 'Only the HR Admin or the Super Admin can create a login');
    login = loginOf(family);
    if (!login) return fail(res, 400, `A ${roleFamilyOf(family).name} job has no login in any system. Create the employee without a login.`);
    if (login.ownerOnly && req.hr.level !== HR_LEVELS.OWNER) return fail(res, 403, `Only the Super Admin makes a ${login.systemName} login. Create the employee without the login: the request goes to ${login.where}.`);
    const email = input.email(body.email || candidate.email);
    if (!email) return fail(res, 400, 'Enter the login email (the person signs in with it)');
    if (await User.exists({ email })) return fail(res, 400, 'A login with this email already exists');
    const password = String(body.password || '');
    if (password.length < 6) return fail(res, 400, 'The temporary password must be at least 6 characters');
    login = { ...login, email, password };
  }

  // Claim the offer first, so two clicks never make two employees.
  const employeeId = new mongoose.Types.ObjectId();
  const claimed = await HrOffer.findOneAndUpdate({ _id: offer._id, employee: null, status: 'Accepted' }, { $set: { employee: employeeId, joiningDate, updatedByName: req.user.name || '' } }, { new: true });
  if (!claimed) return fail(res, 409, 'The employee has already been created from this offer');

  let profile;
  try {
    profile = await createEmployeeRecord({
      _id: employeeId, user: null, system: systemOfFamily(family), name: candidate.name, email: login?.email || candidate.email || '', phone,
      roleFamily: family, department, designation, employmentType: 'full_time', status: 'probation', joiningDate,
      pay: splitPay(offer.ctc), candidate: candidate._id, offer: offer._id,
      // No login made here: it is asked from where this system's logins are made (Team Members / Roles & Access).
      ...(loginOf(family) && !login ? { loginRequest: { state: 'pending', at: new Date(), byName: req.user.name || '' } } : {}),
      documents: candidate.resume ? [{ name: 'Resume', status: 'received', file: candidate.resume, fileName: candidate.resumeName || 'Resume', at: new Date(), byName: req.user.name || '' }] : [],
      notes: `From candidate ${candidate.name} (${candidate.source || 'source not noted'}).`,
      createdBy: req.user._id, createdByName: req.user.name || '', updatedByName: req.user.name || '',
      history: [{ at: new Date(), by: req.user._id, byName: req.user.name || '', changes: [`Hired from the offer (${offer.role}, ₹${(offer.ctc || 0).toLocaleString('en-IN')} a month); TRP and probation started`] }],
    });
  } catch (error) {
    await HrOffer.updateOne({ _id: offer._id, employee: employeeId }, { $set: { employee: null } });
    throw error;
  }

  candidate.set({ stage: 'Joined (TRP)', stageAt: new Date(), employee: profile._id, updatedByName: req.user.name || '' });
  await candidate.save();

  const requestId = candidate.request || offer.request;
  let requestNote = '';
  if (requestId) {
    const request = await HrRequest.findByIdAndUpdate(requestId, { $inc: { filled: 1 }, $set: { updatedByName: req.user.name || '' } }, { new: true });
    if (request && request.status !== 'Cancelled' && request.filled >= request.positions && request.status !== 'Filled') {
      request.status = 'Filled';
      await request.save();
      requestNote = `; request "${request.role}" filled`;
    } else if (request) requestNote = `; request "${request.role}" ${request.filled} of ${request.positions} filled`;
  }

  // The login, last: if it fails, the employee stays and the login can be made later from its system.
  let loginResult = null;
  if (login) {
    try {
      const user = await User.create({ name: candidate.name, email: login.email, password: login.password, role: login.role, phone, createdBy: req.user._id });
      profile.user = user._id;
      profile.history.push({ at: new Date(), by: req.user._id, byName: req.user.name || '', changes: [`${login.label} login created in ${login.systemName}`] });
      await profile.save();
      loginResult = { created: true, email: login.email, roleLabel: login.label, system: login.system };
    } catch (error) {
      loginResult = { created: false, message: error?.code === 11000 ? 'A login with this email already exists' : 'The login could not be created. Create it from its system.' };
      await HrEmployee.updateOne({ _id: profile._id }, { $set: { loginRequest: { state: 'pending', at: new Date(), byName: req.user.name || '' } } });
    }
  }
  // Where the login will be made, when it was not made here.
  const wanted = loginOf(family);
  const loginRequested = wanted && !loginResult?.created ? { roleLabel: wanted.label, where: wanted.where } : null;

  logActivity(req, {
    area: 'offers', action: 'Employee created',
    text: `${candidate.name} joined as ${designation} (${department}) on ${joiningDate}, code ${profile.code}${requestNote}${loginResult?.created ? `; ${loginResult.roleLabel} login created` : ''}`,
    refType: 'employee', refId: profile._id,
  });
  res.status(201).json({ success: true, employee: { id: profile.user ? String(profile.user) : String(profile._id), profileId: String(profile._id), code: profile.code, name: profile.name }, login: loginResult, loginRequested });
});

module.exports = { listOffers, createOffer, updateOffer, hireFromOffer, splitPay, loginOf, systemOfFamily };
