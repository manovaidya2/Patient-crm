const AdviceRequest = require('../models/AdviceRequest');
const Patient = require('../models/Patient');
const { asyncHandler } = require('../middleware/errorHandler');
const { ROLES, isAdminLike } = require('../constants/roles');

const canAccessPatient = (user, patient) => {
  if (![ROLES.ASSISTANT_DOCTOR, ROLES.PSYCHOLOGIST].includes(user.role)) return true;
  if ((patient.approvalStatus || 'approved') !== 'approved') return false;
  const assignment = user.role === ROLES.ASSISTANT_DOCTOR ? patient.assignedDoctor : patient.assignedPsychologist;
  if (!assignment) return false;
  const assignedId = assignment._id || assignment;
  return String(assignedId) === String(user._id);
};

const canRequestAdvice = (user) => isAdminLike(user) || [ROLES.ASSISTANT_DOCTOR, ROLES.PSYCHOLOGIST].includes(user.role);
const canAnswerAdvice = (user) => isAdminLike(user) || user.role === ROLES.DOCTOR;
// The voice advice sent with the reply (multipart "voice"): stored with the advice; "removeVoice" drops the old one.
const fsp = require('fs/promises');
const pathLib = require('path');
const dropFile = (url) => (url && /^\/uploads\/advice-voice\/[\w.-]+$/.test(url) ? fsp.unlink(pathLib.join(__dirname, '../..', url)).catch(() => {}) : null);
const { compressVoice } = require('../utils/audioCompress');
const applyVoice = async (entry, req) => {
  const oldUrl = entry.adviceVoice?.url || '';
  if (req.file) {
    const seconds = Number(req.body.voiceSeconds);
    // Stored compressed (Opus, mono, low bitrate): a fraction of the recorded size.
    const kept = await compressVoice(req.file);
    entry.adviceVoice = { url: `/uploads/advice-voice/${kept.filename}`, fileName: req.file.originalname || 'voice-advice', mimeType: kept.mimetype, durationSec: Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds) : null, at: new Date() };
    if (oldUrl) await dropFile(oldUrl);
  } else if (req.body.removeVoice === 'true' || req.body.removeVoice === true) {
    entry.adviceVoice = undefined;
    if (oldUrl) await dropFile(oldUrl);
  }
};
// The query's timeline (shared with the Care Schedule, whose Query Follow-ups write on it) and its QFs.
const { adviceSummary, timelineOf, track, followUpsOfQueries, solveQuery, isOpenQf, openFollowUpOf } = require('../utils/queryTimeline');
// A rejected request should not leave its recording or its photos behind.
const discardUpload = (req) => Promise.all([req.file, ...(Array.isArray(req.files) ? req.files : [])].filter((f) => f?.path).map((f) => fsp.unlink(f.path).catch(() => {})));

// ---- Photos sent with a question (multipart "images", up to QUERY_IMAGE_LIMIT a question) ----
const { QUERY_IMAGE_LIMIT } = AdviceRequest;
const sentImages = (req) => (Array.isArray(req.files) ? req.files : []);
const imageOf = (file, user, now) => ({ url: `/uploads/advice-images/${file.filename}`, fileName: file.originalname || 'image', mimeType: file.mimetype || '', size: file.size || 0, at: now, byName: user.name });
const imagesView = (list) => (list || []).filter((i) => i?.url).map((i) => ({ id: i._id ? String(i._id) : '', url: i.url, fileName: i.fileName || 'Image', mimeType: i.mimeType || '', at: i.at || null, byName: i.byName || '' }));
const dropImage = (url) => (url && /^\/uploads\/advice-images\/[\w.-]+$/.test(url) ? fsp.unlink(pathLib.join(__dirname, '../..', url)).catch(() => {}) : null);
const imagesNote = (n) => (n ? `[${n} image${n === 1 ? '' : 's'} attached]` : '');
const withNote = (text, note) => [text, note].filter(Boolean).join('\n');
// A multipart form sends "true" / "false" as text; a JSON request sends a real boolean.
const flag = (v) => (typeof v === 'string' ? v === 'true' : Boolean(v));
// The ids of saved photos to take off (a JSON list in a multipart form, or a real list in JSON).
const idList = (v) => {
  if (Array.isArray(v)) return v.map(String);
  if (typeof v !== 'string' || !v.trim()) return [];
  try { const parsed = JSON.parse(v); return Array.isArray(parsed) ? parsed.map(String) : [String(parsed)]; } catch { return v.split(',').map((x) => x.trim()).filter(Boolean); }
};
// A question that was refused, or that failed, must not leave its photos on the disk.
const keepingImages = (handler) => asyncHandler(async (req, res, next) => {
  try { await handler(req, res, next); } catch (error) { await discardUpload(req); throw error; }
  if (res.statusCode >= 400) await discardUpload(req);
});

const ADVICE_PATIENT_SELECT = 'patientName patientCode number assignedDoctor approvalStatus stages.number stages.recordFileUrl stages.recordFileName stages.recordFiles';
// The PCC's query list only needs who the patient is.
const QUERY_PATIENT_SELECT = 'patientName patientCode number assignedDoctor approvalStatus';
const { SENT_VIA } = AdviceRequest;
const SENT_VIA_LABEL = { whatsapp: 'WhatsApp', call: 'On call', in_person: 'In person', other: 'Other' };
const OUTCOME_LABEL = { satisfied: 'Patient satisfied', not_satisfied: 'Patient not satisfied', not_reachable: 'Not reachable', call_back: 'Asked to call back' };
const fail = (message, statusCode = 400) => { throw Object.assign(new Error(message), { statusCode }); };
const clean = (v, max = 2000) => String(v ?? '').trim().slice(0, max);
const plain = (x) => (x && typeof x.toObject === 'function' ? x.toObject() : x);
const iso = (d) => (d ? new Date(d).toISOString() : null);
const voiceView = (v) => (v?.url ? { url: v.url, durationSec: v.durationSec ?? null, at: v.at || null } : null);

// Where the query is: with the doctor -> answer to send -> sent (to close, or a Query Follow-up is made) -> solved.
// "follow_up": the answer is with the patient and a Query Follow-up (QF) of it is still to do. The follow-up of a query
// is only its QF (user, 2026-12-27); the follow-ups once written on the query itself are kept and shown as history.
const progressOf = (e, qfs = []) => (e.resolvedAt ? 'solved' : e.status === 'requested' ? 'with_doctor' : !e.sentToPatientAt ? 'to_send' : qfs.some(isOpenQf) ? 'follow_up' : 'sent');
const followUpView = (f) => ({ id: f._id ? String(f._id) : '', at: f.at, outcome: f.outcome, outcomeLabel: OUTCOME_LABEL[f.outcome] || f.outcome, note: f.note || '', nextAt: f.nextAt || null, byName: f.byName || '' });
const io = (req) => req.app?.get?.('io');
// The doctors' lists, the PCC who raised it and the admins / managers refresh at once.
const notify = (req, entry, event = 'advice:changed') => {
  const payload = { id: String(entry._id) };
  const server = io(req);
  if (!server) return;
  server.to('advice:doctors').emit(event, payload);
  if (event !== 'advice:changed') server.to('advice:doctors').emit('advice:changed', payload);
  server.to(`enquiry:user:${entry.requestedBy}`).emit('advice:changed', payload);
  ['enquiry:admins', 'enquiry:managers'].forEach((room) => server.to(room).emit('advice:changed', payload));
};

const getStageRecordAttachments = (entry) => {
  const stages = Array.isArray(entry.patient?.stages) ? entry.patient.stages : [];
  const matchingStage = stages.find((stage) => Number(stage.number) === Number(entry.stage));
  const sourceStages = matchingStage ? [matchingStage] : stages;
  const files = [];

  sourceStages.forEach((stage) => {
    if (Array.isArray(stage.recordFiles)) {
      stage.recordFiles.forEach((file) => {
        if (file?.url) files.push({ url: file.url, fileName: file.fileName || `Phase ${stage.number} record` });
      });
    }
    if (stage.recordFileUrl && !files.some((file) => file.url === stage.recordFileUrl)) {
      files.push({ url: stage.recordFileUrl, fileName: stage.recordFileName || `Phase ${stage.number} record` });
    }
  });

  return files;
};

const formatAdvice = (entry, qfs = []) => ({
  id: entry._id,
  // The Query ID (Q-000123).
  ref: entry.ref || '',
  patientId: entry.patient?._id || entry.patient,
  patientName: entry.patient?.patientName || '',
  patientCode: entry.patient?.patientCode || '',
  phoneNumber: entry.patient?.number || '',
  patientRecordFiles: getStageRecordAttachments(entry),
  stage: entry.stage,
  query: entry.query,
  // The photos sent with the current question.
  queryImages: imagesView(entry.queryImages),
  status: entry.status,
  isUrgent: Boolean(entry.isUrgent),
  requestedByName: entry.requestedByName,
  requestedByRole: entry.requestedByRole,
  requestedBy: entry.requestedBy,
  doctorReadAt: entry.doctorReadAt,
  advice: entry.advice || '',
  adviceGivenAt: entry.adviceGivenAt || null,
  adviceGivenBy: entry.adviceGivenBy || null,
  adviceGivenByName: entry.adviceGivenByName || '',
  adviceVoice: entry.adviceVoice?.url ? { url: entry.adviceVoice.url, durationSec: entry.adviceVoice.durationSec ?? null, at: entry.adviceVoice.at || null } : null,
  askedAt: entry.askedAt || entry.createdAt,
  progress: progressOf(entry, qfs),
  sentToPatientAt: entry.sentToPatientAt || null,
  sentToPatientByName: entry.sentToPatientByName || '',
  sentVia: entry.sentVia || '',
  sentViaLabel: SENT_VIA_LABEL[entry.sentVia] || '',
  sentNote: entry.sentNote || '',
  // Follow-ups written on the query itself before 2026-12-27 (history only: a follow-up is a Query Follow-up now).
  followUps: (entry.followUps || []).map(followUpView),
  resolvedAt: entry.resolvedAt || null,
  resolvedByName: entry.resolvedByName || '',
  resolvedNote: entry.resolvedNote || '',
  alarms: (entry.alarms || []).map((a) => ({ at: a.at, note: a.note || '', byName: a.byName || '' })),
  lastAlarmAt: entry.lastAlarmAt || null,
  // Earlier questions and answers (the PCC asked the doctor again).
  rounds: (entry.rounds || []).map((r) => { const x = plain(r); return { query: x.query, queryImages: imagesView(x.queryImages), askedAt: x.askedAt, askedByName: x.askedByName, isUrgent: Boolean(x.isUrgent), advice: x.advice || '', adviceVoice: voiceView(x.adviceVoice), adviceGivenAt: x.adviceGivenAt, adviceGivenByName: x.adviceGivenByName || '', sentToPatientAt: x.sentToPatientAt, sentToPatientByName: x.sentToPatientByName || '', sentViaLabel: SENT_VIA_LABEL[x.sentVia] || '', sentNote: x.sentNote || '', followUps: (x.followUps || []).map(followUpView) }; }),
  timeline: timelineOf(entry),
  // Its Query Follow-ups (given by withFollowUps).
  queryFollowUps: qfs,
  createdAt: entry.createdAt,
  updatedAt: entry.updatedAt,
});

const addPatientActivity = (patient, user, action, details = '') => {
  patient.activityLog.push({
    action,
    details,
    actorName: user?.name || 'System',
    actorRole: user?.role || '',
  });
};

const createAdviceRequest = keepingImages(async (req, res) => {
  if (!canRequestAdvice(req.user)) {
    return res.status(403).json({ success: false, message: 'You do not have permission to request advice' });
  }

  const { patientId } = req.params;
  const { query, stage } = req.body;
  const isUrgent = flag(req.body.isUrgent);
  const stageNumber = Number(stage);
  if (!String(query || '').trim()) {
    return res.status(400).json({ success: false, message: 'Query is required' });
  }
  if (!Number.isInteger(stageNumber) || stageNumber < 1 || stageNumber > 6) {
    return res.status(400).json({ success: false, message: 'Phase is required for doctor advice' });
  }

  const patient = await Patient.findById(patientId);
  if (!patient) {
    return res.status(404).json({ success: false, message: 'Patient not found' });
  }
  if (!canAccessPatient(req.user, patient)) {
    return res.status(403).json({ success: false, message: 'This patient is not assigned to you' });
  }
  if (!(patient.stages || []).some((item) => Number(item.number) === stageNumber)) {
    return res.status(400).json({ success: false, message: 'Selected phase was not found for this patient' });
  }

  const now = new Date();
  const images = sentImages(req).map((file) => imageOf(file, req.user, now));
  const adviceRequest = await AdviceRequest.create({
    patient: patient._id,
    stage: stageNumber,
    query: String(query).trim(),
    queryImages: images,
    askedAt: now,
    isUrgent: Boolean(isUrgent),
    requestedBy: req.user._id,
    requestedByName: req.user.name,
    requestedByRole: req.user.role,
    timeline: [{ at: now, action: Boolean(isUrgent) ? 'Query raised (emergency)' : 'Query raised', details: withNote(String(query).trim().slice(0, 950), imagesNote(images.length)), byName: req.user.name, byRole: req.user.role }],
  });
  notify(req, adviceRequest);

  addPatientActivity(
    patient,
    req.user,
    Boolean(isUrgent) ? `Urgent advice requested from doctor for Phase ${stageNumber}` : `Advice requested from doctor for Phase ${stageNumber}`,
    withNote(String(query).trim(), imagesNote(images.length))
  );
  await patient.save();
  await adviceRequest.populate('patient', ADVICE_PATIENT_SELECT);

  res.status(201).json({ success: true, advice: formatAdvice(adviceRequest) });
});

const listPatientAdvice = asyncHandler(async (req, res) => {
  // Only the access-check fields are needed here — not the patient's whole record.
  const patient = await Patient.findById(req.params.patientId)
    .select('assignedDoctor assignedPsychologist approvalStatus')
    .lean();
  if (!patient) {
    return res.status(404).json({ success: false, message: 'Patient not found' });
  }
  // Every PCC may read the advice of any approved patient (only the assigned one raises queries).
  const pccReads = req.user.role === ROLES.ASSISTANT_DOCTOR && (patient.approvalStatus || 'approved') === 'approved';
  if (!pccReads && !canAccessPatient(req.user, patient)) {
    return res.status(403).json({ success: false, message: 'This patient is not assigned to you' });
  }

  const query = { patient: patient._id };
  const stageNumber = Number(req.query.stage);
  if (Number.isInteger(stageNumber) && stageNumber >= 1 && stageNumber <= 6) {
    query.stage = stageNumber;
  }
  if ([ROLES.ASSISTANT_DOCTOR, ROLES.PSYCHOLOGIST].includes(req.user.role)) {
    query.requestedBy = req.user._id;
  }

  await require('../utils/queryRef').ensureQueryRefs();
  const rows = await AdviceRequest.find(query)
    .populate('patient', ADVICE_PATIENT_SELECT)
    .sort({ createdAt: -1 })
    .limit(50)
    .lean();

  res.status(200).json({ success: true, rows: await withFollowUps(rows, req.user) });
});

const listAdviceRequests = asyncHandler(async (req, res) => {
  if (!canAnswerAdvice(req.user)) {
    return res.status(403).json({ success: false, message: 'Only Doctor or Admin can view advice requests' });
  }

  const rows = await AdviceRequest.find({ status: 'requested' })
    .populate('patient', ADVICE_PATIENT_SELECT)
    .sort({ isUrgent: -1, lastAlarmAt: -1, createdAt: -1 })
    .limit(200);

  await AdviceRequest.updateMany(
    { _id: { $in: rows.filter((row) => !row.doctorReadAt).map((row) => row._id) } },
    { $set: { doctorReadAt: new Date() } }
  );

  res.status(200).json({ success: true, rows: rows.map(formatAdvice) });
});

const listAdviceGiven = asyncHandler(async (req, res) => {
  if (!canAnswerAdvice(req.user)) {
    return res.status(403).json({ success: false, message: 'Only Doctor or Admin can view advice records' });
  }

  const rows = await AdviceRequest.find({ status: 'advice_given' })
    .populate('patient', ADVICE_PATIENT_SELECT)
    .sort({ adviceGivenAt: -1, updatedAt: -1 })
    .limit(200);

  // With their Query Follow-ups: where each query stands is the same as the PCC sees it.
  res.status(200).json({ success: true, rows: await withFollowUps(rows) });
});

const getUnreadAdviceCount = asyncHandler(async (req, res) => {
  if (!canAnswerAdvice(req.user)) {
    return res.status(200).json({ success: true, count: 0 });
  }

  const count = await AdviceRequest.countDocuments({ status: 'requested', doctorReadAt: null });
  const urgentCount = await AdviceRequest.countDocuments({ status: 'requested', isUrgent: true });
  const latestUrgent = await AdviceRequest.findOne({ status: 'requested', isUrgent: true })
    .populate('patient', ADVICE_PATIENT_SELECT)
    .sort({ createdAt: -1 });
  res.status(200).json({
    success: true,
    count,
    urgentCount,
    latestUrgent: latestUrgent ? formatAdvice(latestUrgent) : null,
  });
});

const respondToAdviceRequest = asyncHandler(async (req, res) => {
  if (!canAnswerAdvice(req.user)) {
    await discardUpload(req);
    return res.status(403).json({ success: false, message: 'Only Doctor or Admin can give advice' });
  }

  const { advice } = req.body;
  // Written advice, a voice recording, or both.
  if (!String(advice || '').trim() && !req.file) {
    return res.status(400).json({ success: false, message: 'Write the advice or record it' });
  }

  const entry = await AdviceRequest.findById(req.params.id);
  if (!entry) {
    await discardUpload(req);
    return res.status(404).json({ success: false, message: 'Advice request not found' });
  }

  if (entry.status === 'advice_given') {
    await discardUpload(req);
    return res.status(400).json({ success: false, message: 'This query is already answered' });
  }
  entry.status = 'advice_given';
  entry.advice = String(advice || '').trim();
  await applyVoice(entry, req);
  entry.adviceGivenAt = new Date();
  entry.adviceGivenBy = req.user._id;
  entry.adviceGivenByName = req.user.name;
  entry.doctorReadAt = entry.doctorReadAt || new Date();
  track(entry, req.user, 'Doctor answered', [entry.advice ? 'Written' : '', entry.adviceVoice?.url ? 'Voice recording' : ''].filter(Boolean).join(' + '));
  await entry.save();
  notify(req, entry);

  const patient = await Patient.findById(entry.patient);
  if (patient) {
    addPatientActivity(patient, req.user, `Doctor advice given for Phase ${entry.stage || '-'}`, adviceSummary(entry));
    await patient.save();
  }

  await entry.populate('patient', ADVICE_PATIENT_SELECT);
  res.status(200).json({ success: true, advice: formatAdvice(entry) });
});

const updateAdviceRequest = keepingImages(async (req, res) => {
  if (!canRequestAdvice(req.user)) {
    return res.status(403).json({ success: false, message: 'You do not have permission to edit advice requests' });
  }

  const { query } = req.body;
  const isUrgent = req.body.isUrgent === undefined ? undefined : flag(req.body.isUrgent);
  if (!String(query || '').trim()) {
    return res.status(400).json({ success: false, message: 'Query is required' });
  }

  const entry = await AdviceRequest.findById(req.params.id);
  if (!entry) {
    return res.status(404).json({ success: false, message: 'Advice request not found' });
  }
  if (entry.status !== 'requested') {
    return res.status(400).json({ success: false, message: 'Request cannot be edited after doctor advice is given' });
  }
  if (!isAdminLike(req.user) && String(entry.requestedBy) !== String(req.user._id)) {
    return res.status(403).json({ success: false, message: 'You can only edit your own advice request' });
  }

  const patient = await Patient.findById(entry.patient);
  if (!patient) {
    return res.status(404).json({ success: false, message: 'Patient not found' });
  }
  if (!canAccessPatient(req.user, patient)) {
    return res.status(403).json({ success: false, message: 'This patient is not assigned to you' });
  }

  // Photos: the saved ones the PCC took off go, the new ones are added; never more than the limit on one question.
  const takeOff = idList(req.body.removeImages);
  const saved = entry.queryImages || [];
  const removed = saved.filter((image) => takeOff.includes(String(image._id)));
  const kept = saved.filter((image) => !takeOff.includes(String(image._id)));
  const added = sentImages(req).map((file) => imageOf(file, req.user, new Date()));
  if (kept.length + added.length > QUERY_IMAGE_LIMIT) {
    return res.status(400).json({ success: false, message: `A question can have up to ${QUERY_IMAGE_LIMIT} images` });
  }

  entry.query = String(query).trim();
  if (isUrgent !== undefined) entry.isUrgent = isUrgent;
  if (removed.length || added.length) entry.queryImages = [...kept.map(plain), ...added];
  const imageChange = [added.length ? `${added.length} image${added.length === 1 ? '' : 's'} added` : '', removed.length ? `${removed.length} image${removed.length === 1 ? '' : 's'} removed` : ''].filter(Boolean).join(', ');
  track(entry, req.user, 'Query edited', withNote(entry.query.slice(0, 950), imageChange ? `[${imageChange}]` : ''));
  await entry.save();
  await Promise.all(removed.map((image) => dropImage(image.url)));
  notify(req, entry);

  addPatientActivity(
    patient,
    req.user,
    entry.isUrgent ? `Urgent advice request edited for Phase ${entry.stage || '-'}` : `Advice request edited for Phase ${entry.stage || '-'}`,
    entry.query
  );
  await patient.save();

  await entry.populate('patient', ADVICE_PATIENT_SELECT);
  res.status(200).json({ success: true, advice: formatAdvice(entry) });
});

const updateAdviceAnswer = asyncHandler(async (req, res) => {
  if (!canAnswerAdvice(req.user)) {
    return res.status(403).json({ success: false, message: 'Only Doctor or Admin can edit advice' });
  }

  const { advice } = req.body;
  const entry = await AdviceRequest.findById(req.params.id);
  if (!entry) {
    await discardUpload(req);
    return res.status(404).json({ success: false, message: 'Advice request not found' });
  }
  const keepsVoice = req.file || (entry.adviceVoice?.url && !(req.body.removeVoice === 'true' || req.body.removeVoice === true));
  if (!String(advice || '').trim() && !keepsVoice) {
    await discardUpload(req);
    return res.status(400).json({ success: false, message: 'Write the advice or record it' });
  }
  if (entry.status !== 'advice_given') {
    return res.status(400).json({ success: false, message: 'Advice has not been given yet' });
  }
  if (!isAdminLike(req.user) && String(entry.adviceGivenBy || '') !== String(req.user._id)) {
    return res.status(403).json({ success: false, message: 'You can only edit advice given by you' });
  }

  entry.advice = String(advice || '').trim();
  await applyVoice(entry, req);
  track(entry, req.user, 'Doctor edited the answer', entry.sentToPatientAt ? 'after it was sent to the patient' : '');
  await entry.save();
  notify(req, entry);

  const patient = await Patient.findById(entry.patient);
  if (patient) {
    addPatientActivity(patient, req.user, `Doctor advice edited for Phase ${entry.stage || '-'}`, adviceSummary(entry));
    await patient.save();
  }

  await entry.populate('patient', ADVICE_PATIENT_SELECT);
  res.status(200).json({ success: true, advice: formatAdvice(entry) });
});

// ---- The PCC's side: send the answer, solve, ask again, ring the doctor (the follow-up is a Query Follow-up) ----

// The PCC who raised it, the PCC the patient is assigned to, or the admin / manager.
// The queries as the Patient Queries page shows them: each with its Query Follow-ups (QF), and (with `user`) whether
// that user works on it (canAct: the PCC who raised it, the patient's PCC, or the Admin / Manager).
const withFollowUps = async (rows, user = null) => {
  const map = await followUpsOfQueries(rows.map((r) => r._id));
  return rows.map((r) => ({
    ...formatAdvice(r, map.get(String(r._id)) || []),
    ...(user ? { canAct: canRequestAdvice(user) && (isAdminLike(user) || String(r.requestedBy) === String(user._id) || (user.role === ROLES.ASSISTANT_DOCTOR && Boolean(r.patient?.assignedDoctor) && canAccessPatient(user, r.patient))) } : {}),
  }));
};

const canWorkOn = (user, entry, patient) => isAdminLike(user)
  || String(entry.requestedBy) === String(user._id)
  || (user.role === ROLES.ASSISTANT_DOCTOR && canAccessPatient(user, patient));

const loadForPcc = async (req) => {
  if (!canRequestAdvice(req.user)) fail('Only the PCC or the admin works on patient queries', 403);
  const entry = await AdviceRequest.findById(req.params.id);
  if (!entry) fail('Query not found', 404);
  const patient = await Patient.findById(entry.patient);
  if (!patient) fail('Patient not found', 404);
  if (!canWorkOn(req.user, entry, patient)) fail('This query belongs to another PCC', 403);
  return { entry, patient };
};

const saveAndSend = async (req, res, entry, patient, activity, details = '') => {
  await entry.save();
  if (activity) {
    addPatientActivity(patient, req.user, `${activity} (Phase ${entry.stage || '-'})`, details);
    await patient.save();
  }
  notify(req, entry);
  await entry.populate('patient', ADVICE_PATIENT_SELECT);
  res.status(200).json({ success: true, advice: (await withFollowUps([entry], req.user))[0] });
};

// A query with a Query Follow-up still to do is not closed over it: that call is done (or closed) first.
const noOpenFollowUp = async (entry) => {
  const qf = await openFollowUpOf(entry._id);
  if (qf) fail(`Complete or close its query follow-up ${qf.code} first`);
};

// @route POST /api/advice/:id/sent   { via: whatsapp|call|in_person|other, note, solve }
// The PCC sent the doctor's answer to the patient. With `solve` the query is closed with it (no call is needed).
// Otherwise it waits under "Sent to patient": the PCC marks it solved, or makes a Query Follow-up from the card.
const markSentToPatient = asyncHandler(async (req, res) => {
  const { entry, patient } = await loadForPcc(req);
  if (entry.resolvedAt) fail('This query is already solved');
  if (entry.status !== 'advice_given') fail('The doctor has not answered yet');
  if (entry.sentToPatientAt) fail('Already marked as sent to the patient');
  const via = String(req.body?.via || '');
  if (!SENT_VIA.includes(via)) fail('Select how the answer was sent to the patient');
  const solveNow = flag(req.body?.solve);
  if (solveNow) await noOpenFollowUp(entry);
  const now = new Date();
  const note = clean(req.body?.note, 1000);
  const how = `${SENT_VIA_LABEL[via]}${note ? ` - ${note}` : ''}`;
  Object.assign(entry, { sentToPatientAt: now, sentToPatientBy: req.user._id, sentToPatientByName: req.user.name, sentVia: via, sentNote: note, nextFollowUpAt: null });
  track(entry, req.user, 'Sent to the patient', how);
  if (solveNow) solveQuery(entry, req.user, '', now, 'Closed with the answer: no follow-up needed');
  await saveAndSend(req, res, entry, patient, solveNow ? "Doctor's answer sent to the patient and the query solved" : "Doctor's answer sent to the patient", how);
});

// @route POST /api/advice/:id/resolve   { note }
// Closes the query: once the answer is with the patient and no Query Follow-up of it is still to do.
const resolveQuery = asyncHandler(async (req, res) => {
  const { entry, patient } = await loadForPcc(req);
  if (entry.resolvedAt) fail('This query is already solved');
  if (entry.status !== 'advice_given') fail('The doctor has not answered yet');
  if (!entry.sentToPatientAt) fail("Send the doctor's answer to the patient first");
  await noOpenFollowUp(entry);
  const note = clean(req.body?.note, 1000);
  solveQuery(entry, req.user, note, new Date());
  await saveAndSend(req, res, entry, patient, 'Patient query solved', note);
});

// @route POST /api/advice/:id/ask-again   { query, isUrgent }
// The patient is not satisfied (or has more to ask): the same query goes back to the doctor with the new question;
// the earlier question, answer, sending and follow-ups are kept in rounds.
const askDoctorAgain = keepingImages(async (req, res) => {
  const { entry, patient } = await loadForPcc(req);
  if (entry.resolvedAt) fail('This query is already solved');
  if (entry.status !== 'advice_given') fail('The doctor has not answered the current question yet');
  const query = clean(req.body?.query, 4000);
  if (!query) fail('Write what to ask the doctor');
  const now = new Date();
  const images = sentImages(req).map((file) => imageOf(file, req.user, now));
  entry.rounds.push({
    query: entry.query, queryImages: (entry.queryImages || []).map(plain), askedAt: entry.askedAt || entry.createdAt, askedByName: entry.requestedByName, isUrgent: entry.isUrgent,
    advice: entry.advice, adviceVoice: plain(entry.adviceVoice), adviceGivenAt: entry.adviceGivenAt, adviceGivenByName: entry.adviceGivenByName,
    sentToPatientAt: entry.sentToPatientAt, sentToPatientByName: entry.sentToPatientByName, sentVia: entry.sentVia, sentNote: entry.sentNote,
    followUps: entry.followUps.map(plain),
  });
  Object.assign(entry, {
    query, queryImages: images, askedAt: now, isUrgent: req.body?.isUrgent === true || req.body?.isUrgent === 'true', status: 'requested', doctorReadAt: null,
    advice: '', adviceVoice: undefined, adviceGivenAt: null, adviceGivenBy: null, adviceGivenByName: '',
    sentToPatientAt: null, sentToPatientBy: null, sentToPatientByName: '', sentVia: '', sentNote: '', followUps: [], nextFollowUpAt: null, alarms: [], lastAlarmAt: null,
  });
  track(entry, req.user, entry.isUrgent ? 'Asked the doctor again (emergency)' : 'Asked the doctor again', withNote(query.slice(0, 950), imagesNote(images.length)));
  await saveAndSend(req, res, entry, patient, 'Doctor asked again about the patient query', withNote(query, imagesNote(images.length)));
});

// @route POST /api/advice/:id/alarm   { note }   The doctor has not answered: the PCC rings the doctor's alarm.
const ringDoctorAlarm = asyncHandler(async (req, res) => {
  const { entry, patient } = await loadForPcc(req);
  if (entry.resolvedAt || entry.status !== 'requested') fail('The doctor has already answered this query');
  const now = new Date();
  if (entry.lastAlarmAt && now - new Date(entry.lastAlarmAt) < 60 * 1000) fail('The alarm was rung less than a minute ago');
  const note = clean(req.body?.note, 300);
  entry.alarms.push({ at: now, note, byName: req.user.name, byRole: req.user.role });
  entry.lastAlarmAt = now;
  track(entry, req.user, "Rang the doctor's alarm", note);
  notify(req, entry, 'advice:alarm');
  await saveAndSend(req, res, entry, patient, "Doctor's alarm rung for a patient query", note);
});

// @route GET /api/advice/doctor-alarms   Queries a PCC rang the alarm for that the doctor has not answered.
const doctorAdviceAlarms = asyncHandler(async (req, res) => {
  if (!canAnswerAdvice(req.user)) return res.json({ success: true, alarms: [] });
  const rows = await AdviceRequest.find({ status: 'requested', resolvedAt: null, lastAlarmAt: { $ne: null } })
    .populate('patient', QUERY_PATIENT_SELECT).sort({ lastAlarmAt: -1 }).limit(50).lean();
  res.json({
    success: true,
    alarms: rows.map((r) => {
      const last = (r.alarms || [])[r.alarms.length - 1] || {};
      return { id: String(r._id), patientId: String(r.patient?._id || r.patient), patientName: r.patient?.patientName || '', patientCode: r.patient?.patientCode || '', stage: r.stage, query: String(r.query || '').slice(0, 160), isUrgent: Boolean(r.isUrgent), rings: (r.alarms || []).length, lastAlarmAt: iso(r.lastAlarmAt), lastAlarmBy: last.byName || '', lastNote: last.note || '', waitingSince: iso(r.askedAt || r.createdAt) };
    }),
  });
});

// @route GET /api/advice/queries?view=open|solved   The PCC's patient queries (the admin / manager: everyone's).
// ?ref=Q-000123: that one query, whatever its status (anyone who works on queries can look one up by its ID; only its
// PCC / the Admin act on it - canAct).
const listPatientQueries = asyncHandler(async (req, res) => {
  if (!canRequestAdvice(req.user)) fail('Only the PCC or the admin sees patient queries', 403);
  await require('../utils/queryRef').ensureQueryRefs();
  if (req.query.ref !== undefined) {
    const ref = require('../utils/queryRef').parseRef(req.query.ref);
    if (!ref) fail('Enter a Query ID like Q-000123');
    const rows = await AdviceRequest.find({ ref }).populate('patient', QUERY_PATIENT_SELECT).limit(1).lean();
    return res.json({ success: true, rows: await withFollowUps(rows, req.user) });
  }
  const solved = req.query.view === 'solved';
  const filter = solved ? { resolvedAt: { $ne: null } } : { resolvedAt: null };
  // A PCC: the queries they raised and every query of their own patients (raised by the Admin too).
  if (!isAdminLike(req.user)) {
    const mine = req.user.role === ROLES.ASSISTANT_DOCTOR ? await Patient.find({ assignedDoctor: req.user._id }).distinct('_id') : [];
    filter.$or = [{ requestedBy: req.user._id }, ...(mine.length ? [{ patient: { $in: mine } }] : [])];
  }
  // With the open ones: how many are solved (only the number, so the Solved tab shows it before its list is opened).
  const [rows, solvedCount] = await Promise.all([
    AdviceRequest.find(filter).populate('patient', QUERY_PATIENT_SELECT).sort(solved ? { resolvedAt: -1 } : { updatedAt: -1 }).limit(solved ? 200 : 400).lean(),
    AdviceRequest.countDocuments({ ...filter, resolvedAt: { $ne: null } }),
  ]);
  res.json({ success: true, rows: await withFollowUps(rows, req.user), solvedCount });
});

// Open work of the PCC (My Day, sidebar count): answers to send, and queries whose answer is with the patient that are
// neither closed nor have a Query Follow-up still to do. (An open Query Follow-up is work of the Care Schedule.)
const pccQueryWork = async (user) => {
  const filter = { resolvedAt: null, status: 'advice_given' };
  if (!isAdminLike(user)) filter.requestedBy = user._id;
  const rows = await AdviceRequest.find(filter).select('patient stage query adviceGivenAt sentToPatientAt').populate('patient', 'patientName patientCode').lean();
  const qfs = await followUpsOfQueries(rows.filter((r) => r.sentToPatientAt).map((r) => r._id));
  const out = [];
  for (const r of rows) {
    const base = { id: String(r._id), patientId: String(r.patient?._id || r.patient), patientName: r.patient?.patientName || 'Patient', patientCode: r.patient?.patientCode || '', stage: r.stage, query: String(r.query || '').slice(0, 80) };
    if (!r.sentToPatientAt) out.push({ ...base, what: 'Doctor answered - send it to the patient', due: r.adviceGivenAt });
    else if (!(qfs.get(String(r._id)) || []).some(isOpenQf)) out.push({ ...base, what: 'Sent to the patient - mark it solved or make a query follow-up', due: r.sentToPatientAt });
  }
  return out;
};

module.exports = {
  withFollowUps,
  ADVICE_PATIENT_SELECT,
  markSentToPatient,
  resolveQuery,
  askDoctorAgain,
  ringDoctorAlarm,
  doctorAdviceAlarms,
  listPatientQueries,
  pccQueryWork,
  createAdviceRequest,
  listPatientAdvice,
  listAdviceRequests,
  listAdviceGiven,
  getUnreadAdviceCount,
  respondToAdviceRequest,
  updateAdviceRequest,
  updateAdviceAnswer,
};
