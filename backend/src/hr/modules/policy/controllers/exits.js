const { asyncHandler } = require('../../../../middleware/errorHandler');
const User = require('../../../../models/User');
const { dropOtherSockets } = require('../../../../utils/sessionGuard');
const { ROLES } = require('../../../../constants/roles');
const { SUPER_ADMIN } = require('../../../../constants/platform');
const input = require('../../../utils/input');
const { today, addDays } = require('../../../utils/dates');
const { logActivity } = require('../../../services/activity');
const { HrExit } = require('../models');
const { getLibrary } = require('../utils/library');
const { lists } = require('../utils/defaults');
const { noticeDaysFor, lastWorkingDayFrom, fullAndFinal, daysServedBy } = require('../utils/rules');
const { fail, isId, isAdmin, peopleIndex, personOfProfile, personOfAnyId, setEmployeeStatus, ensureProfile, loadSettings, note } = require('./common');

// Exit Management: Received -> Acknowledged -> In notice -> Handover -> Exit interview -> Full and final -> Closed.
// Starting a case puts the person on notice (HR status 'notice' and the last working day); closing it marks them
// Exited. The full and final is approved by the HR Admin or the Super Admin; only they can switch the login off.
const OPEN_STEPS = lists.exitStatuses.filter((s) => s !== 'Closed');

const fnfOf = (doc, person) => fullAndFinal({
  pay: person?.pay || {}, lastWorkingDay: doc.lastWorkingDay, payDays: doc.fnf?.payDays, incentive: doc.fnf?.incentive,
  advance: doc.fnf?.advance, other: doc.fnf?.other, noticeDays: doc.noticeDays, daysServed: doc.daysServed,
});

const viewCase = (doc, person, { full = false } = {}) => {
  const view = {
    id: String(doc._id), employeeId: String(doc.employee), personId: person?.id || '', personName: person?.name || doc.personName,
    designation: person?.designation || '', department: person?.department || '', hasLogin: Boolean(person?.hasLogin), loginActive: person?.loginActive ?? null,
    resignationDate: doc.resignationDate, receivedBy: doc.receivedBy, scenario: doc.scenario, reason: doc.reason, noticeDays: doc.noticeDays,
    lastWorkingDay: doc.lastWorkingDay, daysServed: doc.daysServed, status: doc.status, outcome: doc.outcome, notes: doc.notes,
    checklistDone: (doc.checklist || []).filter((c) => c.done).length, checklistTotal: (doc.checklist || []).length,
    fnfStatus: doc.fnf?.status || 'draft', loginSwitchedOff: Boolean(doc.loginSwitchedOff), closedAt: doc.closedAt, createdAt: doc.createdAt,
  };
  if (!full) return view;
  return {
    ...view,
    checklist: (doc.checklist || []).map((c) => ({ item: c.item, done: Boolean(c.done), at: c.at, byName: c.byName || '' })),
    interview: { answers: doc.interview?.answers || [], recommend: doc.interview?.recommend ?? null, at: doc.interview?.at || null, byName: doc.interview?.byName || '' },
    fnf: {
      payDays: doc.fnf?.payDays ?? null, incentive: doc.fnf?.incentive || 0, advance: doc.fnf?.advance || 0, other: doc.fnf?.other || 0, note: doc.fnf?.note || '',
      status: doc.fnf?.status || 'draft', submittedByName: doc.fnf?.submittedByName || '', submittedAt: doc.fnf?.submittedAt || null,
      decidedByName: doc.fnf?.decidedByName || '', decidedAt: doc.fnf?.decidedAt || null, decisionNote: doc.fnf?.decisionNote || '',
      // Approved / sent: the amounts as they were then. Draft: worked out now.
      result: doc.fnf?.result && ['submitted', 'approved'].includes(doc.fnf?.status) ? doc.fnf.result : fnfOf(doc, person),
      hasPay: Boolean(person && (person.pay?.basic || person.pay?.hra || person.pay?.allowance || person.pay?.ctc)),
    },
    timeline: [...(doc.timeline || [])].reverse(),
  };
};

// @route GET /api/hr/policy/exits
const listExits = asyncHandler(async (req, res) => {
  const settings = await loadSettings();
  const [docs, { people, byProfile }, library] = await Promise.all([HrExit.find({}).sort({ createdAt: -1 }).lean(), peopleIndex(settings), getLibrary()]);
  const day = today();
  const cases = docs.map((doc) => viewCase(doc, byProfile.get(String(doc.employee))));
  res.json({
    success: true,
    cases,
    kpis: {
      open: docs.filter((d) => d.status !== 'Closed').length,
      exits90: docs.filter((d) => d.outcome !== 'withdrawn' && d.lastWorkingDay && d.lastWorkingDay >= addDays(day, -90) && d.lastWorkingDay <= day).length,
      inNotice: people.filter((p) => !p.excluded && p.status === 'notice').length,
      toAcknowledge: docs.filter((d) => d.status === 'Received').length,
    },
    // On notice in HR (set elsewhere, e.g. TRP not selected) but with no open exit case yet.
    noticeWithoutCase: people.filter((p) => !p.excluded && p.status === 'notice' && !(p.profileId && docs.some((d) => d.status !== 'Closed' && String(d.employee) === p.profileId)))
      .map((p) => ({ id: p.id, name: p.name, designation: p.designation, exitDate: p.exitDate })),
    scenarios: library.scenarios, checklist: library.exitChecklist, lists: { statuses: lists.exitStatuses, receivedBy: lists.receivedBy, questions: lists.exitQuestions },
    notice: { probation: settings.noticeProbationDays, confirmed: settings.noticeConfirmedDays },
    canApprove: isAdmin(req),
  });
});

const loadCase = async (id) => (isId(id) ? HrExit.findById(id) : null);
const sendCase = async (res, doc, extra = {}) => {
  const person = await personOfProfile(doc.employee);
  const view = viewCase(doc.toObject ? doc.toObject() : doc, person, { full: true });
  // What Attendance & Payroll know for the settlement (paid days, incentive, advance owed), for "Fill from payroll".
  try { view.fnf.fromPayroll = await require('../../attendance/service').settlementFigures(doc.employee, doc.lastWorkingDay); } catch { view.fnf.fromPayroll = null; }
  res.json({ success: true, case: view, ...extra });
};

// @route GET /api/hr/policy/exits/:id
const getExit = asyncHandler(async (req, res) => {
  const doc = await loadCase(req.params.id);
  if (!doc) return fail(res, 404, 'Exit case not found');
  const library = await getLibrary();
  await sendCase(res, doc, { scenario: library.scenarios.find((s) => s.title === doc.scenario) || null, canApprove: isAdmin(req) });
});

// Reads the case form. Returns { value } or { error }.
const readCase = (body = {}, scenarios) => {
  const value = {};
  if (body.resignationDate !== undefined) { const d = input.day(body.resignationDate); if (!d) return { error: 'Enter the date the resignation was received' }; value.resignationDate = d; }
  if (body.receivedBy !== undefined) { if (!lists.receivedBy.includes(body.receivedBy)) return { error: 'Choose how it was received' }; value.receivedBy = body.receivedBy; }
  if (body.scenario !== undefined) { if (!scenarios.some((s) => s.title === body.scenario)) return { error: 'Choose the scenario from the playbook' }; value.scenario = body.scenario; }
  if (body.reason !== undefined) value.reason = input.text(body.reason, 500);
  if (body.notes !== undefined) value.notes = input.longText(body.notes, 2000);
  if (body.noticeDays !== undefined && body.noticeDays !== '') { const n = input.wholeNumber(body.noticeDays, 0, 365); if (n === undefined || n === null) return { error: 'Notice days: a number from 0 to 365' }; value.noticeDays = n; }
  if (body.lastWorkingDay !== undefined && body.lastWorkingDay !== '') { const d = input.day(body.lastWorkingDay); if (!d) return { error: 'Enter a valid last working day' }; value.lastWorkingDay = d; }
  if (body.daysServed !== undefined) { const n = input.wholeNumber(body.daysServed, 0, 400); if (n === undefined) return { error: 'Days served: a number from 0 to 400' }; value.daysServed = n; }
  return { value };
};

// @route POST /api/hr/policy/exits   { personId, resignationDate, receivedBy, scenario, reason, noticeDays?, lastWorkingDay?, notes }
const createExit = asyncHandler(async (req, res) => {
  const body = req.body || {};
  const library = await getLibrary();
  const settings = await loadSettings();
  const person = await personOfAnyId(body.personId, settings);
  if (!person) return fail(res, 400, 'Choose the employee');
  if (person.status === 'exited') return fail(res, 400, `${person.name} has already exited`);
  const { value, error } = readCase({ resignationDate: today(), receivedBy: 'Email', scenario: library.scenarios[0]?.title, ...body }, library.scenarios);
  if (error) return fail(res, 400, error);
  const profile = await ensureProfile(body.personId, req);
  if (await HrExit.exists({ employee: profile._id, status: { $ne: 'Closed' } })) return fail(res, 400, `${person.name} already has an open exit case`);
  // Notice: shorter on probation; last working day = resignation date + notice (both can be typed instead).
  if (value.noticeDays === undefined) value.noticeDays = noticeDaysFor(person.status, settings);
  // Someone already put on notice elsewhere (Joining) keeps the last working day set there.
  if (!value.lastWorkingDay && person.status === 'notice' && person.exitDate) value.lastWorkingDay = person.exitDate;
  if (!value.lastWorkingDay) value.lastWorkingDay = lastWorkingDayFrom(value.resignationDate, value.noticeDays);
  if (value.lastWorkingDay < value.resignationDate) return fail(res, 400, 'The last working day cannot be before the resignation date');
  const doc = await HrExit.create({
    ...value, employee: profile._id, personName: person.name, status: 'Received', statusBefore: person.status,
    checklist: library.exitChecklist.map((item) => ({ item, done: false })),
    createdByName: req.user.name || '', timeline: [note(req, `Case started (${value.scenario}). Last working day ${value.lastWorkingDay}.`)],
  });
  await setEmployeeStatus(profile._id, { status: 'notice', exitDate: value.lastWorkingDay }, req, 'exit case started');
  logActivity(req, { area: 'exits', action: 'Exit case started', text: `Started an exit case for ${person.name}: last working day ${value.lastWorkingDay}`, refType: 'exit', refId: doc._id });
  res.status(201).json({ success: true, id: String(doc._id) });
});

// @route PATCH /api/hr/policy/exits/:id   Case details and its step (not Closed: use close / withdraw).
const updateExit = asyncHandler(async (req, res) => {
  const doc = await loadCase(req.params.id);
  if (!doc) return fail(res, 404, 'Exit case not found');
  if (doc.status === 'Closed') return fail(res, 400, 'This case is closed');
  const library = await getLibrary();
  const { value, error } = readCase(req.body, library.scenarios);
  if (error) return fail(res, 400, error);
  const status = req.body?.status;
  if (status !== undefined) {
    if (status === 'Closed') return fail(res, 400, 'Use "Close case" to close it');
    if (!OPEN_STEPS.includes(status)) return fail(res, 400, 'Choose the step');
    value.status = status;
  }
  const lwd = value.lastWorkingDay ?? doc.lastWorkingDay;
  if (lwd && (value.resignationDate ?? doc.resignationDate) > lwd) return fail(res, 400, 'The last working day cannot be before the resignation date');
  // A changed amount basis after the F&F was sent makes it a draft again.
  const changesMoney = ['lastWorkingDay', 'noticeDays', 'daysServed'].some((k) => value[k] !== undefined && value[k] !== doc[k]);
  if (changesMoney && doc.fnf?.status === 'approved') return fail(res, 400, 'The full and final is approved. Ask the HR Admin to reopen it before changing the dates or days served.');
  const lines = [];
  if (value.status && value.status !== doc.status) lines.push(`Step: ${value.status}`);
  if (value.lastWorkingDay && value.lastWorkingDay !== doc.lastWorkingDay) lines.push(`Last working day: ${value.lastWorkingDay}`);
  doc.set(value);
  if (changesMoney && doc.fnf?.status === 'submitted') { doc.fnf.status = 'draft'; lines.push('Full and final back to draft (dates changed)'); }
  doc.timeline.push(note(req, lines.join('. ') || 'Details updated'));
  await doc.save();
  if (value.lastWorkingDay) await setEmployeeStatus(doc.employee, { exitDate: value.lastWorkingDay }, req, 'exit case');
  logActivity(req, { area: 'exits', action: value.status ? 'Exit step' : 'Exit case updated', text: `${doc.personName}: ${lines.join('. ') || 'details updated'}`, refType: 'exit', refId: doc._id });
  await sendCase(res, doc);
});

// @route PATCH /api/hr/policy/exits/:id/checklist   { index, done }
const tickChecklist = asyncHandler(async (req, res) => {
  const doc = await loadCase(req.params.id);
  if (!doc) return fail(res, 404, 'Exit case not found');
  if (doc.status === 'Closed') return fail(res, 400, 'This case is closed');
  const index = Number(req.body?.index);
  const item = doc.checklist[index];
  if (!Number.isInteger(index) || !item) return fail(res, 400, 'Checklist item not found');
  const done = req.body?.done === true || req.body?.done === 'true';
  item.done = done; item.at = done ? new Date() : null; item.byName = done ? req.user.name || '' : '';
  doc.markModified('checklist');
  await doc.save();
  logActivity(req, { area: 'exits', action: done ? 'Exit checklist ticked' : 'Exit checklist unticked', text: `${doc.personName}: ${item.item}`, refType: 'exit', refId: doc._id });
  await sendCase(res, doc);
});

// @route PUT /api/hr/policy/exits/:id/interview   { answers: [{ question, answer }], recommend }
const saveInterview = asyncHandler(async (req, res) => {
  const doc = await loadCase(req.params.id);
  if (!doc) return fail(res, 404, 'Exit case not found');
  const answers = (Array.isArray(req.body?.answers) ? req.body.answers : []).slice(0, 30)
    .map((a) => ({ question: input.text(a?.question, 200), answer: input.longText(a?.answer, 2000) })).filter((a) => a.question);
  if (!answers.some((a) => a.answer)) return fail(res, 400, 'Write at least one answer');
  const recommend = input.wholeNumber(req.body?.recommend, 0, 10);
  if (recommend === undefined) return fail(res, 400, 'Recommend: a number from 0 to 10');
  doc.interview = { answers, recommend, at: new Date(), byName: req.user.name || '' };
  // The first answer is the reason for leaving when none was given.
  if (!doc.reason && answers[0]?.answer) doc.reason = answers[0].answer.slice(0, 500);
  const item = doc.checklist.find((c) => /exit interview/i.test(c.item));
  if (item && !item.done) { item.done = true; item.at = new Date(); item.byName = req.user.name || ''; doc.markModified('checklist'); }
  doc.timeline.push(note(req, 'Exit interview recorded'));
  await doc.save();
  logActivity(req, { area: 'exits', action: 'Exit interview', text: `Recorded the exit interview of ${doc.personName}`, refType: 'exit', refId: doc._id });
  await sendCase(res, doc);
});

const money = (value) => { if (value === '' || value === null || value === undefined) return 0; const n = Number(value); return Number.isFinite(n) && n >= 0 && n <= 10000000 ? Math.round(n) : undefined; };

// @route PUT /api/hr/policy/exits/:id/fnf   { payDays, incentive, advance, other, note }  (draft or rejected only)
const saveFnf = asyncHandler(async (req, res) => {
  const doc = await loadCase(req.params.id);
  if (!doc) return fail(res, 404, 'Exit case not found');
  if (['submitted', 'approved'].includes(doc.fnf?.status)) return fail(res, 400, doc.fnf.status === 'approved' ? 'The full and final is approved and cannot be changed' : 'The full and final is waiting for approval. It can be changed after a decision.');
  const body = req.body || {};
  // Half days count (payroll's paid days can be 21.5).
  const rawDays = body.payDays === '' || body.payDays === null || body.payDays === undefined ? null : Number(body.payDays);
  const payDays = rawDays === null ? null : Number.isFinite(rawDays) && rawDays >= 0 && rawDays <= 31 && Number.isInteger(rawDays * 4) ? rawDays : undefined;
  if (payDays === undefined) return fail(res, 400, 'Paid days: a number from 0 to 31 (halves and quarters allowed, like 21.5 or 21.75)');
  const amounts = ['incentive', 'advance', 'other'].map((k) => [k, money(body[k])]);
  if (amounts.some(([, v]) => v === undefined)) return fail(res, 400, 'Amounts must be rupees, 0 or more');
  Object.assign(doc.fnf, { payDays, ...Object.fromEntries(amounts), note: input.text(body.note, 500), status: 'draft' });
  doc.markModified('fnf');
  await doc.save();
  logActivity(req, { area: 'exits', action: 'Full and final saved', text: `Updated the full and final of ${doc.personName}`, refType: 'exit', refId: doc._id });
  await sendCase(res, doc);
});

// @route POST /api/hr/policy/exits/:id/fnf/submit   Sends the full and final for the HR Admin's approval.
const submitFnf = asyncHandler(async (req, res) => {
  const doc = await loadCase(req.params.id);
  if (!doc) return fail(res, 404, 'Exit case not found');
  if (doc.status === 'Closed') return fail(res, 400, 'This case is closed');
  if (['submitted', 'approved'].includes(doc.fnf?.status)) return fail(res, 400, 'It was already sent');
  if (!doc.lastWorkingDay) return fail(res, 400, 'Set the last working day first');
  if (doc.daysServed === null || doc.daysServed === undefined) return fail(res, 400, 'Enter the days served first (they decide the notice shortfall)');
  const person = await personOfProfile(doc.employee);
  const result = fnfOf(doc, person);
  if (!result.gross) return fail(res, 400, `${doc.personName} has no salary in HR. Add it on the profile first, so the settlement can be worked out.`);
  Object.assign(doc.fnf, { result, status: 'submitted', submittedByName: req.user.name || '', submittedAt: new Date(), decidedByName: '', decidedAt: null, decisionNote: '' });
  if (doc.status !== 'Full and final') doc.status = 'Full and final';
  doc.markModified('fnf');
  doc.timeline.push(note(req, `Full and final sent for approval: net ${result.net}`));
  await doc.save();
  logActivity(req, { area: 'exits', action: 'Full and final sent', text: `Sent the full and final of ${doc.personName} for approval (net Rs ${result.net})`, refType: 'exit', refId: doc._id });
  await sendCase(res, doc);
});

// @route POST /api/hr/policy/exits/:id/fnf/approve | reject   (HR Admin / Super Admin)  { note }
const decideFnf = (approve) => asyncHandler(async (req, res) => {
  const doc = await loadCase(req.params.id);
  if (!doc) return fail(res, 404, 'Exit case not found');
  if (doc.fnf?.status !== 'submitted') return fail(res, 400, 'Nothing is waiting for approval on this case');
  const decisionNote = input.text(req.body?.note, 500);
  if (!approve && !decisionNote) return fail(res, 400, 'Write why it is sent back');
  Object.assign(doc.fnf, { status: approve ? 'approved' : 'rejected', decidedByName: req.user.name || '', decidedAt: new Date(), decisionNote });
  if (approve) { const item = doc.checklist.find((c) => /full and final/i.test(c.item)); if (item && !item.done) { item.done = true; item.at = new Date(); item.byName = req.user.name || ''; doc.markModified('checklist'); } }
  // The advance taken off in the settlement is recorded on the advance itself (Payroll > Advances).
  if (approve && Number(doc.fnf.advance) > 0) {
    try { doc.fnf.advanceSettled = await require('../../attendance/service').settleAdvances(doc.employee, doc.fnf.advance, doc.lastWorkingDay); } catch { doc.fnf.advanceSettled = []; }
  }
  doc.markModified('fnf');
  doc.timeline.push(note(req, approve ? `Full and final approved${doc.fnf.advanceSettled?.length ? ' (advance recovered and closed in Payroll)' : ''}` : `Full and final sent back: ${decisionNote}`));
  await doc.save();
  logActivity(req, { area: 'exits', action: approve ? 'Full and final approved' : 'Full and final sent back', text: `${approve ? 'Approved' : 'Sent back'} the full and final of ${doc.personName}`, refType: 'exit', refId: doc._id });
  await sendCase(res, doc);
});

// @route POST /api/hr/policy/exits/:id/fnf/reopen   (HR Admin / Super Admin) An approved settlement back to draft.
const reopenFnf = asyncHandler(async (req, res) => {
  const doc = await loadCase(req.params.id);
  if (!doc) return fail(res, 404, 'Exit case not found');
  if (doc.status === 'Closed') return fail(res, 400, 'This case is closed');
  if (doc.fnf?.status !== 'approved') return fail(res, 400, 'Only an approved full and final can be reopened');
  doc.fnf.status = 'draft';
  if (doc.fnf.advanceSettled?.length) { try { await require('../../attendance/service').unsettleAdvances(doc.fnf.advanceSettled); } catch { /* left as recorded */ } doc.fnf.advanceSettled = []; }
  doc.markModified('fnf');
  doc.timeline.push(note(req, 'Full and final reopened'));
  await doc.save();
  logActivity(req, { area: 'exits', action: 'Full and final reopened', text: `Reopened the full and final of ${doc.personName}`, refType: 'exit', refId: doc._id });
  await sendCase(res, doc);
});

// Switches a person's login off in their business system (never the Operation Admin's or the Super Admin's).
const switchLoginOff = async (person, req) => {
  if (!person?.userId) return { ok: false, message: 'This person has no login' };
  const user = await User.findById(person.userId);
  if (!user) return { ok: false, message: 'The login was not found' };
  if ([ROLES.ADMIN, SUPER_ADMIN].includes(user.role)) return { ok: false, message: 'The Admin\'s and the Super Admin\'s logins are changed only by the Super Admin, in Operation' };
  if (!user.isActive) return { ok: true, already: true };
  Object.assign(user, { isActive: false, deactivatedAt: new Date(), deactivatedByName: req.user.name || '' });
  await user.save();
  dropOtherSockets(req.app?.get?.('io'), user._id);
  return { ok: true };
};

// @route POST /api/hr/policy/exits/:id/close   { switchOffLogin }  Needs an approved full and final.
const closeExit = asyncHandler(async (req, res) => {
  const doc = await loadCase(req.params.id);
  if (!doc) return fail(res, 404, 'Exit case not found');
  if (doc.status === 'Closed') return fail(res, 400, 'This case is already closed');
  if (doc.fnf?.status !== 'approved') return fail(res, 400, 'The full and final must be approved before the case is closed');
  const wantsOff = req.body?.switchOffLogin === true || req.body?.switchOffLogin === 'true';
  if (wantsOff && !isAdmin(req)) return fail(res, 403, 'Only the HR Admin or the Super Admin can switch a login off');
  if (doc.lastWorkingDay && doc.lastWorkingDay > today()) return fail(res, 400, `The last working day (${doc.lastWorkingDay}) has not come yet`);
  const person = await personOfProfile(doc.employee);
  let loginNote = '';
  if (wantsOff) {
    const result = await switchLoginOff(person, req);
    if (!result.ok) return fail(res, 400, result.message);
    doc.loginSwitchedOff = true;
    loginNote = result.already ? ' The login was already off.' : ` ${person.systemName} login switched off.`;
  }
  const item = doc.checklist.find((c) => /status exited/i.test(c.item));
  if (item) { item.done = true; item.at = new Date(); item.byName = req.user.name || ''; doc.markModified('checklist'); }
  Object.assign(doc, { status: 'Closed', closedAt: new Date(), outcome: doc.outcome || 'left' });
  if (doc.daysServed === null || doc.daysServed === undefined) doc.daysServed = daysServedBy(doc.resignationDate, doc.lastWorkingDay, today());
  doc.timeline.push(note(req, `Case closed.${loginNote}`));
  await doc.save();
  // Why they left stays on the HR record (Employee 360°, rehire decisions).
  await setEmployeeStatus(doc.employee, { status: 'exited', exitDate: doc.lastWorkingDay || today(), exitReason: [doc.scenario, doc.reason].filter(Boolean).join(': ').slice(0, 200) }, req, 'exit case closed');
  logActivity(req, { area: 'exits', action: 'Exit case closed', text: `Closed the exit case of ${doc.personName}.${loginNote}`, refType: 'exit', refId: doc._id });
  await sendCase(res, doc);
});

// @route POST /api/hr/policy/exits/:id/withdraw   { note }  The resignation was taken back: the person keeps working.
const withdrawExit = asyncHandler(async (req, res) => {
  const doc = await loadCase(req.params.id);
  if (!doc) return fail(res, 404, 'Exit case not found');
  if (doc.status === 'Closed') return fail(res, 400, 'This case is already closed');
  const why = input.text(req.body?.note, 500);
  if (!why) return fail(res, 400, 'Write who approved the withdrawal and why');
  Object.assign(doc, { status: 'Closed', outcome: 'withdrawn', closedAt: new Date() });
  doc.timeline.push(note(req, `Resignation withdrawn: ${why}`));
  await doc.save();
  const back = ['active', 'probation', 'on_leave'].includes(doc.statusBefore) ? doc.statusBefore : 'active';
  await setEmployeeStatus(doc.employee, { status: back, exitDate: '' }, req, 'resignation withdrawn');
  logActivity(req, { area: 'exits', action: 'Resignation withdrawn', text: `${doc.personName}'s resignation was withdrawn`, refType: 'exit', refId: doc._id });
  await sendCase(res, doc);
});

// @route PUT /api/hr/policy/exits-library   (HR Admin / Super Admin) { scenarios?, checklist? }
const saveExitLibrary = asyncHandler(async (req, res) => {
  const library = await getLibrary();
  const body = req.body || {};
  if (body.checklist !== undefined) {
    if (!Array.isArray(body.checklist)) return fail(res, 400, 'Send the checklist items');
    const items = body.checklist.map((x) => input.text(x, 200)).filter(Boolean);
    if (!items.length) return fail(res, 400, 'Keep at least one checklist item');
    library.exitChecklist = items.slice(0, 40);
  }
  if (body.scenarios !== undefined) {
    if (!Array.isArray(body.scenarios)) return fail(res, 400, 'Send the scenarios');
    const scenarios = body.scenarios.slice(0, 40).map((s) => ({ key: input.text(s?.key, 60), title: input.text(s?.title, 100), when: input.text(s?.when, 300), steps: (Array.isArray(s?.steps) ? s.steps : String(s?.steps || '').split('\n')).map((x) => input.text(x, 300)).filter(Boolean), template: input.text(s?.template, 80) }));
    if (scenarios.some((s) => !s.title || !s.steps.length)) return fail(res, 400, 'Every scenario needs a title and at least one step');
    if (new Set(scenarios.map((s) => s.title.toLowerCase())).size !== scenarios.length) return fail(res, 400, 'Two scenarios have the same title');
    library.scenarios = scenarios;
  }
  library.updatedByName = req.user.name || '';
  await library.save();
  logActivity(req, { area: 'exits', action: 'Exit playbook edited', text: 'Edited the exit scenarios / checklist', refType: 'library' });
  res.json({ success: true, scenarios: library.scenarios, checklist: library.exitChecklist });
});

module.exports = { listExits, getExit, createExit, updateExit, tickChecklist, saveInterview, saveFnf, submitFnf, approveFnf: decideFnf(true), rejectFnf: decideFnf(false), reopenFnf, closeExit, withdrawExit, saveExitLibrary, fnfOf };
