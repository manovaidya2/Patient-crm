const mongoose = require('mongoose');
const { asyncHandler } = require('../../middleware/errorHandler');
const HrEmployee = require('../models/HrEmployee');
const HrCandidate = require('../models/HrCandidate');
const HrRequest = require('../models/HrRequest');
const HrOffer = require('../models/HrOffer');
const { CANDIDATE_STAGES, DOCUMENTS } = require('../constants');
const { journeyCounts, collect } = require('../services/journey');
const { loadSettings, loadPeople, findPerson, ensureProfile } = require('../services/people');
const { isWorking, overviewOf, buildPerson } = require('../utils/person');
const { systemsList } = require('../connectors');
const { isHrAdminLevel } = require('../utils/access');
const { today, addDays, daysBetween } = require('../utils/dates');
const { hrUpload, storedPath, sendHrFile } = require('../utils/upload');
const { logActivity } = require('../services/activity');

const fail = (res, status, message) => res.status(status).json({ success: false, message });
const merge = (list) => Object.assign({}, ...list.filter((x) => x && typeof x === 'object' && !Array.isArray(x)));

// Exits in the last 90 days and the attrition rate (exits ÷ (working + exits)).
const attritionOf = (people, day) => {
  const from = addDays(day, -90);
  const exits = people.filter((p) => !p.excluded && p.status === 'exited' && p.exitDate && p.exitDate >= from && p.exitDate <= day).length;
  const working = people.filter(isWorking).length;
  return { exits90: exits, attrition: working + exits ? Math.round((exits / (working + exits)) * 100) : 0 };
};
const funnelOf = async () => {
  const rows = await HrCandidate.aggregate([{ $group: { _id: '$stage', n: { $sum: 1 } } }]);
  const counts = Object.fromEntries(rows.map((r) => [r._id, r.n]));
  return CANDIDATE_STAGES.map((stage) => ({ stage, count: counts[stage] || 0 }));
};
const baseData = async () => {
  const settings = await loadSettings();
  const day = today();
  const args = { today: day, settings };
  const [people, counts, todayExtras, inboxLists] = await Promise.all([loadPeople(settings), journeyCounts(args), collect('today', args, {}), collect('inbox', args, [])]);
  const order = { bad: 0, warn: 1, info: 2 };
  const inbox = inboxLists.flat().sort((a, b) => (order[a.tone] ?? 3) - (order[b.tone] ?? 3));
  return { settings, day, args, people, counts, extras: merge(todayExtras), inbox };
};

// @route GET /api/hr/dashboard   The HR Dashboard: today's tiles, the numbers, everything due, the hiring funnel.
const dashboard = asyncHandler(async (req, res) => {
  const { settings, day, people, counts, extras, inbox } = await baseData();
  const working = people.filter(isWorking);
  res.json({
    success: true,
    today: day,
    office: { shiftStart: settings.shiftStart, shiftEnd: settings.shiftEnd, graceMinutes: settings.graceMinutes, weeklyOff: settings.weeklyOff },
    counts: { ...counts, ...extras, ...attritionOf(people, day), active: working.length, probation: working.filter((p) => p.status === 'probation').length, notice: working.filter((p) => p.status === 'notice').length },
    inbox,
    funnel: await funnelOf(),
    overview: overviewOf(people, { settings, today: day, systems: systemsList() }),
  });
});

// @route GET /api/hr/control-room   (HR Admin / Super Admin) decisions waiting, HR discipline today, red flags.
const controlRoom = asyncHandler(async (req, res) => {
  if (!isHrAdminLevel(req.hr.level)) return fail(res, 403, 'Only the HR Admin or the Super Admin can open the Owner Control Room');
  const { day, args, people, counts, extras, inbox } = await baseData();
  const [approvals, discipline] = await Promise.all([collect('approvals', args, []), collect('discipline', args, {})]);
  const working = people.filter(isWorking);
  res.json({
    success: true,
    today: day,
    approvals: approvals.flat(),
    counts: { ...counts, ...extras, ...attritionOf(people, day), active: working.length, probation: working.filter((p) => p.status === 'probation').length, notice: working.filter((p) => p.status === 'notice').length },
    discipline: merge(discipline),
    redFlags: inbox.filter((item) => item.tone === 'bad'),
  });
});

// @route GET /api/hr/reports   (HR Admin / Super Admin) HR analytics and the weekly / monthly report.
const reports = asyncHandler(async (req, res) => {
  if (!isHrAdminLevel(req.hr.level)) return fail(res, 403, 'Only the HR Admin or the Super Admin can open HR reports');
  const { day, args, people, counts, extras, inbox } = await baseData();
  const working = people.filter(isWorking);
  // Hiring speed and offer results, straight from the shared hiring records.
  const [joinedCands, offers, moduleAnalytics] = await Promise.all([
    HrCandidate.find({ stage: 'Joined (TRP)', employee: { $ne: null } }).select('createdAt employee').lean(),
    HrOffer.find({ status: { $in: ['Accepted', 'Declined'] } }).select('status').lean(),
    collect('analytics', args, {}),
  ]);
  const hires = await HrEmployee.find({ _id: { $in: joinedCands.map((c) => c.employee) } }).select('joiningDate').lean();
  const joinOf = new Map(hires.map((e) => [String(e._id), e.joiningDate]));
  const spans = joinedCands.map((c) => { const joined = joinOf.get(String(c.employee)); return joined ? daysBetween(new Date(c.createdAt).toISOString().slice(0, 10), joined) : null; }).filter((n) => n !== null && n >= 0);
  const departments = new Map();
  working.forEach((p) => departments.set(p.department || 'Not set', (departments.get(p.department || 'Not set') || 0) + 1));
  res.json({
    success: true,
    today: day,
    analytics: {
      headcount: working.length,
      departments: [...departments.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
      timeToHireDays: spans.length ? Math.round(spans.reduce((a, b) => a + b, 0) / spans.length) : null,
      hires: spans.length,
      offerAcceptance: offers.length ? Math.round((offers.filter((o) => o.status === 'Accepted').length / offers.length) * 100) : null,
      offersDecided: offers.length,
      ...attritionOf(people, day),
      ...merge(moduleAnalytics),
    },
    counts: { ...counts, ...extras, probation: working.filter((p) => p.status === 'probation').length, notice: working.filter((p) => p.status === 'notice').length },
    funnel: await funnelOf(),
    openRequests: await HrRequest.countDocuments({ status: { $in: ['Approved', 'Open'] } }),
    inbox: inbox.slice(0, 12),
  });
});

// @route GET /api/hr/employees/:id/360   Every module's records of one person, for Employee 360°.
const employee360 = asyncHandler(async (req, res) => {
  const found = await findPerson(req.params.id);
  if (!found) return fail(res, 404, 'This person was not found');
  if (!found.profile) return res.json({ success: true, sections: [] });
  const lists = await collect('forEmployee', String(found.profile._id), {});
  const sections = lists.flatMap((item) => (Array.isArray(item?.sections) ? item.sections : []));
  res.json({ success: true, sections });
});

// --- Joining documents ---
const findDoc = (profile, name) => (profile.documents || []).find((d) => d.name === name);
const docName = (value) => String(value || '').trim().slice(0, 80);

// @route PATCH /api/hr/employees/:id/documents   { name, status: pending | received | not_needed }
const setDocument = asyncHandler(async (req, res) => {
  const name = docName(req.body?.name);
  const status = req.body?.status;
  if (!name) return fail(res, 400, 'Choose the document');
  if (!['pending', 'received', 'not_needed'].includes(status)) return fail(res, 400, 'Choose received, pending or not needed');
  const profile = await ensureProfile(req.params.id, req);
  if (!profile) return fail(res, 404, 'This person was not found');
  const doc = findDoc(profile, name);
  if (doc) Object.assign(doc, { status, at: new Date(), byName: req.user.name || '' });
  else profile.documents.push({ name, status, at: new Date(), byName: req.user.name || '' });
  profile.history.push({ at: new Date(), by: req.user._id, byName: req.user.name || '', changes: [`Document: ${name} ${status.replace('_', ' ')}`] });
  profile.updatedByName = req.user.name || '';
  await profile.save();
  logActivity(req, { area: 'employees', action: 'Document', text: `${profile.name}: ${name} marked ${status.replace('_', ' ')}`, refType: 'employee', refId: profile._id });
  const settings = await loadSettings();
  res.json({ success: true, person: buildPerson({ user: (await findPerson(String(profile._id)))?.user || null, profile: profile.toObject(), settings }) });
});

const documentUpload = hrUpload('documents').single('file');
// @route POST /api/hr/employees/:id/documents/file   multipart { name, file }  (marks it received)
const uploadDocument = [documentUpload, asyncHandler(async (req, res) => {
  const name = docName(req.body?.name);
  if (!name) return fail(res, 400, 'Choose the document');
  if (!req.file) return fail(res, 400, 'Choose the file to upload');
  const profile = await ensureProfile(req.params.id, req);
  if (!profile) return fail(res, 404, 'This person was not found');
  const entry = { file: storedPath('documents', req.file), fileName: String(req.file.originalname || '').slice(0, 120), status: 'received', at: new Date(), byName: req.user.name || '' };
  const doc = findDoc(profile, name);
  if (doc) Object.assign(doc, entry); else profile.documents.push({ name, ...entry });
  profile.history.push({ at: new Date(), by: req.user._id, byName: req.user.name || '', changes: [`Document uploaded: ${name}`] });
  profile.updatedByName = req.user.name || '';
  await profile.save();
  logActivity(req, { area: 'employees', action: 'Document uploaded', text: `${profile.name}: ${name} uploaded`, refType: 'employee', refId: profile._id });
  const settings = await loadSettings();
  res.json({ success: true, person: buildPerson({ user: (await findPerson(String(profile._id)))?.user || null, profile: profile.toObject(), settings }) });
})];

// @route GET /api/hr/employees/:id/documents/file?name=...
const downloadDocument = asyncHandler(async (req, res) => {
  const found = await findPerson(req.params.id);
  const doc = found?.profile ? findDoc(found.profile, docName(req.query.name)) : null;
  if (!doc?.file) return fail(res, 404, 'No file uploaded for this document');
  return sendHrFile(res, doc.file, doc.fileName || undefined);
});

// @route GET /api/hr/documents   Every working person's documents (the Documents tab).
const documentsMatrix = asyncHandler(async (req, res) => {
  const settings = await loadSettings();
  const people = (await loadPeople(settings)).filter(isWorking);
  res.json({ success: true, documents: DOCUMENTS, people: people.map((p) => ({ id: p.id, name: p.name, code: p.code, department: p.department, designation: p.designation, documents: p.documents, pending: p.documentsPending })) });
});

module.exports = { dashboard, controlRoom, reports, employee360, setDocument, uploadDocument, downloadDocument, documentsMatrix, _test: { attritionOf } };
