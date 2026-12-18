const { asyncHandler } = require('../../../../middleware/errorHandler');
const input = require('../../../utils/input');
const { today, addDays } = require('../../../utils/dates');
const { logActivity } = require('../../../services/activity');
const { HrGrievance } = require('../models');
const { lists } = require('../utils/defaults');
const { resolveByFor } = require('../utils/rules');
const { fail, isId, isAdmin, personOfAnyId, ensureProfile, note } = require('./common');

// Grievances: confidential cases. The HR team sees every case except restricted ones (harassment, or marked
// restricted), which only the HR Admin and the Super Admin see. SLA: Low 7 days, Medium 3, High 1, Critical same day.
const CLOSED = ['Resolved', 'Closed'];
const visibleFilter = (req) => (isAdmin(req) ? {} : { restricted: { $ne: true } });

const view = (g, day) => ({
  id: String(g._id), date: g.date, type: g.type, severity: g.severity, department: g.department,
  raisedByName: g.anonymous ? 'Anonymous' : g.raisedByName, anonymous: Boolean(g.anonymous), againstName: g.againstName,
  what: g.what, assignedToName: g.assignedToName, resolveBy: g.resolveBy, status: g.status, resolution: g.resolution,
  restricted: Boolean(g.restricted), acknowledged: Boolean(g.acknowledgedAt), pastSla: !CLOSED.includes(g.status) && Boolean(g.resolveBy) && g.resolveBy < day,
  createdByName: g.createdByName, createdAt: g.createdAt, timeline: [...(g.timeline || [])].reverse(),
});

// @route GET /api/hr/policy/grievances
const listGrievances = asyncHandler(async (req, res) => {
  const day = today();
  const docs = await HrGrievance.find(visibleFilter(req)).sort({ date: -1, createdAt: -1 }).limit(1000).lean();
  const open = docs.filter((g) => !CLOSED.includes(g.status));
  const since = addDays(day, -90);
  res.json({
    success: true,
    cases: docs.map((g) => view(g, day)),
    kpis: {
      open: open.length,
      pastSla: open.filter((g) => g.resolveBy && g.resolveBy < day).length,
      resolved90: docs.filter((g) => CLOSED.includes(g.status) && g.closedAt && new Date(g.closedAt).toISOString().slice(0, 10) >= since).length,
      suggestions: docs.filter((g) => g.type === 'Suggestion').length,
    },
    lists: { types: lists.grievanceTypes, severities: lists.severities, statuses: lists.grievanceStatuses, slaDays: lists.slaDays },
    seesRestricted: isAdmin(req),
  });
});

const readCase = (body = {}) => {
  const value = {};
  if (body.date !== undefined) { const d = input.day(body.date); if (!d || d > today()) return { error: 'Enter the date of the case (today or earlier)' }; value.date = d; }
  if (body.type !== undefined) { if (!lists.grievanceTypes.includes(body.type)) return { error: 'Choose the type' }; value.type = body.type; }
  if (body.severity !== undefined) { if (!lists.severities.includes(body.severity)) return { error: 'Choose the severity' }; value.severity = body.severity; }
  if (body.department !== undefined) value.department = input.text(body.department, 60);
  if (body.what !== undefined) { value.what = input.longText(body.what, 4000); if (value.what.length < 5) return { error: 'Write what happened' }; }
  if (body.assignedToName !== undefined) value.assignedToName = input.text(body.assignedToName, 100);
  if (body.resolveBy !== undefined && body.resolveBy !== '') { const d = input.day(body.resolveBy); if (!d) return { error: 'Enter a valid "resolve by" date' }; value.resolveBy = d; }
  if (body.resolution !== undefined) value.resolution = input.longText(body.resolution, 4000);
  if (body.restricted !== undefined) value.restricted = body.restricted === true || body.restricted === 'true';
  return { value };
};

// @route POST /api/hr/policy/grievances   { date, type, severity, department, raisedById?, anonymous, againstId?, what, assignedToName, resolveBy?, restricted? }
const createGrievance = asyncHandler(async (req, res) => {
  const body = req.body || {};
  const { value, error } = readCase({ date: today(), type: 'Staff grievance', severity: 'Medium', ...body });
  if (error) return fail(res, 400, error);
  if (!value.what) return fail(res, 400, 'Write what happened');
  const anonymous = body.anonymous === true || body.anonymous === 'true' || !body.raisedById;
  let raisedBy = null; let raisedByName = '';
  if (!anonymous) {
    const person = await personOfAnyId(body.raisedById);
    if (!person) return fail(res, 400, 'Choose who raised it, or mark it anonymous');
    raisedBy = (await ensureProfile(body.raisedById, req))._id; raisedByName = person.name;
  }
  let against = null; let againstName = '';
  if (body.againstId) {
    const person = await personOfAnyId(body.againstId);
    if (!person) return fail(res, 400, 'The person the case is about was not found');
    against = (await ensureProfile(body.againstId, req))._id; againstName = person.name;
  }
  // Harassment always goes to the HR Admin and the Super Admin only (Internal Committee).
  const restricted = value.type === 'Harassment' || Boolean(value.restricted);
  if (restricted && !isAdmin(req) && value.type !== 'Harassment') return fail(res, 403, 'Only the HR Admin or the Super Admin can restrict a case');
  const doc = await HrGrievance.create({
    ...value, restricted, anonymous, raisedBy, raisedByName, against, againstName,
    resolveBy: value.resolveBy || resolveByFor(value.date, value.severity, lists.slaDays), status: 'Open',
    createdByName: req.user.name || '', timeline: [note(req, 'Case raised')],
  });
  logActivity(req, { area: 'grievances', action: 'Case raised', text: `Raised a ${value.severity.toLowerCase()} ${value.type.toLowerCase()} case${restricted ? ' (restricted)' : ''}`, refType: 'grievance', refId: doc._id });
  res.status(201).json({ success: true, case: view(doc.toObject(), today()) });
});

// @route PATCH /api/hr/policy/grievances/:id   { status?, resolution?, assignedToName?, resolveBy?, severity?, acknowledge?, note? }
const updateGrievance = asyncHandler(async (req, res) => {
  const doc = isId(req.params.id) ? await HrGrievance.findOne({ _id: req.params.id, ...visibleFilter(req) }) : null;
  if (!doc) return fail(res, 404, 'Case not found');
  const body = req.body || {};
  const { value, error } = readCase(body);
  if (error) return fail(res, 400, error);
  delete value.date;
  if (value.restricted !== undefined && !isAdmin(req)) return fail(res, 403, 'Only the HR Admin or the Super Admin can restrict a case');
  if (doc.type === 'Harassment') value.restricted = true;
  const lines = [];
  if (body.status !== undefined && body.status !== doc.status) {
    if (!lists.grievanceStatuses.includes(body.status)) return fail(res, 400, 'Choose the status');
    if (CLOSED.includes(body.status) && !(value.resolution ?? doc.resolution)) return fail(res, 400, 'Write the resolution before resolving or closing the case');
    lines.push(`Status: ${body.status}`);
    doc.status = body.status;
    doc.closedAt = CLOSED.includes(body.status) ? doc.closedAt || new Date() : null;
    if (!doc.acknowledgedAt) doc.acknowledgedAt = new Date();
  }
  if (body.acknowledge && !doc.acknowledgedAt) { doc.acknowledgedAt = new Date(); lines.push('Acknowledged'); }
  if (value.assignedToName !== undefined && value.assignedToName !== doc.assignedToName) lines.push(`Assigned to ${value.assignedToName || 'nobody'}`);
  if (value.resolution !== undefined && value.resolution !== doc.resolution) lines.push('Resolution written');
  doc.set(value);
  const extra = input.text(body.note, 500);
  if (extra) lines.push(extra);
  doc.timeline.push(note(req, lines.join('. ') || 'Details updated'));
  await doc.save();
  logActivity(req, { area: 'grievances', action: 'Case updated', text: `Grievance case: ${lines.join('. ') || 'details updated'}`, refType: 'grievance', refId: doc._id });
  res.json({ success: true, case: view(doc.toObject(), today()) });
});

module.exports = { listGrievances, createGrievance, updateGrievance, CLOSED };
