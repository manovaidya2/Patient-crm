const mongoose = require('mongoose');
const HrRequest = require('../../models/HrRequest');
const HrCandidate = require('../../models/HrCandidate');
const HrEmployee = require('../../models/HrEmployee');
const HrJd = require('./models/HrJd');
const HrJobPost = require('./models/HrJobPost');
const HrHiringAd = require('./models/HrHiringAd');
const { asyncHandler } = require('../../../middleware/errorHandler');
const { logActivity } = require('../../services/activity');
const { loadSettings, loadPeople } = require('../../services/people');
const { isHrAdminLevel } = require('../../utils/access');
const { storedPath, sendHrFile, removeUpload } = require('../../utils/upload');
const { today } = require('../../utils/dates');
const { CHANNELS, CANDIDATE_STAGES, REQUEST_STATUSES, roleFamilyOf } = require('../../constants');
const R = require('./rules');
const input = require('../../utils/input');
const { loadAll, ensureJds, openExits } = require('./data');
const { applyStage, REJECT_REASONS, DROP_REASONS, HOLD_REASONS } = require('../../services/candidateStage');

const fail = (res, status, message, extra = {}) => res.status(status).json({ success: false, message, ...extra });
const valid = (id) => mongoose.isValidObjectId(id);
const by = (req) => req.user?.name || '';
const digits = (phone) => String(phone || '').replace(/\D/g, '').slice(-10);
const can = (req) => ({ approve: isHrAdminLevel(req.hr?.level), cancel: isHrAdminLevel(req.hr?.level) });

// ---------- meta (options for the forms) ----------
// @route GET /api/hr/intake/meta
const meta = asyncHandler(async (req, res) => {
  await ensureJds();
  const [settings, requests, posts, jds] = await Promise.all([
    loadSettings(),
    HrRequest.find({ status: { $ne: 'Cancelled' } }).select('role roleFamily department status positions filled').sort({ createdAt: -1 }).lean(),
    HrJobPost.find({ status: { $ne: 'Closed' } }).select('role channel request status postedOn').sort({ createdAt: -1 }).lean(),
    HrJd.find({ archived: { $ne: true } }).select('title roleFamily pdf pdfName').sort({ title: 1 }).lean(),
  ]);
  const roles = [...new Set([...requests.map((r) => r.role), ...jds.map((j) => j.title)].filter(Boolean))].sort();
  res.json({
    success: true, channels: CHANNELS, stages: CANDIDATE_STAGES, rejectReasons: REJECT_REASONS, dropReasons: DROP_REASONS, holdReasons: HOLD_REASONS, requestStatuses: REQUEST_STATUSES, postStatuses: R.POST_STATUSES, adStatuses: R.AD_STATUSES,
    priorities: R.PRIORITIES, callOutcomes: R.CALL_OUTCOMES, preFields: R.PRE_FIELDS, roles, departments: settings.departments,
    requests: requests.map((r) => ({ id: String(r._id), role: r.role, roleFamily: r.roleFamily, department: r.department, status: r.status, positions: r.positions })),
    posts: posts.map((p) => ({ id: String(p._id), role: p.role, channel: p.channel, request: p.request ? String(p.request) : '', status: p.status, postedOn: p.postedOn })),
    jds: jds.map((j) => ({ id: String(j._id), title: j.title, roleFamily: j.roleFamily, hasPdf: Boolean(j.pdf), pdfName: j.pdfName || '' })),
    hours: R.hoursText(settings), adCopy: R.adCopyText(settings), today: today(), can: can(req),
  });
});

// ---------- manpower requests ----------
const formatRequest = (r, pipeline, jdTitle = '') => ({
  id: String(r._id), role: r.role, roleFamily: r.roleFamily, roleFamilyName: roleFamilyOf(r.roleFamily).name, department: r.department, system: r.system,
  positions: r.positions, filled: r.filled || 0, reason: r.reason, priority: r.priority, status: r.status, jd: r.jd ? String(r.jd) : '', jdTitle,
  salaryMin: r.salaryMin || 0, salaryMax: r.salaryMax || 0, raisedOn: r.raisedOn, neededBy: r.neededBy, raisedByName: r.raisedByName,
  approvedByName: r.approvedByName, approvedAt: r.approvedAt, notes: r.notes,
  review: r.review?.state ? { state: r.review.state, note: r.review.note || '', byName: r.review.byName || '', at: r.review.at || null, seen: Boolean(r.review.seenAt) } : null, updatedByName: r.updatedByName, createdAt: r.createdAt, pipeline,
});

// @route GET /api/hr/intake/requests
const listRequests = asyncHandler(async (req, res) => {
  const [{ requests, posts, candidates }, jds, settings] = await Promise.all([loadAll(), HrJd.find({}).select('title').lean(), loadSettings()]);
  const jdTitle = (id) => jds.find((j) => String(j._id) === String(id || ''))?.title || '';
  const year = today().slice(0, 4);
  const people = await loadPeople(settings);
  const exits = await openExits(people).catch(() => []);
  res.json({
    success: true,
    requests: requests.map((r) => formatRequest(r, R.requestPipeline(r, posts, candidates), jdTitle(r.jd))),
    stats: {
      positionsOpen: R.openPositionsOf(requests),
      waitingApproval: requests.filter((r) => r.status === 'Planned' && r.review?.state !== 'changes').length,
      filledThisYear: requests.filter((r) => r.status === 'Filled' && String(new Date(r.updatedAt || r.createdAt).getFullYear()) === year).length,
      applicantsInProcess: candidates.filter((c) => R.ACTIVE_STAGES.includes(c.stage)).length,
    },
    suggestions: R.replacementSuggestions(exits, requests),
    can: can(req),
  });
});

// @route POST /api/hr/intake/requests
const createRequest = asyncHandler(async (req, res) => {
  const { value, error } = R.readRequest(req.body, { creating: true });
  if (error) return fail(res, 400, error);
  if (!value.department) value.department = roleFamilyOf(value.roleFamily).department || '';
  const doc = await HrRequest.create({ ...value, raisedOn: value.raisedOn || today(), raisedByName: by(req), createdBy: req.user._id, updatedByName: by(req) });
  logActivity(req, { area: 'manpower', action: 'Request raised', text: `Manpower request: ${doc.role} × ${doc.positions} (waiting for approval)`, refType: 'request', refId: doc._id });
  res.status(201).json({ success: true, request: formatRequest(doc.toObject(), null) });
});

// @route PATCH /api/hr/intake/requests/:id
const updateRequest = asyncHandler(async (req, res) => {
  const doc = valid(req.params.id) ? await HrRequest.findById(req.params.id) : null;
  if (!doc) return fail(res, 404, 'This request was not found');
  const { value, error } = R.readRequest(req.body, { current: doc.toObject() });
  if (error) return fail(res, 400, error);
  if (!Object.keys(value).length) return fail(res, 400, 'Nothing to save');
  if (value.positions !== undefined && value.positions < (doc.filled || 0)) return fail(res, 400, `${doc.filled} position(s) are already filled`);
  const before = doc.status;
  doc.set({ ...value, updatedByName: by(req) });
  await doc.save();
  logActivity(req, { area: 'manpower', action: before !== doc.status ? 'Request status' : 'Request edited', text: before !== doc.status ? `${doc.role}: ${before} → ${doc.status}` : `Edited the request for ${doc.role}`, refType: 'request', refId: doc._id });
  res.json({ success: true, request: formatRequest(doc.toObject(), null) });
});

// ---- sent back for changes / rejected (requests and paid ads) ----
// The HR Admin does not approve it as it is: either sends it back to HR with what to change (it waits for HR, who
// edits it and sends it again), or rejects it with the reason. HR sees both on "My Requests".
const NO_REVIEW = { state: '', note: '', byName: '', at: null, seenAt: null };
const reviewOf = (req, state, note) => ({ state, note, byName: by(req), at: new Date(), seenAt: null });
const REVIEWED = {
  request: { Model: HrRequest, area: 'manpower', name: 'request', label: (d) => `${d.role} × ${d.positions}`, missing: 'This request was not found' },
  ad: { Model: null, area: 'posts', name: 'ad', label: (d) => `Hiring ad ${d.role}`, missing: 'This hiring ad was not found' },
};
const reviewed = async (kind, id) => { const k = REVIEWED[kind]; const Model = k.Model || HrHiringAd; return { k, doc: valid(id) ? await Model.findById(id) : null }; };
// @route POST /api/hr/intake/requests/:id/send-back | /ads/:id/send-back   { note }   (HR Admin / Super Admin)
const sendBack = (kind) => asyncHandler(async (req, res) => {
  const { k, doc } = await reviewed(kind, req.params.id);
  if (!doc) return fail(res, 404, k.missing);
  if (doc.status !== 'Planned') return fail(res, 400, `This ${k.name} is already ${doc.status}`);
  const note = input.text(req.body?.note, 500);
  if (note.length < 3) return fail(res, 400, 'Write what HR should change');
  doc.set({ review: reviewOf(req, 'changes', note), updatedByName: by(req) });
  await doc.save();
  logActivity(req, { area: k.area, action: kind === 'ad' ? 'Ad sent back' : 'Request sent back', text: `Sent back for changes: ${k.label(doc)} - ${note}`, refType: kind, refId: doc._id });
  res.json({ success: true });
});
// @route POST /api/hr/intake/requests/:id/resubmit | /ads/:id/resubmit   HR has made the changes: it waits for approval again.
const resubmit = (kind) => asyncHandler(async (req, res) => {
  const { k, doc } = await reviewed(kind, req.params.id);
  if (!doc) return fail(res, 404, k.missing);
  if (doc.status !== 'Planned' || doc.review?.state !== 'changes') return fail(res, 400, `This ${k.name} was not sent back for changes`);
  doc.set({ review: NO_REVIEW, updatedByName: by(req) });
  await doc.save();
  logActivity(req, { area: k.area, action: kind === 'ad' ? 'Ad sent again' : 'Request sent again', text: `Sent again for approval after changes: ${k.label(doc)}`, refType: kind, refId: doc._id });
  res.json({ success: true });
});
// @route POST /api/hr/intake/requests/:id/seen | /ads/:id/seen   HR has read a rejection: it leaves "My Requests".
const markSeen = (kind) => asyncHandler(async (req, res) => {
  const { k, doc } = await reviewed(kind, req.params.id);
  if (!doc) return fail(res, 404, k.missing);
  if (doc.review?.state !== 'rejected') return fail(res, 400, `This ${k.name} was not rejected`);
  doc.review.seenAt = new Date();
  await doc.save();
  logActivity(req, { area: k.area, action: 'Rejection read', text: `Read the rejection of ${k.label(doc)}`, refType: kind, refId: doc._id });
  res.json({ success: true });
});

// @route POST /api/hr/intake/requests/:id/approve   (HR Admin / Super Admin)
const approveRequest = asyncHandler(async (req, res) => {
  const doc = valid(req.params.id) ? await HrRequest.findById(req.params.id) : null;
  if (!doc) return fail(res, 404, 'This request was not found');
  if (doc.status !== 'Planned') return fail(res, 400, `This request is already ${doc.status}`);
  doc.set({ status: 'Approved', approvedByName: by(req), approvedAt: new Date(), updatedByName: by(req), review: NO_REVIEW });
  await doc.save();
  logActivity(req, { area: 'manpower', action: 'Request approved', text: `Approved: ${doc.role} × ${doc.positions}`, refType: 'request', refId: doc._id });
  res.json({ success: true, request: formatRequest(doc.toObject(), null) });
});

// @route POST /api/hr/intake/requests/:id/cancel   (HR Admin / Super Admin) reject a planned request or cancel an open one.
const cancelRequest = asyncHandler(async (req, res) => {
  const doc = valid(req.params.id) ? await HrRequest.findById(req.params.id) : null;
  if (!doc) return fail(res, 404, 'This request was not found');
  if (['Filled', 'Cancelled'].includes(doc.status)) return fail(res, 400, `This request is already ${doc.status}`);
  const was = doc.status;
  const why = input.text(req.body?.note || req.body?.reason, 500);
  doc.set({ status: 'Cancelled', updatedByName: by(req), ...(was === 'Planned' ? { review: reviewOf(req, 'rejected', why) } : {}) });
  await doc.save();
  logActivity(req, { area: 'manpower', action: was === 'Planned' ? 'Request rejected' : 'Request cancelled', text: `${was === 'Planned' ? 'Rejected' : 'Cancelled'}: ${doc.role}${why ? ` - ${why}` : ''}`, refType: 'request', refId: doc._id });
  res.json({ success: true, request: formatRequest(doc.toObject(), null) });
});

// ---------- job descriptions ----------
const formatJd = (j, settings) => ({
  id: String(j._id), title: j.title, roleFamily: j.roleFamily, roleFamilyName: roleFamilyOf(j.roleFamily).name, purpose: j.purpose,
  responsibilities: j.responsibilities, skills: j.skills, kras: j.kras, notes: j.notes, archived: Boolean(j.archived), updatedByName: j.updatedByName,
  postText: R.jobPostText(j, settings),
  hasPdf: Boolean(j.pdf), pdfName: j.pdfName || '', pdfSize: j.pdfSize || 0, pdfByName: j.pdfUploadedByName || '', pdfAt: j.pdfUploadedAt || null,
});
// The PDF sent with the form (routes: hrPdfUpload), as the JD keeps it. Nothing when no file came.
const jdPdf = (req, title = '') => (req.file ? { pdf: storedPath('jds', req.file), pdfName: R.pdfFileName(req.file.originalname, title), pdfSize: req.file.size, pdfUploadedByName: by(req), pdfUploadedAt: new Date() } : {});
// Told to the page after an upload: the size it is stored at, and the size it came with.
const uploadNote = (req) => (req.file ? { upload: { size: req.file.size, was: req.file.originalSize || req.file.size } } : {});
// @route GET /api/hr/intake/jds
const listJds = asyncHandler(async (req, res) => {
  await ensureJds();
  const [jds, settings] = await Promise.all([HrJd.find({}).sort({ archived: 1, title: 1 }).lean(), loadSettings()]);
  res.json({ success: true, jds: jds.map((j) => formatJd(j, settings)) });
});
// @route POST /api/hr/intake/jds
const createJd = asyncHandler(async (req, res) => {
  const { value, error } = R.readJd(req.body, { creating: true });
  if (error) { await removeUpload(req.file); return fail(res, 400, error); }
  let doc;
  try {
    doc = await HrJd.create({ ...value, ...jdPdf(req, value.title), archived: false, createdByName: by(req), updatedByName: by(req) });
  } catch (err) { await removeUpload(req.file); throw err; }
  logActivity(req, { area: 'manpower', action: 'JD added', text: `Job description added: ${doc.title}${req.file ? ' (with its PDF)' : ''}`, refType: 'jd', refId: doc._id });
  res.status(201).json({ success: true, jd: formatJd(doc.toObject(), await loadSettings()), ...uploadNote(req) });
});
// @route PATCH /api/hr/intake/jds/:id   (archived: true hides it; nothing is deleted)
// A PDF sent with it becomes the JD's PDF (it takes the place of the one before).
const updateJd = asyncHandler(async (req, res) => {
  const doc = valid(req.params.id) ? await HrJd.findById(req.params.id) : null;
  const { value = {}, error } = doc ? R.readJd(req.body) : {};
  const fields = Object.keys(value);
  const problem = !doc ? [404, 'This job description was not found'] : error ? [400, error] : !fields.length && !req.file ? [400, 'Nothing to save'] : null;
  if (problem) { await removeUpload(req.file); return fail(res, ...problem); }
  const hadPdf = Boolean(doc.pdf);
  doc.set({ ...value, ...jdPdf(req, value.title || doc.title), updatedByName: by(req) });
  try { await doc.save(); } catch (err) { await removeUpload(req.file); throw err; }
  const onlyArchive = !req.file && fields.length === 1 && value.archived !== undefined;
  const pdfWord = hadPdf ? 'JD PDF replaced' : 'JD PDF uploaded';
  const action = onlyArchive ? (value.archived ? 'JD archived' : 'JD restored') : req.file && !fields.length ? pdfWord : 'JD edited';
  logActivity(req, { area: 'manpower', action, text: `${action}: ${doc.title}${req.file && fields.length ? ` (${pdfWord.toLowerCase().replace('jd pdf', 'PDF')})` : ''}`, refType: 'jd', refId: doc._id });
  res.json({ success: true, jd: formatJd(doc.toObject(), await loadSettings()), ...uploadNote(req) });
});
// @route GET /api/hr/intake/jds/:id/pdf   (the same PDF that was uploaded, as it is stored)
const downloadJdPdf = asyncHandler(async (req, res) => {
  const doc = valid(req.params.id) ? await HrJd.findById(req.params.id).select('title pdf pdfName').lean() : null;
  if (!doc) return fail(res, 404, 'This job description was not found');
  if (!doc.pdf) return fail(res, 404, 'No PDF is uploaded for this job description');
  return sendHrFile(res, doc.pdf, doc.pdfName || R.pdfFileName('', doc.title));
});

// ---------- job posts ----------
const formatPost = (p, candidates = [], requests = []) => {
  const mine = candidates.filter((c) => R.idOf(c.post) === String(p._id));
  const request = requests.find((r) => String(r._id) === R.idOf(p.request));
  return {
    id: String(p._id), request: R.idOf(p.request), requestRole: request?.role || '', requestStatus: request?.status || '', role: p.role, channel: p.channel,
    postedOn: p.postedOn, cost: p.cost || 0, applicants: p.applicants || 0, shortlisted: p.shortlisted || 0, hired: p.hired || 0, status: p.status, link: p.link,
    linked: { applicants: mine.length, interviewed: mine.filter((c) => R.INTERVIEWED_STAGES.includes(c.stage)).length, joined: mine.filter((c) => c.stage === 'Joined (TRP)').length },
    createdByName: p.createdByName, updatedByName: p.updatedByName,
  };
};
// @route GET /api/hr/intake/posts
const listPosts = asyncHandler(async (req, res) => {
  const [{ requests, posts, candidates }, ads] = await Promise.all([loadAll(), HrHiringAd.find({}).sort({ createdAt: -1 }).lean()]);
  res.json({
    success: true,
    posts: posts.map((p) => formatPost(p, candidates, requests)),
    channels: R.channelPerformance(posts, candidates),
    ads: ads.map((a) => ({ id: String(a._id), role: a.role, location: a.location, dailyBudget: a.dailyBudget || 0, start: a.start, applicants: a.applicants || 0, spend: a.spend || 0, status: a.status, notes: a.notes, updatedByName: a.updatedByName })),
  });
});
// @route GET /api/hr/intake/channels?from=YYYY-MM-DD&to=YYYY-MM-DD&group=day|week|month   (no "from" = all time)
// Channel performance in detail: cost, candidates and how far they got by channel, and by day, week or month.
const channelReport = asyncHandler(async (req, res) => {
  const from = req.query.from ? input.day(req.query.from) : '';
  const to = req.query.to ? input.day(req.query.to) : '';
  if ((req.query.from && !from) || (req.query.to && !to)) return fail(res, 400, 'Enter valid dates');
  if (from && to && to < from) return fail(res, 400, 'The "to" date cannot be before the "from" date');
  const [posts, ads, candidates] = await Promise.all([
    HrJobPost.find({}).select('channel postedOn cost createdAt').lean(),
    HrHiringAd.find({}).select('start spend createdAt').lean(),
    HrCandidate.find({}).select('source stage stageAt holdFrom closedReason createdAt stageHistory.at stageHistory.from stageHistory.to').lean(),
  ]);
  res.json({ success: true, report: require('./channelReport').channelReport({ posts, ads, candidates, from, to: to || '', group: String(req.query.group || 'week'), today: today() }) });
});

// A post linked to a request takes its role; a Live post opens an approved request.
const linkRequest = async (value, current = null) => {
  const requestId = value.request !== undefined ? value.request : R.idOf(current?.request) || null;
  if (!requestId) return { request: null };
  const request = await HrRequest.findById(requestId);
  if (!request) return { error: 'The manpower request was not found' };
  if (value.request && value.request !== R.idOf(current?.request) && ['Planned', 'Cancelled', 'Filled'].includes(request.status)) {
    return { error: request.status === 'Planned' ? 'This request is waiting for approval. Post the job after the HR Admin approves it.' : `This request is ${request.status}` };
  }
  return { request };
};
// The posts of one job that are still running: by its request, or (not linked to a request) by its role.
const escapeRegex = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const sameJob = (value) => ({ status: { $ne: 'Closed' }, ...(value.request ? { request: value.request } : { request: null, role: new RegExp(`^${escapeRegex(value.role)}$`, 'i') }) });
// @route POST /api/hr/intake/posts
//   One job can go on several channels at once: { request, role, postedOn, status, channels: [{ channel, cost, link,
//   applicants, shortlisted, hired }] } saves one post per channel (each channel keeps its own cost, link, numbers and
//   applicants). The old single form ({ channel, cost, link ... }) still works.
const createPost = asyncHandler(async (req, res) => {
  const body = { ...req.body };
  if (!body.role && body.request && valid(body.request)) body.role = (await HrRequest.findById(body.request).select('role').lean())?.role || '';
  const several = Array.isArray(body.channels) && body.channels.length > 0;
  const entries = several ? body.channels : [body];
  if (entries.length > CHANNELS.length) return fail(res, 400, 'Too many channels');
  const values = [];
  for (const entry of entries) {
    const e = typeof entry === 'string' ? { channel: entry } : entry || {};
    const { value, error } = R.readPost({ request: body.request, role: body.role, postedOn: body.postedOn, status: body.status, channel: e.channel, cost: e.cost, link: e.link, applicants: e.applicants, shortlisted: e.shortlisted, hired: e.hired }, { creating: true });
    if (error) return fail(res, 400, several && CHANNELS.includes(e.channel) ? `${e.channel}: ${error}` : error);
    if (values.some((v) => v.channel === value.channel)) return fail(res, 400, `${value.channel} is chosen twice`);
    values.push(value);
  }
  const linked = await linkRequest(values[0]);
  if (linked.error) return fail(res, 400, linked.error);
  // The same job is not posted twice on one channel while that post is running (edit that post instead).
  const running = await HrJobPost.find({ ...sameJob(values[0]), channel: { $in: values.map((v) => v.channel) } }).select('channel').lean();
  if (running.length) return fail(res, 400, `This job is already posted on ${[...new Set(running.map((p) => p.channel))].join(', ')}. Edit that post, or close it first.`);
  const status = values[0].status || 'Live';
  const docs = await HrJobPost.create(values.map((value) => ({ ...value, status, postedOn: value.postedOn || today(), createdByName: by(req), updatedByName: by(req) })));
  let opened = false;
  if (linked.request && status === 'Live' && linked.request.status === 'Approved') {
    linked.request.set({ status: 'Open', updatedByName: by(req) });
    await linked.request.save();
    opened = true;
  }
  logActivity(req, { area: 'posts', action: 'Job posted', text: `${docs[0].role} posted on ${docs.map((d) => d.channel).join(', ')}${opened ? ' (request opened)' : ''}`, refType: 'post', refId: docs[0]._id });
  const posts = docs.map((doc) => formatPost(doc.toObject()));
  res.status(201).json({ success: true, post: posts[0], posts, requestOpened: opened });
});
// @route PATCH /api/hr/intake/posts/:id
const updatePost = asyncHandler(async (req, res) => {
  const doc = valid(req.params.id) ? await HrJobPost.findById(req.params.id) : null;
  if (!doc) return fail(res, 404, 'This job post was not found');
  const { value, error } = R.readPost(req.body, { current: doc.toObject() });
  if (error) return fail(res, 400, error);
  if (!Object.keys(value).length) return fail(res, 400, 'Nothing to save');
  const linked = await linkRequest(value, doc.toObject());
  if (linked.error) return fail(res, 400, linked.error);
  const before = doc.status;
  // Reopening a closed post: not while the same job already runs on that channel in another post.
  if (before === 'Closed' && value.status && value.status !== 'Closed') {
    const twin = await HrJobPost.findOne({ ...sameJob({ request: R.idOf(doc.request) || null, role: doc.role }), channel: doc.channel, _id: { $ne: doc._id } }).select('_id').lean();
    if (twin) return fail(res, 400, `This job already has a running post on ${doc.channel}. Use that post, or close it first.`);
  }
  doc.set({ ...value, updatedByName: by(req) });
  await doc.save();
  if (linked.request && doc.status === 'Live' && linked.request.status === 'Approved') {
    linked.request.set({ status: 'Open', updatedByName: by(req) });
    await linked.request.save();
  }
  const moved = doc.status !== before ? ({ Closed: 'Job post closed', Paused: 'Job post paused', Live: before === 'Closed' ? 'Job post reopened' : 'Job post live again' }[doc.status] || 'Job post edited') : 'Job post edited';
  logActivity(req, { area: 'posts', action: moved, text: `${doc.role} on ${doc.channel}: ${doc.status}`, refType: 'post', refId: doc._id });
  res.json({ success: true, post: formatPost(doc.toObject()) });
});

// ---------- hiring ads (Meta) ----------
// @route POST /api/hr/intake/ads
const createAd = asyncHandler(async (req, res) => {
  const { value, error } = R.readAd(req.body, { creating: true });
  if (error) return fail(res, 400, error);
  // A paid ad goes live only after the HR Admin / Super Admin approves its budget (Approvals).
  if (!isHrAdminLevel(req.hr.level)) value.status = 'Planned';
  const doc = await HrHiringAd.create({ ...value, createdByName: by(req), updatedByName: by(req) });
  logActivity(req, { area: 'posts', action: 'Hiring ad added', text: `Meta hiring ad: ${doc.role} (${doc.status})`, refType: 'ad', refId: doc._id });
  res.status(201).json({ success: true, id: String(doc._id) });
});
// @route PATCH /api/hr/intake/ads/:id
const updateAd = asyncHandler(async (req, res) => {
  const doc = valid(req.params.id) ? await HrHiringAd.findById(req.params.id) : null;
  if (!doc) return fail(res, 404, 'This hiring ad was not found');
  const { value, error } = R.readAd(req.body);
  if (error) return fail(res, 400, error);
  if (!Object.keys(value).length) return fail(res, 400, 'Nothing to save');
  if (value.status === 'Live' && doc.status === 'Planned' && !isHrAdminLevel(req.hr.level)) return fail(res, 403, 'A planned ad goes live when the HR Admin approves its budget (Approvals).');
  doc.set({ ...value, updatedByName: by(req) });
  await doc.save();
  logActivity(req, { area: 'posts', action: 'Hiring ad edited', text: `Meta hiring ad: ${doc.role} (${doc.status})`, refType: 'ad', refId: doc._id });
  res.json({ success: true });
});

// ---------- candidates ----------
const formatCandidate = (c, { requests = [], posts = [] } = {}) => {
  const request = requests.find((r) => String(r._id) === R.idOf(c.request));
  const post = posts.find((p) => String(p._id) === R.idOf(c.post));
  return {
    id: String(c._id), name: c.name, phone: c.phone, email: c.email, request: R.idOf(c.request), requestRole: request?.role || '', requestStatus: request?.status || '',
    post: R.idOf(c.post), postLabel: post ? `${post.channel} post${post.postedOn ? ` of ${post.postedOn}` : ''}` : '', role: c.role, roleFamily: c.roleFamily, roleFamilyName: roleFamilyOf(c.roleFamily).name,
    source: c.source, experienceYears: c.experienceYears || 0, currentSalary: c.currentSalary || 0, expectedSalary: c.expectedSalary || 0, noticeDays: c.noticeDays || 0,
    location: c.location, stage: c.stage, stageAt: c.stageAt, recruiterName: c.recruiterName, nextFollowUp: c.nextFollowUp, notes: c.notes, employee: R.idOf(c.employee),
    addedOn: c.createdAt, addedByName: c.addedByName, hasResume: Boolean(c.resume), resumeName: c.resumeName || '',
    closedReason: c.closedReason || '', closedRound: c.closedRound || '', closedNote: c.closedNote || '', holdFrom: c.holdFrom || '',
    doNotHire: Boolean(c.doNotHire), doNotHireReason: c.doNotHireReason || '', noShows: c.noShows || 0,
    stageHistory: [...(c.stageHistory || [])].reverse().slice(0, 30),
  };
};
// @route GET /api/hr/intake/candidates
const listCandidates = asyncHandler(async (req, res) => {
  const [{ requests, posts, candidates }, withCalls] = await Promise.all([loadAll(), HrCandidate.find({ 'calls.0': { $exists: true } }).select('name calls').lean()]);
  const now = today();
  const calls = withCalls.flatMap((c) => (c.calls || []).map((call) => ({ id: String(call._id), candidate: String(c._id), candidateName: c.name, date: call.date, outcome: call.outcome, note: call.note, nextFollowUp: call.nextFollowUp, byName: call.byName, at: call.at })))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)) || new Date(b.at) - new Date(a.at));
  const list = candidates.map((c) => formatCandidate(c, { requests, posts }));
  res.json({
    success: true, today: now, candidates: list,
    followUps: list.filter((c) => R.isFollowUpDue(c, now)).sort((a, b) => a.nextFollowUp.localeCompare(b.nextFollowUp)),
    calls: calls.slice(0, 100), callsTotal: calls.length, callsToday: calls.filter((c) => c.date === now).length,
  });
});

// Another candidate with the same phone (last 10 digits), not this one.
const samePhone = async (phone, exceptId = null) => {
  const key = digits(phone);
  if (key.length < 7) return null;
  const others = await HrCandidate.find(exceptId ? { _id: { $ne: exceptId } } : {}).select('name phone stage doNotHire doNotHireReason').lean();
  const twin = others.find((o) => digits(o.phone) === key);
  if (twin) return twin.doNotHire ? { ...twin, stage: `${twin.stage}; marked DO NOT HIRE: ${twin.doNotHireReason || 'no reason given'}` } : twin;
  // An ex-employee applying again.
  const staff = await HrEmployee.find({ phone: { $ne: '' } }).select('name phone status doNotRehire doNotRehireReason').lean();
  const past = staff.find((e) => digits(e.phone) === key);
  if (!past) return null;
  return { _id: past._id, name: past.name, stage: `${past.status === 'exited' ? 'ex-employee' : 'employee now'}${past.doNotRehire ? `; marked DO NOT REHIRE: ${past.doNotRehireReason || 'no reason given'}` : ''}` };
};
// Fills role / family / source / request from the request and the post chosen.
const linkCandidate = async (value, current = {}) => {
  if (value.post) {
    const post = await HrJobPost.findById(value.post).lean();
    if (!post) return { error: 'The job post was not found' };
    if (value.source === undefined && !current.source) value.source = post.channel;
    if (value.request === undefined && post.request && !current.request) value.request = String(post.request);
    if (!value.role && !current.role) value.role = post.role;
  }
  if (value.request) {
    const request = await HrRequest.findById(value.request).lean();
    if (!request) return { error: 'The manpower request was not found' };
    if (!value.role && !current.role) value.role = request.role;
    if (value.roleFamily === undefined && (!current.roleFamily || current.roleFamily === 'other')) value.roleFamily = request.roleFamily;
  }
  return {};
};

// @route POST /api/hr/intake/candidates
const createCandidate = asyncHandler(async (req, res) => {
  const { value, error } = R.readCandidate(req.body, { creating: true });
  if (error) return fail(res, 400, error);
  const linked = await linkCandidate(value);
  if (linked.error) return fail(res, 400, linked.error);
  const twin = await samePhone(value.phone);
  if (twin && req.body.allowDuplicate !== true) return fail(res, 409, `${twin.name} already has this phone number (stage: ${twin.stage}). Open that candidate instead, or save anyway if this is someone else.`, { duplicate: { id: String(twin._id), name: twin.name, stage: twin.stage } });
  const now = today();
  const doc = await HrCandidate.create({
    source: 'Naukri', ...value, stage: value.stage || 'New', stageAt: new Date(), nextFollowUp: value.nextFollowUp ?? R.defaultFollowUp(now),
    recruiterName: value.recruiterName || by(req), addedByName: by(req), createdBy: req.user._id, updatedByName: by(req),
  });
  logActivity(req, { area: 'candidates', action: 'Candidate added', text: `${doc.name} added for ${doc.role || roleFamilyOf(doc.roleFamily).name} (${doc.source})`, refType: 'candidate', refId: doc._id });
  res.status(201).json({ success: true, candidate: formatCandidate(doc.toObject()) });
});

const findCandidate = async (id) => (valid(id) ? HrCandidate.findById(id) : null);
const detailOf = async (doc) => {
  const c = doc.toObject ? doc.toObject() : doc;
  const [request, post, employee] = await Promise.all([
    c.request ? HrRequest.findById(c.request).lean() : null,
    c.post ? HrJobPost.findById(c.post).lean() : null,
    c.employee ? HrEmployee.findById(c.employee).select('_id user code status').lean() : null,
  ]);
  return {
    ...formatCandidate(c, { requests: request ? [request] : [], posts: post ? [post] : [] }),
    requestPositions: request ? { positions: request.positions, filled: request.filled || 0 } : null,
    // The id the Employees pages use: the login's id when the person has one, else the HR record's id.
    employeePersonId: employee ? String(employee.user || employee._id) : '',
    employeeStatus: employee?.status || '',
    preForm: c.preForm || [], preFormAt: c.preFormAt,
    calls: [...(c.calls || [])].sort((a, b) => String(b.date).localeCompare(String(a.date)) || new Date(b.at) - new Date(a.at))
      .map((call) => ({ id: String(call._id), date: call.date, outcome: call.outcome, note: call.note, nextFollowUp: call.nextFollowUp, byName: call.byName, at: call.at })),
  };
};
// @route GET /api/hr/intake/candidates/:id
const getCandidate = asyncHandler(async (req, res) => {
  const doc = await findCandidate(req.params.id);
  if (!doc) return fail(res, 404, 'This candidate was not found');
  res.json({ success: true, candidate: await detailOf(doc), today: today() });
});


// @route PATCH /api/hr/intake/candidates/:id
const updateCandidate = asyncHandler(async (req, res) => {
  const doc = await findCandidate(req.params.id);
  if (!doc) return fail(res, 404, 'This candidate was not found');
  const { value, error } = R.readCandidate(req.body, { current: doc.toObject() });
  if (error) return fail(res, 400, error);
  if (!Object.keys(value).length) return fail(res, 400, 'Nothing to save');
  const linked = await linkCandidate(value, doc.toObject());
  if (linked.error) return fail(res, 400, linked.error);
  if (value.phone && digits(value.phone) !== digits(doc.phone)) {
    const twin = await samePhone(value.phone, doc._id);
    if (twin && req.body.allowDuplicate !== true) return fail(res, 409, `${twin.name} already has this phone number (stage: ${twin.stage}). Save anyway only if this is someone else.`, { duplicate: { id: String(twin._id), name: twin.name, stage: twin.stage } });
  }
  const before = doc.stage;
  const { stage, ...rest } = value;
  doc.set({ ...rest, updatedByName: by(req) });
  let closed = [];
  if (stage && stage !== before) {
    const moved = await applyStage(doc, stage, { reason: input.text(req.body?.stageReason, 120), round: input.text(req.body?.stageRound, 40), note: input.text(req.body?.stageNote, 500), byName: by(req) });
    if (moved.error) return fail(res, 400, moved.error);
    closed = moved.closed;
  }
  await doc.save();
  logActivity(req, { area: 'candidates', action: before !== doc.stage ? 'Stage changed' : 'Candidate edited', text: before !== doc.stage ? `${doc.name}: ${before} → ${doc.stage}${closed.length ? ` (${closed.join(', ')})` : ''}` : `Edited ${doc.name}`, refType: 'candidate', refId: doc._id });
  res.json({ success: true, candidate: await detailOf(doc), closed });
});

// @route POST /api/hr/intake/candidates/:id/move   { step: 1 | -1 }
const moveCandidate = asyncHandler(async (req, res) => {
  const doc = await findCandidate(req.params.id);
  if (!doc) return fail(res, 404, 'This candidate was not found');
  const step = Number(req.body?.step);
  if (![1, -1].includes(step)) return fail(res, 400, 'Move one stage forward or back');
  const moved = R.movedStage(doc.stage, step);
  if (moved.error) return fail(res, 400, moved.error);
  const before = doc.stage;
  const done = await applyStage(doc, moved.stage, { byName: by(req), note: step > 0 ? 'Moved forward' : 'Moved back' });
  if (done.error) return fail(res, 400, done.error);
  doc.updatedByName = by(req);
  await doc.save();
  logActivity(req, { area: 'candidates', action: 'Stage changed', text: `${doc.name}: ${before} → ${doc.stage}`, refType: 'candidate', refId: doc._id });
  res.json({ success: true, stage: doc.stage });
});

// @route POST /api/hr/intake/candidates/:id/calls   { date, outcome, note, nextFollowUp }
const logCall = asyncHandler(async (req, res) => {
  const doc = await findCandidate(req.params.id);
  if (!doc) return fail(res, 404, 'This candidate was not found');
  const { value, error } = R.readCall(req.body, today());
  if (error) return fail(res, 400, error);
  const before = doc.stage;
  doc.calls.push({ ...value, at: new Date(), by: req.user._id, byName: by(req) });
  doc.nextFollowUp = value.nextFollowUp;
  const after = R.stageAfterCall(doc.stage, value.outcome);
  if (after !== doc.stage) await applyStage(doc, after, { reason: after === 'Dropped' ? 'Not interested' : '', note: after === 'Dropped' ? value.note : `Call: ${value.outcome}`, byName: by(req) });
  doc.updatedByName = by(req);
  await doc.save();
  logActivity(req, { area: 'candidates', action: 'Call logged', text: `Call with ${doc.name}: ${value.outcome}${before !== doc.stage ? ` (now ${doc.stage})` : ''}`, refType: 'candidate', refId: doc._id });
  res.status(201).json({ success: true, candidate: await detailOf(doc), stageChanged: before !== doc.stage });
});

// @route PUT /api/hr/intake/candidates/:id/pre-form   { cur, des, yrs, ... }
const savePreForm = asyncHandler(async (req, res) => {
  const doc = await findCandidate(req.params.id);
  if (!doc) return fail(res, 404, 'This candidate was not found');
  const { answers, fill, error } = R.readPreForm(req.body);
  if (error) return fail(res, 400, error);
  if (!answers.length) return fail(res, 400, 'Fill at least one answer');
  const before = doc.stage;
  doc.set({ preForm: answers, preFormAt: new Date(), ...fill, updatedByName: by(req) });
  const afterForm = R.stageAfterPreForm(doc.stage);
  if (afterForm !== doc.stage) await applyStage(doc, afterForm, { note: 'Pre-interview form filled', byName: by(req) });
  await doc.save();
  logActivity(req, { area: 'candidates', action: 'Pre-interview form', text: `Pre-interview form saved for ${doc.name}${before !== doc.stage ? ' (now Pre-form done)' : ''}`, refType: 'candidate', refId: doc._id });
  res.json({ success: true, candidate: await detailOf(doc) });
});

// @route POST /api/hr/intake/candidates/:id/resume   (multipart, field "file")
const uploadResume = asyncHandler(async (req, res) => {
  const doc = await findCandidate(req.params.id);
  if (!doc) return fail(res, 404, 'This candidate was not found');
  if (!req.file) return fail(res, 400, 'Choose the resume file (PDF, Word or an image)');
  doc.set({ resume: storedPath('resumes', req.file), resumeName: String(req.file.originalname || 'resume').slice(0, 120), updatedByName: by(req) });
  await doc.save();
  logActivity(req, { area: 'candidates', action: 'Resume uploaded', text: `Resume uploaded for ${doc.name}`, refType: 'candidate', refId: doc._id });
  res.json({ success: true, candidate: await detailOf(doc) });
});
// @route GET /api/hr/intake/candidates/:id/resume
const downloadResume = asyncHandler(async (req, res) => {
  const doc = await findCandidate(req.params.id);
  if (!doc || !doc.resume) return fail(res, 404, 'No resume uploaded');
  return sendHrFile(res, doc.resume, doc.resumeName || 'resume');
});

// @route POST /api/hr/intake/candidates/:id/stage   { to, reason, round, note }
// Reject (at any round), Drop, put on Hold, Resume (back to the stage before Hold) or Reconsider (a Rejected / Dropped
// candidate back into the pipeline). Every change is kept with its reason.
const changeStage = asyncHandler(async (req, res) => {
  const doc = await findCandidate(req.params.id);
  if (!doc) return fail(res, 404, 'This candidate was not found');
  const body = req.body || {};
  let to = String(body.to || '');
  if (to === 'resume') to = doc.stage === 'Hold' ? (doc.holdFrom || 'Contacted') : '';
  if (!CANDIDATE_STAGES.includes(to)) return fail(res, 400, 'Choose the stage');
  if (to === 'Joined (TRP)') return fail(res, 400, 'A candidate joins from Final Round & Offers ("Create employee and start TRP")');
  if (doc.doNotHire && !['Rejected', 'Dropped', 'Hold'].includes(to) && !isHrAdminLevel(req.hr.level)) return fail(res, 403, `${doc.name} is marked DO NOT HIRE. Only the HR Admin or the Super Admin can move them ahead.`);
  const before = doc.stage;
  const done = await applyStage(doc, to, { reason: input.text(body.reason, 120), round: input.text(body.round, 40), note: input.text(body.note, 500), byName: by(req) });
  if (done.error) return fail(res, 400, done.error);
  if (to === 'Hold' && body.followUp) { const day = input.day(body.followUp); if (day) doc.nextFollowUp = day; }
  if (['Rejected', 'Dropped'].includes(before) && !['Rejected', 'Dropped', 'Hold'].includes(to)) doc.nextFollowUp = doc.nextFollowUp || R.defaultFollowUp(today());
  doc.updatedByName = by(req);
  await doc.save();
  logActivity(req, { area: 'candidates', action: 'Stage changed', text: `${doc.name}: ${before} → ${doc.stage}${doc.closedReason ? ` (${doc.closedReason})` : ''}${done.closed.length ? `; ${done.closed.join(', ')}` : ''}`, refType: 'candidate', refId: doc._id });
  res.json({ success: true, candidate: await detailOf(doc), closed: done.closed });
});

// @route POST /api/hr/intake/candidates/:id/do-not-hire   { on, reason }   (HR Admin / Super Admin)
const setDoNotHire = asyncHandler(async (req, res) => {
  const doc = await findCandidate(req.params.id);
  if (!doc) return fail(res, 404, 'This candidate was not found');
  const on = req.body?.on === true || req.body?.on === 'true';
  const reason = input.text(req.body?.reason, 300);
  if (on && !reason) return fail(res, 400, 'Write why this person must not be hired');
  doc.set({ doNotHire: on, doNotHireReason: on ? reason : '', updatedByName: by(req) });
  doc.stageHistory.push({ at: new Date(), from: doc.stage, to: doc.stage, reason: on ? 'Marked DO NOT HIRE' : 'DO NOT HIRE removed', note: reason, byName: by(req) });
  await doc.save();
  logActivity(req, { area: 'candidates', action: on ? 'Do not hire' : 'Do not hire removed', text: `${doc.name}: ${on ? `marked DO NOT HIRE (${reason})` : 'DO NOT HIRE removed'}`, refType: 'candidate', refId: doc._id });
  res.json({ success: true, candidate: await detailOf(doc) });
});

// @route POST /api/hr/intake/ads/:id/approve | reject   (HR Admin / Super Admin)  { note }
const decideAd = (approve) => asyncHandler(async (req, res) => {
  const doc = valid(req.params.id) ? await HrHiringAd.findById(req.params.id) : null;
  if (!doc) return fail(res, 404, 'This hiring ad was not found');
  if (doc.status !== 'Planned') return fail(res, 400, `This ad is already ${doc.status}`);
  const note = input.text(req.body?.note, 300);
  doc.set({ review: approve ? NO_REVIEW : reviewOf(req, 'rejected', note), status: approve ? 'Live' : 'Done', notes: note ? `${doc.notes ? `${doc.notes}\n` : ''}${approve ? 'Approved' : 'Not approved'}: ${note}` : doc.notes, updatedByName: by(req) });
  await doc.save();
  logActivity(req, { area: 'posts', action: approve ? 'Ad approved' : 'Ad rejected', text: `Hiring ad ${doc.role} (₹${doc.dailyBudget || 0} a day): ${approve ? 'approved, now Live' : 'not approved'}${note ? ` - ${note}` : ''}`, refType: 'ad', refId: doc._id });
  res.json({ success: true });
});

module.exports = {
  channelReport,
  approveAd: decideAd(true), rejectAd: decideAd(false),
  sendBackRequest: sendBack('request'), resubmitRequest: resubmit('request'), seenRequest: markSeen('request'),
  sendBackAd: sendBack('ad'), resubmitAd: resubmit('ad'), seenAd: markSeen('ad'),
  changeStage, setDoNotHire,
  meta, listRequests, createRequest, updateRequest, approveRequest, cancelRequest, listJds, createJd, updateJd, downloadJdPdf,
  listPosts, createPost, updatePost, createAd, updateAd,
  listCandidates, createCandidate, getCandidate, updateCandidate, moveCandidate, logCall, savePreForm, uploadResume, downloadResume,
  formatCandidate,
};
