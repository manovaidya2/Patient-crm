const { asyncHandler } = require('../../../../middleware/errorHandler');
const HrCandidate = require('../../../models/HrCandidate');
const HrOffer = require('../../../models/HrOffer');
const input = require('../../../utils/input');
const { today } = require('../../../utils/dates');
const { logActivity } = require('../../../services/activity');
const { hrUpload, storedPath, sendHrFile } = require('../../../utils/upload');
const { HrLetterTemplate, HrLetter, HrExit } = require('../models');
const { ensureTemplates } = require('../utils/library');
const { lists } = require('../utils/defaults');
const { mergeFields, fillTemplate, autoValues, letterDate } = require('../utils/rules');
const { fail, isId, isAdmin, personOfAnyId, managerNameOf, ensureProfile, loadSettings } = require('./common');

// Letters & Templates: confidential (HR team and Super Admin only, as every HR route). Generating and issuing letters
// is HR's work; the template library is changed by the HR Admin and the Super Admin.
const viewTemplate = (t) => ({ id: String(t._id), key: t.key, category: t.category, name: t.name, subject: t.subject, body: t.body, isActive: t.isActive !== false, fields: mergeFields(t.subject, t.body), updatedByName: t.updatedByName || t.createdByName || '', updatedAt: t.updatedAt });
const viewLetter = (l) => ({ id: String(l._id), templateId: l.template ? String(l.template) : '', templateName: l.templateName, category: l.category, employeeId: l.employee ? String(l.employee) : '', candidateId: l.candidate ? String(l.candidate) : '', personName: l.personName, subject: l.subject, body: l.body, issuedOn: l.issuedOn, sentBy: l.sentBy, hasSigned: Boolean(l.signedFile), signedFileName: l.signedFileName, byName: l.byName, createdAt: l.createdAt });

// @route GET /api/hr/policy/templates
const listTemplates = asyncHandler(async (req, res) => {
  await ensureTemplates();
  const templates = await HrLetterTemplate.find({}).sort({ category: 1, name: 1 }).lean();
  const order = lists.templateCategories;
  templates.sort((a, b) => (order.indexOf(a.category) - order.indexOf(b.category)) || 0);
  res.json({ success: true, templates: templates.map(viewTemplate), categories: lists.templateCategories, canEdit: isAdmin(req) });
});

const readTemplate = (body = {}) => {
  const value = {};
  if (body.name !== undefined) { value.name = input.text(body.name, 100); if (value.name.length < 2) return { error: 'Name the template' }; }
  if (body.category !== undefined) { if (!lists.templateCategories.includes(body.category)) return { error: 'Choose the group' }; value.category = body.category; }
  if (body.subject !== undefined) value.subject = input.text(body.subject, 200);
  if (body.body !== undefined) { value.body = input.longText(body.body, 8000); if (!value.body) return { error: 'Write the letter text' }; }
  if (body.isActive !== undefined) value.isActive = body.isActive === true || body.isActive === 'true';
  if (/\{\{[^}]*$/.test(value.body || '') || /\{\{\s*\}\}/.test(value.body || '')) return { error: 'A merge field is not closed. Write fields like {{name}}.' };
  return { value };
};

// @route POST /api/hr/policy/templates   (HR Admin / Super Admin)
const createTemplate = asyncHandler(async (req, res) => {
  const { value, error } = readTemplate({ category: 'Other', ...req.body });
  if (error) return fail(res, 400, error);
  if (!value.name || !value.body) return fail(res, 400, 'Name the template and write its text');
  const doc = await HrLetterTemplate.create({ ...value, createdByName: req.user.name || '', updatedByName: req.user.name || '' });
  logActivity(req, { area: 'letters', action: 'Template added', text: `Added the letter template "${doc.name}"`, refType: 'template', refId: doc._id });
  res.status(201).json({ success: true, template: viewTemplate(doc) });
});

// @route PATCH /api/hr/policy/templates/:id   (HR Admin / Super Admin) Archive with { isActive: false }.
const updateTemplate = asyncHandler(async (req, res) => {
  const doc = isId(req.params.id) ? await HrLetterTemplate.findById(req.params.id) : null;
  if (!doc) return fail(res, 404, 'Template not found');
  const { value, error } = readTemplate(req.body);
  if (error) return fail(res, 400, error);
  doc.set({ ...value, updatedByName: req.user.name || '' });
  await doc.save();
  logActivity(req, { area: 'letters', action: value.isActive === false ? 'Template archived' : 'Template edited', text: `${value.isActive === false ? 'Archived' : 'Edited'} the letter template "${doc.name}"`, refType: 'template', refId: doc._id });
  res.json({ success: true, template: viewTemplate(doc) });
});

// Who a letter is for, and the fields it fills by itself.
// `offerId`: a letter for an offer is for its candidate, with the offer's role, salary and joining date.
const contextOf = async ({ personId, candidateId, offerId }) => {
  const settings = await loadSettings();
  let person = null; let candidate = null; let offer = null; let exitCase = null; let managerName = '';
  let forCandidate = candidateId;
  if (personId) {
    person = await personOfAnyId(personId, settings);
    if (!person) return { error: 'This person was not found' };
    managerName = await managerNameOf(person);
    if (person.profileId) exitCase = await HrExit.findOne({ employee: person.profileId }).sort({ createdAt: -1 }).lean();
    if (person.candidateId) candidate = await HrCandidate.findById(person.candidateId).lean();
  } else if (candidateId || offerId) {
    if (offerId) {
      offer = isId(offerId) ? await HrOffer.findById(offerId).lean() : null;
      if (!offer) return { error: 'This offer was not found' };
      forCandidate = String(offer.candidate);
    }
    if (!isId(forCandidate)) return { error: 'This candidate was not found' };
    candidate = await HrCandidate.findById(forCandidate).lean();
    if (!candidate) return { error: 'This candidate was not found' };
  } else return { error: 'Choose who the letter is for' };
  if (candidate && !offer) offer = await HrOffer.findOne({ candidate: candidate._id }).sort({ createdAt: -1 }).lean();
  const auto = autoValues({ person, candidate, offer, exitCase, managerName, settings, today: today() });
  // The candidate's next interview (Interviews page) fills the invitation: round, date, time, mode.
  if (candidate) {
    const HrInterview = require('../../interviews/models/HrInterview');
    const next = await HrInterview.findOne({ candidate: candidate._id, status: { $in: ['Scheduled', 'Rescheduled'] }, date: { $gte: today() } }).sort({ date: 1, time: 1 }).lean();
    if (next) {
      const [h, m] = String(next.time || '').split(':').map(Number);
      Object.assign(auto, {
        round: next.round || '',
        interviewDate: letterDate(next.date),
        time: Number.isFinite(h) ? `${h % 12 || 12}:${String(m || 0).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}` : '',
        mode: next.mode || '',
      });
    }
  }
  return { person, candidate, offer, auto, name: person?.name || candidate?.name || '' };
};

// @route GET /api/hr/policy/letters/context?personId=|candidateId=   The fields a letter fills by itself.
const letterContext = asyncHandler(async (req, res) => {
  const ctx = await contextOf(req.query);
  if (ctx.error) return fail(res, 404, ctx.error);
  res.json({ success: true, auto: ctx.auto, name: ctx.name, candidateId: ctx.candidate ? String(ctx.candidate._id) : '' });
});

// @route GET /api/hr/policy/letters/candidates   Candidates a letter can be for (not dropped or rejected).
const letterCandidates = asyncHandler(async (req, res) => {
  const list = await HrCandidate.find({ stage: { $nin: ['Rejected', 'Dropped'] } }).select('name role stage').sort({ updatedAt: -1 }).limit(300).lean();
  res.json({ success: true, candidates: list.map((c) => ({ id: String(c._id), name: c.name, role: c.role, stage: c.stage })) });
});

// @route POST /api/hr/policy/letters   { templateId, personId | candidateId | offerId, values, sentBy }  Issues a letter.
const issueLetter = asyncHandler(async (req, res) => {
  const body = req.body || {};
  const template = isId(body.templateId) ? await HrLetterTemplate.findById(body.templateId).lean() : null;
  if (!template || template.isActive === false) return fail(res, 400, 'Choose a template');
  const ctx = await contextOf(body);
  if (ctx.error) return fail(res, 400, ctx.error);
  // Typed values fill what the records cannot; the records win for name and designation (no typing over them).
  const typed = Object.fromEntries(Object.entries(body.values || {}).filter(([key]) => /^[a-zA-Z][a-zA-Z0-9_]*$/.test(key)).map(([key, value]) => [key, input.text(value, 300)]));
  const values = { ...ctx.auto, ...typed, ...(ctx.auto.name ? { name: ctx.auto.name } : {}) };
  const out = fillTemplate(template, values);
  if (out.missing.length) return fail(res, 400, `Fill these before issuing: ${out.missing.join(', ')}`);
  const sentBy = ['Email', 'WhatsApp', 'Printed', 'By hand'].includes(body.sentBy) ? body.sentBy : 'Email';
  let employee = null;
  if (body.personId) employee = await ensureProfile(body.personId, req);
  const letter = await HrLetter.create({
    template: template._id, templateName: template.name, category: template.category,
    employee: employee?._id || null, candidate: ctx.candidate?._id || null, personName: ctx.name,
    subject: out.subject, body: out.body, issuedOn: today(), sentBy, byName: req.user.name || '', by: req.user._id,
  });
  logActivity(req, { area: 'letters', action: 'Letter issued', text: `Issued "${template.name}" to ${ctx.name}`, refType: employee ? 'employee' : 'candidate', refId: employee?._id || ctx.candidate?._id });
  res.status(201).json({ success: true, letter: viewLetter(letter) });
});

// @route GET /api/hr/policy/letters?personId=|candidateId=   The register of issued letters (newest first).
const listLetters = asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.personId) {
    const person = await personOfAnyId(req.query.personId);
    if (!person) return fail(res, 404, 'This person was not found');
    if (!person.profileId) return res.json({ success: true, letters: [] });
    filter.employee = person.profileId;
  } else if (req.query.candidateId && isId(req.query.candidateId)) filter.candidate = req.query.candidateId;
  const letters = await HrLetter.find(filter).sort({ createdAt: -1 }).limit(500).lean();
  res.json({ success: true, letters: letters.map(viewLetter) });
});

// @route GET /api/hr/policy/letters/:id
const getLetter = asyncHandler(async (req, res) => {
  const letter = isId(req.params.id) ? await HrLetter.findById(req.params.id).lean() : null;
  if (!letter) return fail(res, 404, 'Letter not found');
  res.json({ success: true, letter: viewLetter(letter) });
});

// @route POST /api/hr/policy/letters/:id/signed   (file) The signed copy, kept with the letter.
const uploadSigned = [hrUpload('letters').single('file'), asyncHandler(async (req, res) => {
  const letter = isId(req.params.id) ? await HrLetter.findById(req.params.id) : null;
  if (!letter) return fail(res, 404, 'Letter not found');
  if (!req.file) return fail(res, 400, 'Choose the signed copy (image, PDF or Word)');
  letter.signedFile = storedPath('letters', req.file);
  letter.signedFileName = String(req.file.originalname || '').slice(0, 120);
  await letter.save();
  logActivity(req, { area: 'letters', action: 'Signed copy added', text: `Added the signed copy of "${letter.templateName}" for ${letter.personName}`, refType: 'letter', refId: letter._id });
  res.json({ success: true, letter: viewLetter(letter) });
})];

// @route GET /api/hr/policy/letters/:id/signed
const downloadSigned = asyncHandler(async (req, res) => {
  const letter = isId(req.params.id) ? await HrLetter.findById(req.params.id).lean() : null;
  if (!letter?.signedFile) return fail(res, 404, 'No signed copy for this letter');
  return sendHrFile(res, letter.signedFile, letter.signedFileName || 'signed-letter');
});

module.exports = { listTemplates, createTemplate, updateTemplate, letterContext, letterCandidates, issueLetter, listLetters, getLetter, uploadSigned, downloadSigned };
