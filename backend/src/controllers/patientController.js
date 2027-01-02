const mongoose = require('mongoose');
const { PATIENT_TAGS, TAG_EDIT_ROLES, canEditTag, paymentWaived, KNOWN_PERSON_TAG } = require('../constants/patientTags');
const Patient = require('../models/Patient');
const { cached } = require('../utils/readCache');
const { parseUtrEntries, resolveUtrs } = require('../utils/utrEntries');
const User = require('../models/User');
const CallLog = require('../models/CallLog');
const RecordRoom = require('../models/RecordRoom');
const AppointmentManagementEntry = require('../models/AppointmentManagementEntry');
const { recordRoomConditions, looseSource } = require('../utils/recordRoomMatch');
const { RECEPTION_IDS } = require('../utils/receptionFlow');
const { PROFILE_FIELDS, profileOf, cleanProfileValue } = require('../utils/patientProfile');
const { PATIENT_EXPORT_FIELDS, patientsCsv, patientsCsvFileName } = require('../utils/patientExport');
const { describePoPaper } = require('../utils/purchaseOrderRecord');
const { supplyLabel, AGE_BANDS } = require('../constants/supplyPlans');
const { parseCallTimestamp } = require('../utils/callTimestamp');
const AdviceRequest = require('../models/AdviceRequest');
const DigitalMarketingReview = require('../models/DigitalMarketingReview');
const BankAccount = require('../models/BankAccount');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { asyncHandler } = require('../middleware/errorHandler');
const { writeTextPdf, writeImagesPdf } = require('../utils/simplePdf');
const { compressFollowUpVideo } = require('../utils/followUpVideo');
const { ALL_CATEGORIES, CATEGORY_LABELS } = require('../constants/patientCategories');
const {
  STAGES,
  STAGE_LABELS,
  STAGE_STATUSES,
  ALL_STAGE_STATUSES,
  STAGE_STATUS_LABELS,
} = require('../constants/treatmentStages');
const { PAYMENT_MODES, ALL_PAYMENT_MODES, PAYMENT_MODE_LABELS } = require('../constants/paymentModes');
const { ROLES, PATIENT_PCC_CHANGE_ROLES, isAdminLike } = require('../constants/roles');
const { ALL_SCHEDULE_STATUSES, DISPLAY_STATUS_LABELS, getDisplayStatus } = require('../constants/scheduleStatuses');

const MEDICINE_STATUSES = {
  NOT_REQUESTED: 'not_requested',
  REQUESTED: 'requested',
  IN_PROCESS: 'in_process',
  MADE: 'made',
  SENT_TO_COURIER: 'sent_to_courier',
  CANCELLED: 'cancelled',
};

const MEDICINE_STATUS_LABELS = {
  [MEDICINE_STATUSES.NOT_REQUESTED]: 'Not Requested',
  [MEDICINE_STATUSES.REQUESTED]: 'Medicine Request Sent',
  [MEDICINE_STATUSES.IN_PROCESS]: 'Medicine Preparation In Process',
  [MEDICINE_STATUSES.MADE]: 'Medicine Done',
  [MEDICINE_STATUSES.SENT_TO_COURIER]: 'Sent To Courier',
  [MEDICINE_STATUSES.CANCELLED]: 'Cancelled',
};

const ACTIVE_MEDICINE_STATUSES = Object.values(MEDICINE_STATUSES);
const MEDICINE_LOCKED_STATUSES = [MEDICINE_STATUSES.MADE, MEDICINE_STATUSES.SENT_TO_COURIER];

const COURIER_STATUSES = {
  PENDING: 'pending',
  DISPATCHED: 'dispatched',
  DELIVERED: 'delivered',
  CANCELLED: 'cancelled',
};

const COURIER_STATUS_LABELS = {
  [COURIER_STATUSES.PENDING]: 'Courier Pending',
  [COURIER_STATUSES.DISPATCHED]: 'Courier Dispatched',
  [COURIER_STATUSES.DELIVERED]: 'Delivered',
  [COURIER_STATUSES.CANCELLED]: 'Cancelled',
};

const emptyCourier = () => ({
  status: COURIER_STATUSES.PENDING,
  receiverName: '',
  receiverPhone: '',
  address: '',
  courierPartner: '',
  deliveryMode: 'courier',
  selfPickupByName: '',
  trackingNumber: '',
  packageImageUrl: null,
  packageImageFileName: '',
  packageImages: [],
  paymentPaidBy: 'clinic',
  paymentAmount: 0,
  paymentMode: '',
  notes: '',
  dispatchedAt: null,
  dispatchedByName: '',
  deliveredAt: null,
  deliveredByName: '',
  cancelledAt: null,
  cancelledByName: '',
  cancelReason: '',
  receivedByName: '',
  deliveryProofUrl: null,
  deliveryProofFileName: '',
  deliveryProofImages: [],
});

const emptyMedicineRequest = () => ({
  status: MEDICINE_STATUSES.NOT_REQUESTED,
  medicines: '',
  notes: '',
  prescriptionUrl: null,
  prescriptionFileName: '',
  prescriptionFiles: [],
  requestedAt: null,
  requestedByName: '',
  inProcessAt: null,
  inProcessByName: '',
  readyByDate: null,
  readyBySetByName: '',
  readyBySetAt: null,
  madeAt: null,
  madeByName: '',
  medicineImageUrl: null,
  medicineImageFileName: '',
  medicineImages: [],
  packagedByName: '',
  chitsWrittenByName: '',
  lastMedicineCheckedByName: '',
  packagingDetailsFilledByName: '',
  packagingDetailsFilledAt: null,
  sentToCourierAt: null,
  sentToCourierByName: '',
  cancelledAt: null,
  cancelledByName: '',
  cancelReason: '',
  courier: emptyCourier(),
});
// Assistant Doctor and Psychologist can only see/edit patients assigned to them,
// and only once the patient has cleared accounts approval (see approvalStatus on the model).
// Works whether assignment fields are raw ObjectIds or populated into {_id, name}.
const canAccessPatient = (user, patient) => {
  if (user.role !== ROLES.ASSISTANT_DOCTOR && user.role !== ROLES.PSYCHOLOGIST) return true;
  if ((patient.approvalStatus || 'approved') !== 'approved') return false;
  if (patient.isActive === false) return false;
  const assignment = user.role === ROLES.ASSISTANT_DOCTOR ? patient.assignedDoctor : patient.assignedPsychologist;
  if (!assignment) return false;
  const assignedId = assignment._id || assignment;
  return String(assignedId) === String(user._id);
};

// Every PCC may read any approved patient (e.g. to cover one follow-up of a colleague's patient); only the assigned PCC
// changes anything (canAccessPatient). Other roles: the same as canAccessPatient.
const canViewPatient = (user, patient) => {
  if (user.role === ROLES.ASSISTANT_DOCTOR) return (patient.approvalStatus || 'approved') === 'approved';
  return canAccessPatient(user, patient);
};
const readOnlyFor = (user, patient) => user?.role === ROLES.ASSISTANT_DOCTOR && !canAccessPatient(user, patient);

const canReviewPatientApproval = (user) => [ROLES.ADMIN, ROLES.MANAGER, ROLES.DOCTOR, ROLES.IN_TRANSIT].includes(user?.role);
const { paymentSummary: transitPaymentSummary, isInTransit, beginSupplyRound, ensureSupplyRound } = require('../utils/transitFlow');
// The next supply of a phase on the Care Schedule reached the patient: the screen is told that the PCC now fills its
// medicine start date (nothing is dated here). Never blocks the save itself.
const continueDeliveryPlan = async (patient, stageEntry) => {
  try {
    if (!stageEntry.carePlan?.parts?.length) return null;
    const due = require('../utils/transitFlow').pendingStart(stageEntry);
    return due ? { status: 'start_needed', notice: `Medicine received${due.poNumber ? ` (${due.poNumber})` : ''}: the PCC now fills its medicine start date on Medicine Explanations, and the follow-ups go on from that day.` } : null;
  } catch (error) { console.error(`Next supply notice not made: ${error.message}`); return null; }
};
const { paymentForRequest, paymentsOfPo, poPaymentSummary, linkPaymentToPo } = require('../utils/poPayment');
const canTogglePatientActive = (user) => [ROLES.ADMIN, ROLES.MANAGER, ROLES.DOCTOR, ROLES.POST_COUNSELOR].includes(user?.role);
const isApprovedPayment = (payment = {}) => (payment.approvalStatus || 'approved') === 'approved';
const paidRefundAmount = (payment = {}) => (payment.refunds || [])
  .filter((refund) => ['paid', 'settled'].includes(refund.status))
  .reduce((sum, refund) => sum + Number(refund.amount || 0), 0);
const netPaymentAmount = (payment = {}) => isApprovedPayment(payment)
  ? Number(payment.amount || 0) - paidRefundAmount(payment) : 0;

const formatAssignedUser = (assignedUser) => {
  if (!assignedUser) return null;
  if (typeof assignedUser === 'object' && assignedUser.name) {
    return { id: assignedUser._id, name: assignedUser.name };
  }
  return { id: assignedUser, name: null };
};

const populateAssignments = async (patient) => {
  await patient.populate('assignedDoctor', 'name');
  await patient.populate('assignedPsychologist', 'name');
  await patient.populate('stages.postCounselor', 'name');
};

const addActivity = (patient, user, action, details = '') => {
  patient.activityLog.push({
    action,
    details,
    actorName: user?.name || 'System',
    actorRole: user?.role || '',
  });
};

const filesFromRequest = (req) => req.files || (req.file ? [req.file] : []);
const toFileItems = (files, folder) =>
  files.map((file) => ({
    url: `/uploads/${folder}/${file.filename}`,
    fileName: file.originalname,
  }));
const mergeFileItems = (existing = [], items = []) => [...(existing || []), ...items];
const withLegacyFile = (files = [], url, fileName) => {
  const list = [...(files || [])];
  if (url && !list.some((file) => file.url === url)) {
    list.unshift({ url, fileName: fileName || 'View file' });
  }
  return list;
};

const sameValue = (left, right) => String(left ?? '') === String(right ?? '');

const { resolveSplit, splitText, bankAmountOf, modeLabelOf } = require('../utils/splitPayment');
const { readCardMode, resolveCardCharge, chargeText } = require('../utils/cardCharge');
// A split payment's online / card parts go to the bank chosen for it.
const resolvePayToBank = async (paymentMode, bankId) => {
  if (![PAYMENT_MODES.ONLINE, PAYMENT_MODES.SPLIT].includes(paymentMode)) return { payToBank: null, payToBankName: '' };
  const normalizedBankId = String(bankId || '').trim();
  if (!normalizedBankId) return { payToBank: null, payToBankName: '' };
  const bank = await BankAccount.findOne({ _id: normalizedBankId, isActive: true }).lean();
  if (!bank) {
    const error = new Error('Select a valid active bank');
    error.statusCode = 400;
    throw error;
  }
  return { payToBank: bank._id, payToBankName: bank.displayName || bank.name };
};

const { cleanAge, phaseAge, setPhaseAge, freezePhaseAges } = require('../utils/phaseAge');
const { fixedReadyDate, canOverrideFixed, medicineDelays, dispatchDelayInput } = require('../utils/medicineDelay');
const { OUTCOMES: SCHEDULE_OUTCOMES, OUTCOME_LABELS: SCHEDULE_OUTCOME_LABELS, monthKeyOf } = require('../utils/patientImprovement');
const { syncImprovementToMarketing } = require('./digitalMarketingController');

const deliveryMark = (e) => {
  const d = e.delivery;
  const state = require('../utils/treatmentDelivery').stateOf(e);
  return {
    key: d.key, title: d.title || '', template: d.template || '', auto: Boolean(d.auto), role: d.role || 'pcc', mode: d.mode || '', duration: d.duration || 0,
    state, stateLabel: require('../utils/treatmentDelivery').STATE_LABELS[state],
    confirmedAt: d.confirmedAt || null, missedAt: d.missedAt || null, missReason: d.missReason || '',
  };
};

const formatScheduleEntry = (e) => {
  const displayStatus = getDisplayStatus(e);
  return {
    id: e._id,
    dateTime: e.dateTime,
    status: e.status,
    followUpType: e.followUpType || 'normal',
    displayStatus,
    displayStatusLabel: DISPLAY_STATUS_LABELS[displayStatus],
    notes: e.notes,
    createdByName: e.createdByName,
    completedAt: e.completedAt || null,
    completedByName: e.completedByName || '',
    completedByRole: e.completedByRole || '',
    trackerSentAt: e.trackerSentAt || null,
    trackerSentByName: e.trackerSentByName || '',
    videoRequestedAt: e.videoRequestedAt || null,
    videoRequestedByName: e.videoRequestedByName || '',
    videoUrl: e.videoUrl || '',
    videoFileName: e.videoFileName || '',
    videoSize: e.videoSize || 0,
    completionName: e.completionName || '',
    completionDetails: e.completionDetails || '',
    completionFiles: e.completionFiles || [],
    trackerSubmissionUrl: e.trackerSubmissionUrl || '',
    meetRecordingUrl: e.meetRecordingUrl || '',
    completionFormType: e.completionFormType || '',
    completionPdfUrl: e.completionPdfUrl || null,
    completionPdfName: e.completionPdfName || '',
    cancelReason: e.cancelReason || '',
    // Moved to the Care Schedule (utils/careConvert.js): closed here, the new session is on the Care Schedule.
    convertedAt: e.convertedAt || null,
    cancelledAt: e.cancelledAt || null,
    cancelledByName: e.cancelledByName || '',
    outcome: e.outcome || '',
    outcomeNote: e.outcomeNote || '',
    outcomeAt: e.outcomeAt || null,
    outcomeByName: e.outcomeByName || '',
    // A session of the Treatment Delivery plan: its name and where it stands (handled on the Treatment Delivery page).
    ...(e.delivery?.key ? { delivery: deliveryMark(e) } : {}),
    ...(e.followUpType === 'tracker' && e.status === 'sent'
      ? { displayStatusLabel: 'Tracker Sent' }
      : {}),
    ...(e.followUpType === 'video' && e.status === 'sent'
      ? { displayStatusLabel: 'Video Requested' }
      : {}),
  };
};

const isSameUser = (left, right) => {
  if (!left || !right) return false;
  return String(left._id || left) === String(right._id || right);
};

const canSeeScheduleReminder = (user, patient, type) => {
  // The Manager and the Doctor see every patient's.
  if (user.role === ROLES.MANAGER || user.role === ROLES.DOCTOR) return true;
  if (user.role === ROLES.ASSISTANT_DOCTOR) return ['followup', 'family_session'].includes(type) && isSameUser(patient.assignedDoctor, user._id);
  if (user.role === ROLES.PSYCHOLOGIST) return type === 'family_session' && isSameUser(patient.assignedPsychologist, user._id);
  return false;
};

const startOfToday = () => {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  return date;
};

// The typed medicine-connect reminder (Patient Details > Medicine Supply) was retired: its fields are no longer on the
// page, so an old date would remind for ever. The data stays saved.
const isMedicineConnectDue = () => false;

const canSeeMedicineConnectReminder = (user, patient, stage) => {
  if (user.role === ROLES.MANAGER) return true;
  if (user.role === ROLES.ASSISTANT_DOCTOR) return isSameUser(patient.assignedDoctor, user._id);
  if (user.role === ROLES.POST_COUNSELOR) return isSameUser(stage.postCounselor, user._id);
  return false;
};

const canSeeMedicineDeliveryReminder = (user, patient) => {
  if (user.role === ROLES.MANAGER) return true;
  if (user.role === ROLES.ASSISTANT_DOCTOR) return isSameUser(patient.assignedDoctor, user._id);
  if (user.role === ROLES.PSYCHOLOGIST) return isSameUser(patient.assignedPsychologist, user._id);
  return false;
};

const canEditPackageStage = (user) =>
  [ROLES.ADMIN, ROLES.MANAGER, ROLES.DOCTOR, ROLES.IN_TRANSIT, ROLES.POST_COUNSELOR].includes(user?.role);

const canEditPatientRecords = (user) =>
  [ROLES.ADMIN, ROLES.MANAGER, ROLES.DOCTOR, ROLES.IN_TRANSIT, ROLES.POST_COUNSELOR, ROLES.ASSISTANT_DOCTOR, ROLES.PSYCHOLOGIST].includes(user?.role);

const canAddStagePayment = (user) =>
  [ROLES.ADMIN, ROLES.MANAGER, ROLES.DOCTOR, ROLES.IN_TRANSIT, ROLES.POST_COUNSELOR, ROLES.ASSISTANT_DOCTOR, ROLES.PSYCHOLOGIST].includes(user?.role);

const canEditPatientIdentity = (user) =>
  [ROLES.ADMIN, ROLES.MANAGER, ROLES.POST_COUNSELOR, ROLES.ASSISTANT_DOCTOR, ROLES.PSYCHOLOGIST].includes(user?.role);

const assigneeKey = (assignedUser, fallbackName = 'Unassigned') =>
  assignedUser?._id ? String(assignedUser._id) : assignedUser ? String(assignedUser) : fallbackName;

const assigneeName = (assignedUser, fallbackName = 'Unassigned') =>
  assignedUser?.name || fallbackName;

const collectScheduleReminders = (patients, user, { includeUpcoming24 = false } = {}) => {
  const now = new Date();
  const next24 = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const reminders = [];

  patients.forEach((patient) => {
    (patient.stages || []).forEach((stage) => {
      const pushReminder = (entry, type) => {
        if (!canSeeScheduleReminder(user, patient, type)) return;
        const formatted = formatScheduleEntry(entry);
        const entryDate = formatted.dateTime ? new Date(formatted.dateTime) : null;
        const isLate = formatted.displayStatus === 'late';
        const isUpcoming24 =
          includeUpcoming24
          && formatted.displayStatus === 'upcoming'
          && entryDate
          && entryDate >= now
          && entryDate <= next24;
        if (!isLate && !isUpcoming24) return;

        reminders.push({
          ...formatted,
          type,
          reminderKind: isLate ? 'late' : 'next_24_hours',
          typeLabel: formatted.delivery?.title || (type === 'followup'
            ? 'Follow-up'
            : formatted.followUpType === 'sfs' ? 'Short Follow-up' : 'Family Session'),
          patientId: patient._id,
          patientName: patient.patientName,
          patientCode: patient.patientCode || `PT-${String(patient._id).slice(-6).toUpperCase()}`,
          category: patient.category,
          categoryLabel: CATEGORY_LABELS[patient.category],
          stageNumber: stage.number,
          stageLabel: STAGE_LABELS[stage.number],
          assignee: patient.assignedDoctor?.name || 'Unassigned',
        });
      };

      (stage.followUps || []).forEach((entry) => pushReminder(entry, 'followup'));
      (stage.familySessions || []).forEach((entry) => pushReminder(entry, 'family_session'));

      if (isMedicineConnectDue(stage) && canSeeMedicineConnectReminder(user, patient, stage)) {
        reminders.push({
          id: `medicine-connect-${patient._id}-${stage.number}`,
          type: 'medicine_connect',
          reminderKind: 'late',
          typeLabel: 'Medicine Connect',
          dateTime: stage.medicineNextConnectDate,
          notes: stage.medicineNextConnectNote || '',
          patientId: patient._id,
          patientName: patient.patientName,
          patientCode: patient.patientCode || `PT-${String(patient._id).slice(-6).toUpperCase()}`,
          category: patient.category,
          categoryLabel: CATEGORY_LABELS[patient.category],
          stageNumber: stage.number,
          stageLabel: STAGE_LABELS[stage.number],
          assignee: stage.postCounselor?.name || patient.assignedDoctor?.name || 'Unassigned',
        });
      }

      stageMedicineRequests(stage).forEach((request) => {
        if (stage.transit?.enteredAt || stage.transit?.explanationScheduledAt) return;
        const courier = request.courier || {};
        if (courier.status !== COURIER_STATUSES.DELIVERED || !courier.deliveredAt || !canSeeMedicineDeliveryReminder(user, patient)) return;
        reminders.push({
          id: `medicine-delivery-${patient._id}-${stage.number}-${request.requestId || 'legacy'}`,
          type: 'medicine_delivery',
          reminderKind: 'late',
          typeLabel: 'Medicine Delivered',
          dateTime: courier.deliveredAt,
          notes: 'Please explain the delivered medicines to the patient.',
          patientId: patient._id,
          patientName: patient.patientName,
          patientCode: patient.patientCode || `PT-${String(patient._id).slice(-6).toUpperCase()}`,
          category: patient.category,
          categoryLabel: CATEGORY_LABELS[patient.category],
          stageNumber: stage.number,
          stageLabel: STAGE_LABELS[stage.number],
          assignee: patient.assignedDoctor?.name || patient.assignedPsychologist?.name || 'Unassigned',
          deliveredBy: courier.deliveredByName || '',
        });
      });
    });
  });

  return reminders.sort((a, b) => new Date(a.dateTime) - new Date(b.dateTime));
};

const formatMedicineRequest = (request = {}) => {
  const data = { ...emptyMedicineRequest(), ...(request?.toObject?.() || request || {}) };
  const courier = { ...emptyCourier(), ...(data.courier?.toObject?.() || data.courier || {}) };
  return {
    ...data,
    id: data.requestId || 'legacy',
    prescriptionFiles: withLegacyFile(data.prescriptionFiles, data.prescriptionUrl, data.prescriptionFileName),
    medicineImages: withLegacyFile(data.medicineImages, data.medicineImageUrl, data.medicineImageFileName),
    courier: {
      ...courier,
      packageImages: withLegacyFile(courier.packageImages, courier.packageImageUrl, courier.packageImageFileName),
      deliveryProofImages: withLegacyFile(courier.deliveryProofImages, courier.deliveryProofUrl, courier.deliveryProofFileName),
      statusLabel: COURIER_STATUS_LABELS[courier.status] || courier.status,
    },
    statusLabel: MEDICINE_STATUS_LABELS[data.status] || data.status,
    purchaseOrderId: data.purchaseOrderId ? String(data.purchaseOrderId) : '',
    supplyLabel: supplyLabel(data.supplyPlan, data.supplyPart),
    ageBandLabel: AGE_BANDS[data.ageBand] || '',
  };
};

const parseMaybeJsonValue = (value, fallback) => {
  if (typeof value !== 'string') return value || fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
};

const pickWebhookValue = (source, keys, fallback) => {
  if (!source || typeof source !== 'object') return fallback;
  const normalizedSource = Object.entries(source).reduce((acc, [key, value]) => {
    acc[String(key).toLowerCase().replace(/[^a-z0-9]/g, '')] = value;
    return acc;
  }, {});
  for (const key of keys) {
    if (source[key] !== undefined && source[key] !== null && source[key] !== '') return source[key];
    const normalizedValue = normalizedSource[String(key).toLowerCase().replace(/[^a-z0-9]/g, '')];
    if (normalizedValue !== undefined && normalizedValue !== null && normalizedValue !== '') return normalizedValue;
  }
  return fallback;
};

const getRawCallCreationTime = (callLog) => {
  const payload = parseMaybeJsonValue(callLog.rawPayload, callLog.rawPayload) || {};
  const parsedActions = parseMaybeJsonValue(payload.actions, payload.actions);
  const action = Array.isArray(parsedActions) && parsedActions.length ? parsedActions[0] : { fields: payload };
  const fields = parseMaybeJsonValue(action.fields, action.fields) || action;
  return pickWebhookValue(fields, ['creationTimestamp', 'creation timestamp', 'actionCreationTime', 'action_creation_time', 'createdTime', 'created_time'], null);
};

const getDisplayCallTime = (callLog) => parseCallTimestamp(getRawCallCreationTime(callLog)) || callLog.actionCreationTime;

const formatCallLog = (callLog) => ({
  id: callLog._id,
  patientId: callLog.patient,
  patientName: callLog.patientName,
  phoneNumber: callLog.phoneNumber,
  callType: callLog.callType,
  durationSeconds: callLog.durationSeconds || 0,
  durationText: callLog.durationText || '',
  callAction: callLog.callAction || '',
  actionCreationTime: getDisplayCallTime(callLog),
  savedActionCreationTime: callLog.actionCreationTime,
  recordingUrl: callLog.recordingUrl || '',
  recordingFileUrl: callLog.recordingFileUrl || '',
  recordingFileName: callLog.recordingFileName || '',
  createdAt: callLog.createdAt,
  updatedAt: callLog.updatedAt,
});

// Always returns exactly 6 stage entries (1-6), filling in defaults for any that are
// missing — covers patients created before the stages field existed.
const normalizeStages = (existing = []) => {
  const byNumber = new Map(existing.map((s) => [s.number, s]));
  return STAGES.map((n) => {
    const found = byNumber.get(n);
    return {
      number: n,
      status: found?.status || STAGE_STATUSES.NOT_STARTED,
      date: found?.date ?? null,
      consultationDate: found?.consultationDate ?? null,
      notes: found?.notes || '',
      packageName: found?.packageName || '',
      patientHistoryBy: found?.patientHistoryBy || '',
      purchaseOrder: found?.purchaseOrder || '',
      poPaper: found?.poPaper ?? null,
      totalAmount: found?.totalAmount || 0,
      postCounselor: found?.postCounselor || null,
      medicineMonthsGiven: found?.medicineMonthsGiven || 0,
      medicineExplainDate: found?.medicineExplainDate ?? null,
      medicineSupplyNote: found?.medicineSupplyNote || '',
      medicineNextConnectDate: found?.medicineNextConnectDate ?? null,
      medicineNextConnectNote: found?.medicineNextConnectNote || '',
      medicineTakenDate: found?.medicineTakenDate ?? null,
      medicineFullyGiven: Boolean(found?.medicineFullyGiven),
      medicineConnectDone: Boolean(found?.medicineConnectDone),
      medicineConnectedAt: found?.medicineConnectedAt ?? null,
      medicineConnectedByName: found?.medicineConnectedByName || '',
      payments: found?.payments || [],
      transit: found?.transit?.toObject?.() || found?.transit || {},
      recordFileUrl: found?.recordFileUrl || null,
      recordFileName: found?.recordFileName || '',
      recordFiles: withLegacyFile(found?.recordFiles || [], found?.recordFileUrl, found?.recordFileName),
      recordScanFiles: found?.recordScanFiles || [],
      recordPdfPageCount: found?.recordPdfPageCount || 0,
      recordPdfUpdatedAt: found?.recordPdfUpdatedAt || null,
      medicineRequest: { ...emptyMedicineRequest(), ...(found?.medicineRequest?.toObject?.() || found?.medicineRequest || {}) },
      medicineRequests: found?.medicineRequests || [],
      followUps: found?.followUps || [],
      familySessions: found?.familySessions || [],
      // Treatment Delivery plan of the phase (see models/Patient.js deliverySchema): kept as it is.
      delivery: found?.delivery?.toObject?.() || found?.delivery || undefined,
      // Care Schedule of the phase (supplies and their start dates): kept as it is.
      carePlan: found?.carePlan?.toObject?.() || found?.carePlan || undefined,
    };
  });
};

const shouldShowFollowUps = (user) =>
  !user || ![ROLES.MEDICINE_DEPARTMENT, ROLES.IN_TRANSIT, ROLES.SALES_TEAM].includes(user.role);

const shouldShowFamilySessions = (user) =>
  !user || ![ROLES.MEDICINE_DEPARTMENT, ROLES.IN_TRANSIT, ROLES.SALES_TEAM].includes(user.role);

const cannotSeeScheduleType = (user, fieldKey) =>
  fieldKey === 'followUps' && user.role === ROLES.PSYCHOLOGIST;

const cannotUpdateScheduleType = (user, fieldKey) =>
  fieldKey === 'followUps' && user.role === ROLES.PSYCHOLOGIST;

const formatPatient = (p, user = null, { includeActivity = false } = {}) => ({
  id: p._id,
  // A PCC reading a patient who is not theirs: the page shows everything, read only.
  readOnly: user ? readOnlyFor(user, p) : false,
  patientCode: p.patientCode || `PT-${String(p._id).slice(-6).toUpperCase()}`,
  patientName: p.patientName,
  category: p.category,
  categoryLabel: CATEGORY_LABELS[p.category],
  age: p.age,
  number: p.number,
  guardianName: p.guardianName || null,
  centerName: p.centerName || '',
  centerId: p.centerId || '',
  alternateNumber: p.alternateNumber || null,
  relativeName: p.relativeName || null,
  ...profileOf(p),
  profileFields: PROFILE_FIELDS,
  currentStage: p.currentStage || 1,
  currentStageLabel: STAGE_LABELS[p.currentStage || 1],
  approvalStatus: p.approvalStatus || 'approved',
  approvedByName: p.approvedByName || '',
  approvedAt: p.approvedAt || null,
  canApprove: canReviewPatientApproval(user),
  isActive: p.isActive !== false,
  inactiveReason: p.inactiveReason || '',
  inactivatedByName: p.inactivatedByName || '',
  inactivatedAt: p.inactivatedAt || null,
  reactivatedByName: p.reactivatedByName || '',
  reactivatedAt: p.reactivatedAt || null,
  canToggleActive: canTogglePatientActive(user),
  tags: p.tags || [],
  tagMeta: p.tagMeta || {},
  canEditTags: TAG_EDIT_ROLES.includes(user?.role) && !(user && readOnlyFor(user, p)),
  // The "Known person" tag (payment waived) is the Doctor's / Admin's.
  canTagKnown: canEditTag(KNOWN_PERSON_TAG, user?.role) && !(user && readOnlyFor(user, p)),
  assignedDoctor: formatAssignedUser(p.assignedDoctor),
  assignedPsychologist: formatAssignedUser(p.assignedPsychologist),
  hasDueMedicineConnect: normalizeStages(p.stages).some(isMedicineConnectDue),
  stages: normalizeStages(p.stages).map((s) => {
    const amountPaid = (s.payments || [])
      .filter(isApprovedPayment)
      .reduce((sum, pay) => sum + netPaymentAmount(pay), 0);
    return {
      number: s.number,
      status: s.status,
      statusLabel: STAGE_STATUS_LABELS[s.status],
      date: s.date,
      consultationDate: s.consultationDate,
      notes: s.notes,
      packageName: s.packageName,
      patientHistoryBy: s.patientHistoryBy || (s.number === 1 ? p.patientHistoryBy || '' : ''),
      age: s.age || '',
      purchaseOrder: s.purchaseOrder || '',
      poPaper: describePoPaper(s.poPaper),
      totalAmount: s.totalAmount,
      postCounselor: formatAssignedUser(s.postCounselor),
      medicineMonthsGiven: s.medicineMonthsGiven || 0,
      medicineExplainDate: s.medicineExplainDate,
      medicineSupplyNote: s.medicineSupplyNote || '',
      medicineNextConnectDate: s.medicineNextConnectDate,
      medicineNextConnectNote: s.medicineNextConnectNote || '',
      medicineTakenDate: s.medicineTakenDate,
      medicineFullyGiven: Boolean(s.medicineFullyGiven),
      medicineConnectDone: Boolean(s.medicineConnectDone),
      medicineConnectedAt: s.medicineConnectedAt,
      medicineConnectedByName: s.medicineConnectedByName || '',
      amountPaid,
      remainingAmount: Math.max(s.totalAmount - amountPaid, 0),
      recordFileUrl: s.recordFileUrl || null,
      recordFileName: s.recordFileName || '',
      recordFiles: withLegacyFile(s.recordFiles || [], s.recordFileUrl, s.recordFileName),
      recordScanFiles: s.recordScanFiles || [],
      recordPdfPageCount: s.recordPdfPageCount || 0,
      recordPdfUpdatedAt: s.recordPdfUpdatedAt || null,
      medicineRequest: formatMedicineRequest(s.medicineRequest),
      medicineRequests: stageMedicineRequests(s)
        .map(formatMedicineRequest)
        .sort((a, b) => new Date(b.requestedAt || 0) - new Date(a.requestedAt || 0)),
      // The phase is on the Care Schedule (its follow-ups / family sessions are CareSessions, not the lists below).
      hasCareSchedule: Boolean(s.carePlan?.parts?.length),
      followUps: shouldShowFollowUps(user)
        ? (s.followUps || []).map(formatScheduleEntry).sort((a, b) => new Date(a.dateTime) - new Date(b.dateTime))
        : [],
      familySessions: shouldShowFamilySessions(user)
        ? (s.familySessions || []).map(formatScheduleEntry).sort((a, b) => new Date(a.dateTime) - new Date(b.dateTime))
        : [],
      payments: (s.payments || [])
        .map((pay) => ({
          id: pay._id,
          amount: pay.amount,
          date: pay.date,
          createdAt: pay.createdAt || pay.date,
          updatedAt: pay.updatedAt || pay.createdAt || pay.date,
          paymentMode: pay.paymentMode || PAYMENT_MODES.ONLINE,
          paymentModeLabel: modeLabelOf(pay),
          paidByCard: Boolean(pay.paidByCard),
          cardCharge: Number(pay.cardCharge || 0),
          splits: pay.splits || [],
          payToBank: pay.payToBank || null,
          payToBankName: pay.payToBankName || '',
          utr: pay.utr || '',
          transactionId: pay.transactionId || '',
          utrEntries: pay.utrEntries || [],
          receivedBy: pay.receivedBy || '',
          notes: pay.notes || '',
          screenshotUrl: pay.screenshotUrl || null,
          screenshotFiles: withLegacyFile(pay.screenshotFiles || [], pay.screenshotUrl, 'Payment screenshot'),
          recordedByName: pay.recordedByName || '',
          editedByName: pay.editedByName || '',
          editedAt: pay.editedAt || null,
          approvalStatus: pay.approvalStatus || 'approved',
          approvedByName: pay.approvedByName || '',
          approvedAt: pay.approvedAt || null,
          cancelledByName: pay.cancelledByName || '',
          cancelledAt: pay.cancelledAt || null,
          cancellationReason: pay.cancellationReason || '',
          refundedAmount: paidRefundAmount(pay),
          netAmount: netPaymentAmount(pay),
          refunds: (pay.refunds || []).map((refund) => ({
            id: refund._id,
            amount: refund.amount,
            reason: refund.reason,
            status: refund.status,
            initiatedAt: refund.createdAt,
            initiatedByName: refund.initiatedByName,
            paidAt: refund.paidAt,
            paidByName: refund.paidByName,
            paymentMode: refund.paymentMode,
            referenceNumber: refund.referenceNumber,
            proofFiles: refund.proofFiles || [],
            payoutNote: refund.payoutNote,
            settledByName: refund.settledByName,
            settledAt: refund.settledAt,
          })),
        }))
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)),
    };
  }),
  ...(includeActivity && user?.role !== ROLES.SALES_TEAM
    ? {
        activityLog: (p.activityLog || [])
          .map(formatActivityEntry)
          .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)),
      }
    : {}),
  createdAt: p.createdAt,
});

// The patient list only needs row-level display fields. Keep the full formatter
// for the patient details page, but never serialize payments, records, schedules
// or medicine files when rendering a paginated list.
const formatPatientListItem = (p, user = null) => {
  const currentStage = Number(p.currentStage || 1);
  const currentStageEntry = (p.stages || []).find((stage) => Number(stage.number) === currentStage);
  const countSchedule = (entries = []) => {
    const activeEntries = entries.filter((entry) => entry.status !== 'cancelled');
    const completedEntries = activeEntries.filter((entry) => ['completed', 'done', 'done_late', 'sent'].includes(entry.status));
    return { total: activeEntries.length, completed: completedEntries.length };
  };
  const followUps = countSchedule(shouldShowFollowUps(user) ? currentStageEntry?.followUps : []);
  const familySessions = countSchedule(shouldShowFamilySessions(user) ? currentStageEntry?.familySessions : []);
  return {
    id: p._id,
    patientCode: p.patientCode || `PT-${String(p._id).slice(-6).toUpperCase()}`,
    patientName: p.patientName,
    category: p.category,
    categoryLabel: CATEGORY_LABELS[p.category],
    age: p.age,
    number: p.number,
    guardianName: p.guardianName || null,
    centerName: p.centerName || '',
    centerId: p.centerId || '',
    alternateNumber: p.alternateNumber || null,
    relativeName: p.relativeName || null,
    currentStage,
    currentStageLabel: STAGE_LABELS[currentStage],
    consultationDate: currentStageEntry?.consultationDate || null,
    totalAmount: Number(currentStageEntry?.totalAmount || 0),
    approvalStatus: p.approvalStatus || 'approved',
    canApprove: canReviewPatientApproval(user),
    isActive: p.isActive !== false,
    inactiveReason: p.inactiveReason || '',
    inactivatedByName: p.inactivatedByName || '',
    inactivatedAt: p.inactivatedAt || null,
    canToggleActive: canTogglePatientActive(user),
    hasDueMedicineConnect: Boolean(currentStageEntry && isMedicineConnectDue(currentStageEntry)),
    followUpTotal: followUps.total,
    followUpCompleted: followUps.completed,
    familySessionTotal: familySessions.total,
    familySessionCompleted: familySessions.completed,
    createdAt: p.createdAt,
  };
};

// The All Patients list as a CSV file: every patient the filters match (not one page), with the main and personal
// details (utils/patientExport.js). Reads only those fields.
const sendPatientsCsv = async (res, filter) => {
  const patients = await Patient.find(filter)
    .select(PATIENT_EXPORT_FIELDS)
    .populate('assignedDoctor', 'name')
    .populate('stages.postCounselor', 'name')
    .sort({ createdAt: -1 })
    .lean();
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${patientsCsvFileName()}"`);
  res.status(200).send(patientsCsv(patients));
};

// @desc    List patients received via webhook (search, filter by category, paginated)
// @route   GET /api/patients
// @access  Private/Admin, Doctor, Receptionist, Post Counselor
const getPatients = asyncHandler(async (req, res) => {
  const { search = '', category, stage, receivedDate, consultationDate, amountStatus, status, page = 1, limit = 10 } = req.query;

  const filter = {};

  // Closed/inactive cases stay out of the main list by default; the dedicated
  // Inactive Patients page asks for them explicitly with ?status=inactive.
  filter.isActive = status === 'inactive' ? false : { $ne: false };

  if (category) {
    if (!ALL_CATEGORIES.includes(category)) {
      return res.status(400).json({ success: false, message: 'Invalid category filter' });
    }
    filter.category = category;
  }

  if (stage) {
    const stageNum = parseInt(stage, 10);
    if (!STAGES.includes(stageNum)) {
      return res.status(400).json({ success: false, message: 'Invalid phase filter' });
    }
    filter.currentStage = stageNum;
  }

  if (receivedDate) {
    const dateText = String(receivedDate).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateText)) {
      return res.status(400).json({ success: false, message: 'Invalid received date filter' });
    }
    const start = new Date(`${dateText}T00:00:00.000+05:30`);
    const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
    filter.createdAt = { $gte: start, $lt: end };
  }

  if (consultationDate) {
    // One day ("2026-10-31") or a range, both days included ("2026-10-01..2026-10-31").
    const [fromText, toText = fromText] = String(consultationDate).trim().split('..');
    if (![fromText, toText].every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)) || toText < fromText) {
      return res.status(400).json({ success: false, message: 'Invalid consultation date filter' });
    }
    const start = new Date(`${fromText}T00:00:00.000Z`);
    const end = new Date(new Date(`${toText}T00:00:00.000Z`).getTime() + 24 * 60 * 60 * 1000);
    filter.$expr = {
      $gt: [
        {
          $size: {
            $filter: {
              input: { $ifNull: ['$stages', []] },
              as: 'phase',
              cond: {
                $and: [
                  { $eq: ['$$phase.number', { $ifNull: ['$currentStage', 1] }] },
                  { $gte: ['$$phase.consultationDate', start] },
                  { $lt: ['$$phase.consultationDate', end] },
                ],
              },
            },
          },
        },
        0,
      ],
    };
  }

  if (amountStatus) {
    if (!['missing', 'added'].includes(amountStatus)) {
      return res.status(400).json({ success: false, message: 'Invalid total amount filter' });
    }
    const currentAmount = {
      $let: {
        vars: { phase: { $arrayElemAt: [{ $filter: {
          input: { $ifNull: ['$stages', []] }, as: 'phase',
          cond: { $eq: ['$$phase.number', { $ifNull: ['$currentStage', 1] }] },
        } }, 0] } },
        in: { $ifNull: ['$$phase.totalAmount', 0] },
      },
    };
    const amountCondition = { [amountStatus === 'missing' ? '$lte' : '$gt']: [currentAmount, 0] };
    filter.$expr = filter.$expr ? { $and: [filter.$expr, amountCondition] } : amountCondition;
  }

  if (req.query.center !== undefined && typeof req.query.center !== 'string') {
    return res.status(400).json({ message: 'Invalid center filter' });
  }
  if (req.query.center?.trim()) {
    const center = req.query.center.trim().slice(0, 120).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$and = [...(filter.$and || []), { $or: [
      { centerName: { $regex: center, $options: 'i' } },
      { centerId: { $regex: center, $options: 'i' } },
    ] }];
  }
  if (search) {
    filter.$or = [
      { patientName: { $regex: search, $options: 'i' } },
      { patientCode: { $regex: search, $options: 'i' } },
      { number: { $regex: search, $options: 'i' } },
      { alternateNumber: { $regex: search, $options: 'i' } },
    ];
  }

  // Assistant Doctor and Psychologist only ever see patients assigned to them,
  // and only once accounts has approved the patient (see approvalStatus on the model).
  // Post Counselor has full All Patients access, same as Admin/Doctor/Manager.
  if (req.user.role === ROLES.ASSISTANT_DOCTOR) {
    // Their own patients; every approved patient with ?scope=all (read only for the ones not theirs).
    if (req.query.scope !== 'all') filter.assignedDoctor = req.user._id;
    filter.approvalStatus = { $ne: 'pending' }; // treat missing (pre-existing patients) as approved
  } else if (req.user.role === ROLES.PSYCHOLOGIST) {
    filter.assignedPsychologist = req.user._id;
    filter.approvalStatus = { $ne: 'pending' }; // treat missing (pre-existing patients) as approved
  }

  // Admin (the Super Admin works as one): which PCC each patient is assigned to, how many each has (with the other
  // filters on), and ?pcc=<user id> / ?pcc=none (not assigned) for one PCC's patients (user, 2026-12-17).
  const pccView = req.user.role === ROLES.ADMIN;
  let pccInfo = null;
  if (pccView) {
    const pcc = String(req.query.pcc || '');
    if (pcc && pcc !== 'none' && !mongoose.Types.ObjectId.isValid(pcc)) return res.status(400).json({ success: false, message: 'Invalid PCC filter' });
    if (!res.locals?.patientExport) {
      const [assigned, pccUsers] = await Promise.all([
        Patient.find(filter).select('assignedDoctor').lean(),
        User.find({ role: ROLES.ASSISTANT_DOCTOR }).select('name isActive').lean(),
      ]);
      const counts = new Map();
      assigned.forEach((p) => { const key = p.assignedDoctor ? String(p.assignedDoctor) : 'none'; counts.set(key, (counts.get(key) || 0) + 1); });
      pccInfo = {
        names: new Map(pccUsers.map((u) => [String(u._id), u.name])),
        counts: {
          all: assigned.length,
          none: counts.get('none') || 0,
          // Every active PCC (also with 0), and an inactive one only while patients are still assigned to them.
          pccs: pccUsers.filter((u) => u.isActive !== false || counts.get(String(u._id)))
            .map((u) => ({ id: String(u._id), name: u.name, active: u.isActive !== false, count: counts.get(String(u._id)) || 0 }))
            .sort((a, b) => String(a.name).localeCompare(String(b.name))),
        },
      };
    }
    if (pcc) filter.assignedDoctor = pcc === 'none' ? null : pcc;
  }

  // Download CSV (exportPatients below): the same filters, every page.
  if (res.locals?.patientExport) return sendPatientsCsv(res, filter);

  const pageNum = Math.max(parseInt(page, 10) || 1, 1);
  const limitNum = Math.min(Math.max(parseInt(limit, 10) || 10, 1), 100);
  const skip = (pageNum - 1) * limitNum;

  const listProjection = [
    'patientCode patientName centerName centerId category age number guardianName alternateNumber relativeName currentStage',
    'approvalStatus isActive inactiveReason inactivatedByName inactivatedAt createdAt',
    'stages.number stages.age stages.totalAmount stages.consultationDate stages.medicineNextConnectDate stages.medicineConnectDone',
    'stages.followUps.status stages.familySessions.status assignedDoctor',
  ].join(' ');
  const [patients, total] = await Promise.all([
    Patient.find(filter)
      .select(listProjection)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limitNum),
    Patient.countDocuments(filter),
  ]);

  res.status(200).json({
    success: true,
    count: patients.length,
    total,
    page: pageNum,
    pages: Math.max(Math.ceil(total / limitNum), 1),
    patients: patients.map((patient) => ({
      ...formatPatientListItem(patient, req.user),
      ...(pccInfo ? { pccName: patient.assignedDoctor ? pccInfo.names.get(String(patient.assignedDoctor)) || 'PCC not found' : '' } : {}),
    })),
    ...(pccInfo ? { pccCounts: pccInfo.counts } : {}),
  });
});

// @desc    Download the All Patients list as CSV (same filters as the list, every patient, main + personal details)
// @route   GET /api/patients/export
// @access  Private/Admin
const exportPatients = (req, res, next) => {
  res.locals ||= {};
  res.locals.patientExport = true;
  return getPatients(req, res, next);
};

const checkPatientCode = asyncHandler(async (req, res) => {
  const patientCode = String(req.query.code || '').trim().toUpperCase();
  if (!patientCode) {
    return res.status(400).json({ success: false, message: 'Patient ID is required' });
  }
  const exists = Boolean(await Patient.exists({ patientCode }));
  res.status(200).json({ success: true, exists });
});

// @desc    Admin dashboard patient/payment summary
// @route   GET /api/patients/dashboard-stats
// @access  Private/Admin
const getDashboardStats = asyncHandler(async (req, res) => {
  const patients = await Patient.find({})
    .select(
      'patientName patientCode currentStage assignedDoctor assignedPsychologist createdAt '
      + 'stages.number stages.totalAmount stages.payments.amount stages.payments.date stages.payments.createdAt '
      + 'stages.payments.paymentMode stages.payments.splits stages.payments.payToBank stages.payments.payToBankName stages.payments.approvalStatus '
      + 'stages.packageName stages.postCounselor stages.medicineNextConnectDate stages.medicineConnectDone stages.medicineNextConnectNote '
      + 'stages.medicineRequest.requestId stages.medicineRequest.status stages.medicineRequest.requestedAt '
      + 'stages.medicineRequest.inProcessAt stages.medicineRequest.madeAt stages.medicineRequest.sentToCourierAt '
      + 'stages.medicineRequest.courier.status '
      + 'stages.medicineRequests.requestId stages.medicineRequests.status stages.medicineRequests.requestedAt '
      + 'stages.medicineRequests.inProcessAt stages.medicineRequests.madeAt stages.medicineRequests.sentToCourierAt '
      + 'stages.medicineRequests.courier.status '
      + 'stages.followUps.dateTime stages.followUps.status stages.followUps.followUpType '
      + 'stages.familySessions.dateTime stages.familySessions.status stages.familySessions.followUpType'
    )
    .populate('assignedDoctor', 'name')
    .populate('assignedPsychologist', 'name')
    .populate('stages.postCounselor', 'name')
    .lean();
  const dateText = String(req.query.followUpDate || '').trim();
  const monthText = String(req.query.followUpMonth || '').trim();
  const selectedFollowUpDate = dateText ? new Date(`${dateText}T00:00:00`) : new Date();
  let followUpRangeStart;
  let followUpRangeEnd;
  let followUpRangeLabel;
  if (/^\d{4}-\d{2}$/.test(monthText)) {
    const [year, monthIndex] = monthText.split('-').map(Number);
    followUpRangeStart = new Date(year, monthIndex - 1, 1, 0, 0, 0, 0);
    followUpRangeEnd = new Date(year, monthIndex, 0, 23, 59, 59, 999);
    followUpRangeLabel = monthText;
  } else {
    followUpRangeStart = new Date(selectedFollowUpDate);
    followUpRangeStart.setHours(0, 0, 0, 0);
    followUpRangeEnd = new Date(selectedFollowUpDate);
    followUpRangeEnd.setHours(23, 59, 59, 999);
    followUpRangeLabel = `${followUpRangeStart.getFullYear()}-${String(followUpRangeStart.getMonth() + 1).padStart(2, '0')}-${String(followUpRangeStart.getDate()).padStart(2, '0')}`;
  }

  const bankFilter = ['date', 'month'].includes(req.query.bankFilter) ? req.query.bankFilter : 'all';
  const bankDate = String(req.query.bankDate || '');
  const bankMonth = String(req.query.bankMonth || '');
  let bankFrom = null;
  let bankTo = null;
  if (bankFilter === 'date') {
    bankFrom = new Date(`${bankDate}T00:00:00`);
    bankTo = new Date(bankFrom);
    bankTo.setDate(bankTo.getDate() + 1);
  } else if (bankFilter === 'month') {
    const [year, month] = bankMonth.split('-').map(Number);
    bankFrom = new Date(year, month - 1, 1);
    bankTo = new Date(year, month, 1);
  }
  if (bankFrom && (!Number.isFinite(bankFrom.getTime()) || !Number.isFinite(bankTo.getTime()))) {
    return res.status(400).json({ success: false, message: 'Select a valid bank payment date or month' });
  }

  const stageCounts = STAGES.map((stage) => ({
    stage,
    label: STAGE_LABELS[stage],
    activePatients: 0,
  }));

  const workflowSummary = {
    medicineRequested: 0,
    medicineInProcess: 0,
    medicineMade: 0,
    sentToCourier: 0,
    courierPending: 0,
    courierDispatched: 0,
    courierDelivered: 0,
  };

  const followUpSummary = {
    date: followUpRangeLabel,
    range: monthText ? 'month' : 'date',
    total: 0,
    done: 0,
    pending: 0,
    normal: { total: 0, done: 0, pending: 0 },
    sfs: { total: 0, done: 0, pending: 0 },
    tracker: { total: 0, done: 0, pending: 0 },
    video: { total: 0, done: 0, pending: 0 },
  };

  const now = new Date();
  const lossRows = new Map();
  const paymentDueRows = [];
  const bankSummaryRows = new Map();
  const addLossPoint = (assignedUser, fallbackName, type, item) => {
    const key = assigneeKey(assignedUser, fallbackName);
    if (!lossRows.has(key)) {
      lossRows.set(key, {
        key,
        name: assigneeName(assignedUser, fallbackName),
        total: 0,
        followUps: 0,
        familySessions: 0,
        medicine: 0,
        latest: [],
      });
    }
    const row = lossRows.get(key);
    row.total += 1;
    row[type] += 1;
    row.latest.push(item);
  };

  const paymentSummary = patients.reduce(
    (acc, patient) => {
      const currentStage = patient.currentStage || 1;
      const stageRow = stageCounts.find((row) => row.stage === currentStage);
      if (stageRow) stageRow.activePatients += 1;

      normalizeStages(patient.stages).forEach((stage) => {
        const totalAmount = Number(stage.totalAmount || 0);
        const amountPaid = (stage.payments || [])
          .filter(isApprovedPayment)
          .reduce((sum, payment) => sum + netPaymentAmount(payment), 0);
        (stage.payments || [])
          .filter(isApprovedPayment)
          .filter((payment) => bankAmountOf(payment) > 0)
          .forEach((payment) => {
            const paidDate = payment.date ? new Date(payment.date) : null;
            if (bankFrom && (!paidDate || paidDate < bankFrom || paidDate >= bankTo)) return;
            const key = payment.payToBank ? String(payment.payToBank) : 'unassigned';
            const row = bankSummaryRows.get(key) || {
              bankId: key,
              bankName: payment.payToBankName || 'Unassigned Bank',
              amount: 0,
              count: 0,
            };
            row.amount += bankAmountOf(payment);
            row.count += 1;
            bankSummaryRows.set(key, row);
          });
        acc.totalAmount += totalAmount;
        acc.amountPaid += amountPaid;
        const dueAmount = Math.max(totalAmount - amountPaid, 0);
        if (totalAmount > 0 && dueAmount > 0) {
          const pendingAmount = (stage.payments || [])
            .filter((payment) => payment.approvalStatus === 'pending')
            .reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
          paymentDueRows.push({
            patientId: patient._id,
            patientName: patient.patientName,
            patientCode: patient.patientCode || `PT-${String(patient._id).slice(-6).toUpperCase()}`,
            phase: stage.number,
            phaseLabel: STAGE_LABELS[stage.number],
            packageName: stage.packageName || '',
            totalAmount,
            paidAmount: amountPaid,
            dueAmount,
            pendingApprovalAmount: pendingAmount,
            assignedDoctor: patient.assignedDoctor?.name || '',
            postCounselor: stage.postCounselor?.name || '',
          });
        }
        stageMedicineRequests(stage).map(formatMedicineRequest).forEach((request) => {
          if (request.status === MEDICINE_STATUSES.REQUESTED) workflowSummary.medicineRequested += 1;
          if (request.status === MEDICINE_STATUSES.IN_PROCESS) workflowSummary.medicineInProcess += 1;
          if ([MEDICINE_STATUSES.MADE, MEDICINE_STATUSES.SENT_TO_COURIER].includes(request.status)) workflowSummary.medicineMade += 1;
          if (request.status === MEDICINE_STATUSES.SENT_TO_COURIER) workflowSummary.sentToCourier += 1;
          if (request.status === MEDICINE_STATUSES.SENT_TO_COURIER && request.courier.status === COURIER_STATUSES.PENDING) workflowSummary.courierPending += 1;
          if (request.courier.status === COURIER_STATUSES.DISPATCHED) workflowSummary.courierDispatched += 1;
          if (request.courier.status === COURIER_STATUSES.DELIVERED) workflowSummary.courierDelivered += 1;
        });

        (stage.followUps || []).forEach((entry) => {
          const entryDate = entry.dateTime ? new Date(entry.dateTime) : null;
          if (entryDate && entryDate < now && entry.status === 'scheduled') {
            addLossPoint(patient.assignedDoctor, 'Unassigned PCC', 'followUps', {
              type: 'Follow-up late',
              patientName: patient.patientName,
              patientCode: patient.patientCode || `PT-${String(patient._id).slice(-6).toUpperCase()}`,
              stage: stage.number,
              at: entry.dateTime,
            });
          }
          if (!entryDate || entryDate < followUpRangeStart || entryDate > followUpRangeEnd) return;
          const type = ['sfs', 'tracker', 'video'].includes(entry.followUpType) ? entry.followUpType : 'normal';
          const isDone = ['completed', 'done', 'done_late'].includes(entry.status)
            || (entry.status === 'sent' && entry.followUpType !== 'video');
          const isCancelled = entry.status === 'cancelled';
          if (isCancelled) return;

          followUpSummary.total += 1;
          followUpSummary[type].total += 1;
          if (isDone) {
            followUpSummary.done += 1;
            followUpSummary[type].done += 1;
          } else {
            followUpSummary.pending += 1;
            followUpSummary[type].pending += 1;
          }
        });

        (stage.familySessions || []).forEach((entry) => {
          const entryDate = entry.dateTime ? new Date(entry.dateTime) : null;
          if (entryDate && entryDate < now && entry.status === 'scheduled') {
            addLossPoint(patient.assignedDoctor, 'Unassigned PCC', 'familySessions', {
              type: 'Family session late',
              patientName: patient.patientName,
              patientCode: patient.patientCode || `PT-${String(patient._id).slice(-6).toUpperCase()}`,
              stage: stage.number,
              at: entry.dateTime,
            });
          }
        });

        if (isMedicineConnectDue(stage)) {
          addLossPoint(stage.postCounselor || patient.assignedDoctor, 'Unassigned Medicine Follow-up', 'medicine', {
            type: 'Medicine connect due',
            patientName: patient.patientName,
            patientCode: patient.patientCode || `PT-${String(patient._id).slice(-6).toUpperCase()}`,
            stage: stage.number,
            at: stage.medicineNextConnectDate,
          });
        }
      });
      return acc;
    },
    { totalAmount: 0, amountPaid: 0 }
  );

  paymentSummary.dueAmount = Math.max(paymentSummary.totalAmount - paymentSummary.amountPaid, 0);
  const paymentDueLedger = {
    count: paymentDueRows.length,
    totalDue: paymentDueRows.reduce((sum, row) => sum + row.dueAmount, 0),
    totalPendingApproval: paymentDueRows.reduce((sum, row) => sum + row.pendingApprovalAmount, 0),
    rows: paymentDueRows
      .sort((a, b) => b.dueAmount - a.dueAmount || a.patientName.localeCompare(b.patientName))
      .slice(0, 20),
  };
  const lossPoints = {
    total: Array.from(lossRows.values()).reduce((sum, row) => sum + row.total, 0),
    rows: Array.from(lossRows.values())
      .map((row) => ({
        ...row,
        latest: row.latest
          .sort((a, b) => new Date(a.at || 0) - new Date(b.at || 0))
          .slice(0, 3),
      }))
      .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name)),
  };

  const monthFormatter = new Intl.DateTimeFormat('en-IN', { month: 'short' });
  const monthlyOnboarding = Array.from({ length: 6 }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth() - (5 - index), 1);
    return {
      key: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`,
      label: monthFormatter.format(date),
      patients: 0,
    };
  });

  const monthRowsByKey = monthlyOnboarding.reduce((acc, row) => {
    acc[row.key] = row;
    return acc;
  }, {});

  patients.forEach((patient) => {
    if (!patient.createdAt) return;
    const createdAt = new Date(patient.createdAt);
    const key = `${createdAt.getFullYear()}-${String(createdAt.getMonth() + 1).padStart(2, '0')}`;
    if (monthRowsByKey[key]) monthRowsByKey[key].patients += 1;
  });

  res.status(200).json({
    success: true,
    totalPatients: patients.length,
    stageCounts,
    paymentSummary,
    paymentDueLedger,
    bankPaymentSummary: {
      range: bankFilter,
      date: bankFilter === 'date' ? bankDate : bankFilter === 'month' ? bankMonth : '',
      rows: Array.from(bankSummaryRows.values()).sort((a, b) => b.amount - a.amount || a.bankName.localeCompare(b.bankName)),
    },
    workflowSummary,
    followUpSummary,
    lossPoints,
    monthlyOnboarding,
  });
});

const getStaffDashboardStats = asyncHandler(async (req, res) => {
  const allowedRoles = [ROLES.MANAGER, ROLES.ASSISTANT_DOCTOR, ROLES.PSYCHOLOGIST];
  if (!allowedRoles.includes(req.user.role)) {
    return res.status(403).json({ success: false, message: 'This dashboard is not available for your role' });
  }

  // Closed patients never generate reminders/workload for anyone.
  const filter = { isActive: { $ne: false } };
  if (req.user.role === ROLES.ASSISTANT_DOCTOR) {
    filter.assignedDoctor = req.user._id;
    filter.approvalStatus = { $ne: 'pending' }; // treat missing (pre-existing patients) as approved
  }
  if (req.user.role === ROLES.PSYCHOLOGIST) {
    filter.assignedPsychologist = req.user._id;
    filter.approvalStatus = { $ne: 'pending' }; // treat missing (pre-existing patients) as approved
  }

  // Trimmed to the schedule/medicine-connect fields collectScheduleReminders actually reads —
  // the full "stages" tree also carries payments, medicine/courier data and record files.
  const patients = await Patient.find(filter)
    .select(
      'patientName patientCode category currentStage stages.number stages.followUps stages.familySessions '
      + 'stages.medicineNextConnectDate stages.medicineConnectDone stages.medicineNextConnectNote stages.postCounselor '
      + 'assignedDoctor assignedPsychologist activityLog updatedAt'
    )
    .populate('assignedDoctor', 'name')
    .populate('assignedPsychologist', 'name')
    .populate('stages.postCounselor', 'name')
    .sort({ updatedAt: -1 })
    .lean();

  const reminders = collectScheduleReminders(patients, req.user, { includeUpcoming24: true });
  const lateReminders = reminders.filter((item) => item.reminderKind === 'late');
  const next24Reminders = reminders.filter((item) => item.reminderKind === 'next_24_hours');
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayEnd = new Date(today);
  todayEnd.setHours(23, 59, 59, 999);

  const summary = {
    assignedPatients: patients.length,
    reminders: reminders.length,
    lateReminders: lateReminders.length,
    next24Reminders: next24Reminders.length,
    todayFollowUps: 0,
    todayFamilySessions: 0,
    todayCompleted: 0,
    recentActions: 0,
  };

  const assigneeRows = new Map();
  const ensureAssignee = (name, role) => {
    const key = `${role}:${name || 'Unassigned'}`;
    if (!assigneeRows.has(key)) {
      assigneeRows.set(key, {
        name: name || 'Unassigned',
        role,
        late: 0,
        next24: 0,
        total: 0,
      });
    }
    return assigneeRows.get(key);
  };

  reminders.forEach((item) => {
    const row = ensureAssignee(item.assignee, 'PCC');
    row.total += 1;
    if (item.reminderKind === 'late') row.late += 1;
    if (item.reminderKind === 'next_24_hours') row.next24 += 1;
  });

  const recentActions = [];
  patients.forEach((patient) => {
    normalizeStages(patient.stages).forEach((stage) => {
      (stage.followUps || []).forEach((entry) => {
        const date = entry.dateTime ? new Date(entry.dateTime) : null;
        if (date && date >= today && date <= todayEnd && entry.status !== 'cancelled') summary.todayFollowUps += 1;
        if (entry.completedAt && new Date(entry.completedAt) >= today && new Date(entry.completedAt) <= todayEnd) summary.todayCompleted += 1;
      });
      (stage.familySessions || []).forEach((entry) => {
        const date = entry.dateTime ? new Date(entry.dateTime) : null;
        if (date && date >= today && date <= todayEnd && entry.status !== 'cancelled') summary.todayFamilySessions += 1;
        if (entry.completedAt && new Date(entry.completedAt) >= today && new Date(entry.completedAt) <= todayEnd) summary.todayCompleted += 1;
      });
    });

    (patient.activityLog || []).slice(-8).forEach((activity) => {
      recentActions.push({
        action: activity.action,
        details: activity.details,
        by: activity.actorName || 'System',
        role: activity.actorRole || '',
        patientId: patient._id,
        patientName: patient.patientName,
        patientCode: patient.patientCode || '',
        at: activity.createdAt,
      });
    });
  });

  recentActions.sort((a, b) => new Date(b.at) - new Date(a.at));
  summary.recentActions = recentActions.length;

  res.status(200).json({
    success: true,
    summary,
    assigneeRows: Array.from(assigneeRows.values()).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name)),
    reminders: reminders.slice(0, 30),
    recentActions: recentActions.slice(0, 20).map((item) => ({
      ...item,
      at: item.at,
    })),
  });
});

// @desc    Admin payment ledger across all patients/stages
// @route   GET /api/patients/payments-ledger
// @access  Private/Admin
const getPaymentsLedger = asyncHandler(async (req, res) => {
  const { filter = 'all', date, month, dateType = 'paid', page = 1, limit = 10, bankId, from: fromParam, to: toParam } = req.query;
  const now = new Date();
  let from = null;
  let to = null;

  if (fromParam || toParam) {
    if (fromParam) {
      const selected = new Date(`${fromParam}T00:00:00`);
      from = new Date(selected.getFullYear(), selected.getMonth(), selected.getDate());
    }
    if (toParam) {
      const selected = new Date(`${toParam}T00:00:00`);
      to = new Date(selected.getFullYear(), selected.getMonth(), selected.getDate() + 1);
    }
  } else if (filter === 'today') {
    from = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    to = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  } else if (filter === 'date' && date) {
    const selected = new Date(`${date}T00:00:00`);
    from = new Date(selected.getFullYear(), selected.getMonth(), selected.getDate());
    to = new Date(selected.getFullYear(), selected.getMonth(), selected.getDate() + 1);
  } else if (filter === 'month' && month) {
    const [year, monthIndex] = String(month).split('-').map(Number);
    if (year && monthIndex) {
      from = new Date(year, monthIndex - 1, 1);
      to = new Date(year, monthIndex, 1);
    }
  }

  // Project only what a payment row needs — the full "stages" tree also carries
  // follow-ups, family sessions, medicine/courier data and record files per stage,
  // which made this scan very slow as the patient collection grew.
  const patients = await Patient.find({})
    .select('patientName number category stages.number stages.payments')
    .lean();
  const payments = [];

  patients.forEach((patient) => {
    (patient.stages || []).forEach((stage) => {
      (stage.payments || []).forEach((payment) => {
        if (!isApprovedPayment(payment)) return;
        const paidAt = payment.date ? new Date(payment.date) : null;
        const addedAt = payment.createdAt ? new Date(payment.createdAt) : null;
        const updatedAt = payment.updatedAt ? new Date(payment.updatedAt) : addedAt;
        const compareDate = dateType === 'added' ? addedAt : paidAt;
        if (from && (!compareDate || compareDate < from)) return;
        if (to && (!compareDate || compareDate >= to)) return;

        payments.push({
          id: payment._id,
          patientId: patient._id,
          patientName: patient.patientName,
          patientNumber: patient.number,
          category: patient.category,
          categoryLabel: CATEGORY_LABELS[patient.category],
          stage: stage.number,
          amount: Number(payment.amount || 0),
          refundedAmount: paidRefundAmount(payment),
          netAmount: netPaymentAmount(payment),
          paidAt,
          addedAt,
          updatedAt,
          paymentMode: payment.paymentMode,
          paymentModeLabel: modeLabelOf(payment),
          paidByCard: Boolean(payment.paidByCard),
          cardCharge: Number(payment.cardCharge || 0),
          splits: payment.splits || [],
          bankAmount: bankAmountOf(payment),
          payToBank: payment.payToBank || null,
          payToBankName: payment.payToBankName || '',
          utr: payment.utr || '',
          transactionId: payment.transactionId || '',
          utrEntries: payment.utrEntries || [],
          receivedBy: payment.receivedBy || '',
          notes: payment.notes || '',
          recordedByName: payment.recordedByName || '',
          editedByName: payment.editedByName || '',
          editedAt: payment.editedAt || null,
          approvedByName: payment.approvedByName || '',
          approvedAt: payment.approvedAt || null,
          screenshotUrl: payment.screenshotUrl || null,
          screenshotFiles: withLegacyFile(payment.screenshotFiles || [], payment.screenshotUrl, 'Payment screenshot'),
        });
      });
    });
  });

  payments.sort((a, b) => new Date(b.addedAt || 0) - new Date(a.addedAt || 0));

  // Built from the full (date-filtered, not bank-filtered) set so the bank overview
  // list always sees every bank's totals for the selected range, regardless of bankId.
  const bankSummaryMap = new Map();
  payments
    .filter((payment) => payment.bankAmount > 0)
    .forEach((payment) => {
      const key = payment.payToBank ? String(payment.payToBank) : 'unassigned';
      const current = bankSummaryMap.get(key) || {
        bankId: key,
        bankName: payment.payToBankName || 'Unassigned Bank',
        amount: 0,
        count: 0,
      };
      current.amount += payment.bankAmount;
      current.count += 1;
      bankSummaryMap.set(key, current);
    });

  const scopedPayments = bankId
    ? payments.filter((payment) => payment.bankAmount > 0
      && (payment.payToBank ? String(payment.payToBank) : 'unassigned') === bankId)
    : payments;

  const pageNum = Math.max(parseInt(page, 10) || 1, 1);
  const limitNum = Math.min(Math.max(parseInt(limit, 10) || 10, 1), 2000);
  const total = scopedPayments.length;
  // For one bank only what reached that bank (a split payment's online / card parts).
  const totalAmount = scopedPayments.reduce((sum, payment) => sum + (bankId ? payment.bankAmount : payment.amount), 0);
  const totalRefunded = scopedPayments.reduce((sum, payment) => sum + payment.refundedAmount, 0);
  const paginatedPayments = scopedPayments.slice((pageNum - 1) * limitNum, pageNum * limitNum);

  res.status(200).json({
    success: true,
    count: paginatedPayments.length,
    total,
    page: pageNum,
    pages: Math.max(Math.ceil(total / limitNum), 1),
    totalAmount,
    totalRefunded,
    totalNet: totalAmount - totalRefunded,
    bankSummary: Array.from(bankSummaryMap.values()).sort((a, b) => b.amount - a.amount || a.bankName.localeCompare(b.bankName)),
    payments: paginatedPayments,
  });
});

const getRefundsLedger = asyncHandler(async (req, res) => {
  const status = ['initiated', 'paid', 'settled'].includes(req.query.status) ? req.query.status : '';
  const search = String(req.query.search || '').trim().toLowerCase();
  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 100);
  const patients = await Patient.find({})
    .select('patientName patientCode number stages.number stages.payments._id stages.payments.amount stages.payments.refunds')
    .lean();
  const refunds = [];
  patients.filter((patient) => !search || [patient.patientName, patient.patientCode, patient.number]
    .some((value) => String(value || '').toLowerCase().includes(search)))
    .forEach((patient) => (patient.stages || []).forEach((stage) =>
    (stage.payments || []).forEach((payment) => (payment.refunds || []).forEach((refund) => {
      refunds.push({
        id: refund._id,
        patientId: patient._id,
        patientName: patient.patientName,
        patientNumber: patient.number,
        stage: stage.number,
        paymentId: payment._id,
        originalAmount: payment.amount,
        patientCode: patient.patientCode || '',
        amount: refund.amount,
        reason: refund.reason,
        status: refund.status,
        initiatedAt: refund.createdAt,
        initiatedByName: refund.initiatedByName,
        paidAt: refund.paidAt,
        paidByName: refund.paidByName,
        paymentMode: refund.paymentMode,
        referenceNumber: refund.referenceNumber,
        proofFiles: refund.proofFiles || [],
        payoutNote: refund.payoutNote,
        settledAt: refund.settledAt,
        settledByName: refund.settledByName,
      });
    }))));
  refunds.sort((a, b) => new Date(b.initiatedAt || 0) - new Date(a.initiatedAt || 0));
  const totals = refunds.reduce((sum, refund) => {
    sum[refund.status] += Number(refund.amount || 0);
    return sum;
  }, { initiated: 0, paid: 0, settled: 0 });
  const filtered = status ? refunds.filter((refund) => refund.status === status) : refunds;
  res.json({ success: true, total: filtered.length, pages: Math.max(Math.ceil(filtered.length / limit), 1), totals, refunds: filtered.slice((page - 1) * limit, page * limit) });
});

// @desc    Get a single patient by id
// @route   GET /api/patients/:id
// @access  Private/Admin, Doctor, Receptionist, Post Counselor
const legacyPoPaper = async (patientId) => {
  const source = await AppointmentManagementEntry.findOne({ 'postCounseling.outcome.patient': patientId }).select('postCounseling.purchase').lean();
  return source?.postCounseling?.purchase?.values ? { ...source.postCounseling.purchase, source: 'post_counseling' } : null;
};

// @desc    Attach more PO paper images to a phase's PO paper (e.g. when the photo was not added at conversion)
// @route   POST /api/patients/:id/stages/:number/po-paper/images
// @access  Private/Admin, Post Counselor
const addPoPaperImages = asyncHandler(async (req, res) => {
  const stageNum = parseInt(req.params.number, 10);
  if (!STAGES.includes(stageNum)) return res.status(400).json({ success: false, message: 'Invalid phase number' });
  const files = toFileItems(filesFromRequest(req), 'payments');
  if (!files.length) return res.status(400).json({ success: false, message: 'Choose an image first' });
  const patient = await Patient.findById(req.params.id);
  if (!patient) return res.status(404).json({ success: false, message: 'Patient not found' });
  if (!canAccessPatient(req.user, patient)) return res.status(403).json({ success: false, message: 'This patient is not assigned to you' });
  if (!patient.stages || patient.stages.length !== STAGES.length) patient.stages = normalizeStages(patient.stages);
  const stage = patient.stages.find((item) => item.number === stageNum);
  const poPaper = stage.poPaper || (stageNum === 1 ? await legacyPoPaper(patient._id) : null);
  if (!poPaper?.values) return res.status(404).json({ success: false, message: 'This phase has no PO paper' });
  const images = [...(poPaper.values.paperImages || []), ...files].slice(0, 10);
  stage.poPaper = { ...poPaper, values: { ...poPaper.values, paperImages: images } };
  patient.markModified('stages');
  addActivity(patient, req.user, `PO paper image added for Phase ${stageNum}`, `${files.length} image(s)`);
  await patient.save();
  await populateAssignments(patient);
  res.status(200).json({ success: true, patient: formatPatient(patient, req.user, { includeActivity: true }) });
});

// @route GET /api/patients/:id/purchase-orders
// Each phase's purchase orders with their own payments (a phase can have several POs, each paid on its own) and the
// payments that are on no PO, so Patient Details shows them apart instead of one merged "paid".
const getPatientPurchaseOrders = asyncHandler(async (req, res) => {
  const patient = await Patient.findById(req.params.id).select('approvalStatus isActive stages.number stages.totalAmount stages.payments stages.medicineRequest stages.medicineRequests stages.medicineExplainDate stages.transit assignedDoctor assignedPsychologist').lean();
  if (!patient) return res.status(404).json({ success: false, message: 'Patient not found' });
  if (!canAccessPatient(req.user, patient)) return res.status(403).json({ success: false, message: 'This patient is not assigned to you' });
  const PurchaseOrder = require('../models/PurchaseOrder');
  const pos = await PurchaseOrder.find({ patient: patient._id }).select('poNumber phase amount status source paymentIds medicineRequestId createdAt createdByName supplyPlan supplyPart previousPoNumber carriedForwardToNumber carriedForwardAmount ownPaymentsOnly').sort({ createdAt: 1 }).lean();
  const { supplyOption, lengthText } = require('../constants/supplyPlans');
  // "Month 1", "Months 2-6"; "Days 1-45" when a supply is not whole months.
  const rangeText = (from, to) => (!from ? '' : (from - 1) % 30 === 0 && to % 30 === 0
    ? (to - from + 1 === 30 ? `Month ${to / 30}` : `Months ${(from - 1) / 30 + 1}-${to / 30}`)
    : `Days ${from}-${to}`);
  const { pickRequest } = require('../utils/transitFlow');
  const phases = {};
  for (const stage of patient.stages || []) {
    const phasePos = pos.filter((po) => po.phase === stage.number);
    if (!phasePos.length) continue;
    const onPo = new Set();
    // Which months / days of the phase each PO's medicine covers, in order (cancelled / rejected POs send nothing).
    let daysSoFar = 0;
    const requests = [...(stage.medicineRequests || []), ...(stage.medicineRequest?.status && stage.medicineRequest.status !== 'not_requested' ? [stage.medicineRequest] : [])];
    const current = pickRequest(stage);
    const t = stage.transit || {};
    const purchaseOrders = phasePos.map((po) => {
      const option = supplyOption(po.supplyPlan, po.supplyPart);
      const days = option?.days || 0;
      const months = days / 30;
      const counts = days > 0 && !['rejected', 'cancelled'].includes(po.status);
      const fromDay = counts ? daysSoFar + 1 : 0;
      if (counts) daysSoFar += days;
      const request = requests.find((r) => String(r.purchaseOrderId || '') === String(po._id) || (po.medicineRequestId && (r.requestId || 'legacy') === po.medicineRequestId));
      const courier = request?.courier || {};
      const isCurrent = Boolean(request && current && (current.requestId || 'legacy') === (request.requestId || 'legacy'));
      const medicine = request ? {
        status: request.status, requestedAt: request.requestedAt || null, madeAt: request.madeAt || null, releasedAt: request.sentToCourierAt || null,
        mode: courier.deliveryMode === 'self' ? 'pickup' : courier.deliveryMode || (isCurrent ? t.fulfilmentMode || '' : ''),
        dispatchedAt: courier.dispatchedAt || null, deliveredAt: courier.deliveredAt || null, receivedByName: courier.receivedByName || '',
        explanationDate: request.explanationDate || (isCurrent ? stage.medicineExplainDate || null : null),
        explainedAt: request.explainedAt || (isCurrent ? t.explanationCompletedAt || null : null),
        explainedByName: request.explainedByName || (isCurrent ? t.explanationCompletedByName || '' : ''),
        supplyNote: request.supplyNote || (isCurrent ? t.poPaperSignedNote || '' : ''),
      } : null;
      const mine = paymentsOfPo(stage, po, phasePos);
      mine.forEach((p) => onPo.add(String(p._id)));
      const pay = poPaymentSummary(stage, po, phasePos);
      return {
        id: String(po._id), poNumber: po.poNumber, amount: Number(po.amount || 0), status: po.status, source: po.source || '', createdAt: po.createdAt, createdByName: po.createdByName || '',
        medicineRequestId: po.medicineRequestId || '', paymentIds: mine.map((p) => String(p._id)),
        supply: {
          label: option?.label || '', months, days, text: lengthText(days), fromDay, toDay: counts ? daysSoFar : 0, range: counts ? rangeText(fromDay, daysSoFar) : '',
          fromMonth: counts ? Math.floor((fromDay - 1) / 30) + 1 : 0, toMonth: counts ? Math.ceil(daysSoFar / 30) : 0,
        },
        medicine, previousPoNumber: po.previousPoNumber || '', carriedForwardToNumber: po.carriedForwardToNumber || '', carriedForwardAmount: Number(po.carriedForwardAmount || 0),
        payment: { totalAmount: pay.totalAmount, amountPaid: pay.amountPaid, remaining: pay.remaining, pendingCount: pay.pendingCount, pendingAmount: pay.pendingAmount },
      };
    });
    phases[stage.number] = { purchaseOrders, unlinkedPaymentIds: (stage.payments || []).map((p) => String(p._id)).filter((id) => !onPo.has(id)) };
  }
  res.json({ success: true, phases });
});

const getPatientById = asyncHandler(async (req, res) => {
  // .lean() skips building a full Mongoose document (with getters/subdocument wrappers
  // for every payment/follow-up/activity entry) — this is the single heaviest read on
  // the details page, so it's the one place that benefits most from it.
  const patient = await Patient.findById(req.params.id)
    .populate('assignedDoctor', 'name')
    .populate('assignedPsychologist', 'name')
    .populate('stages.postCounselor', 'name')
    .lean();

  if (!patient) {
    return res.status(404).json({ success: false, message: 'Patient not found' });
  }

  if (!canViewPatient(req.user, patient)) {
    return res.status(403).json({ success: false, message: 'This patient is not assigned to you' });
  }

  // Patients converted before the PO paper was kept on the phase: the paper is still on the post-counselling record.
  const first = (patient.stages || []).find((stage) => stage.number === 1);
  if (first && !first.poPaper) first.poPaper = await legacyPoPaper(patient._id);

  res.status(200).json({ success: true, patient: formatPatient(patient, req.user, { includeActivity: true }) });
});

// @desc    List calling webhook data for one patient
// @route   GET /api/patients/:id/calls
// @access  Private, scoped like patient details
const getPatientCallLogs = asyncHandler(async (req, res) => {
  // Only the access-check fields are needed here — not the patient's whole record.
  const patient = await Patient.findById(req.params.id)
    .select('assignedDoctor assignedPsychologist approvalStatus')
    .lean();
  if (!patient) {
    return res.status(404).json({ success: false, message: 'Patient not found' });
  }

  if (!canViewPatient(req.user, patient)) {
    return res.status(403).json({ success: false, message: 'You can only view calls for assigned patients' });
  }

  const callLogs = await CallLog.find({ patient: patient._id })
    .sort({ actionCreationTime: -1, createdAt: -1 })
    .limit(100)
    .lean();
  res.status(200).json({ success: true, callLogs: callLogs.map(formatCallLog) });
});

// Calls from the staff phones (phoneCallController): this patient's calls - matched to the patient when they came in,
// or on one of the patient's numbers now - with their recordings. Anyone who can view the patient (not Sales).
const phoneTailOf = (value) => { const d = String(value || '').replace(/\D/g, ''); return d.length >= 10 ? d.slice(-10) : ''; };
const patientPhoneQuery = (patient) => {
  const tails = [...new Set([patient.number, patient.alternateNumber, patient.whatsappNumber].map(phoneTailOf).filter(Boolean))];
  return { $or: [{ patients: patient._id }, ...(tails.length ? [{ phoneTail: { $in: tails } }] : [])] };
};
const viewablePatient = async (req) => {
  const patient = await Patient.findById(req.params.id).select('assignedDoctor assignedPsychologist approvalStatus number alternateNumber whatsappNumber').lean();
  if (!patient) throw Object.assign(new Error('Patient not found'), { statusCode: 404 });
  if (!canViewPatient(req.user, patient)) throw Object.assign(new Error('You can only view calls for assigned patients'), { statusCode: 403 });
  return patient;
};
const PHONE_CALL_DIRECTION = { incoming: 'Incoming', outgoing: 'Outgoing', missed: 'Missed', rejected: 'Rejected', unknown: 'Call' };

// @desc    The patient's calls from the staff phones, newest first (?minutes=10: only the last minutes)
// @route   GET /api/patients/:id/phone-calls
const getPatientPhoneCalls = asyncHandler(async (req, res) => {
  const patient = await viewablePatient(req);
  const query = patientPhoneQuery(patient);
  const minutes = Number(req.query.minutes);
  const now = new Date();
  const since = minutes > 0 && minutes <= 1440 ? now.getTime() - minutes * 60000 : 0;
  // A call that was going on in those minutes (a long one started earlier): looked up 6 hours back, then by its end.
  if (since) query.startedAt = { $gte: new Date(since - 6 * 3600000) };
  const found = await require('../models/PhoneCall').find(query)
    .select('startedAt direction durationSec userName phoneNumber matches recording.file recording.size').sort({ startedAt: -1 }).limit(200).lean();
  const rows = since ? found.filter((call) => new Date(call.startedAt).getTime() + (call.durationSec || 0) * 1000 >= since) : found;
  res.json({
    success: true, now,
    calls: rows.map((call) => {
      const match = (call.matches || []).find((m) => String(m.patient) === String(patient._id)) || (call.matches || [])[0] || {};
      return {
        id: String(call._id), startedAt: call.startedAt, direction: call.direction, directionLabel: PHONE_CALL_DIRECTION[call.direction] || 'Call',
        durationSec: call.durationSec || 0, userName: call.userName || '', phoneNumber: call.phoneNumber || '', whose: match.label || '',
        recording: Boolean(call.recording?.file), size: call.recording?.size || 0,
      };
    }),
  });
});

// @desc    A call's recording - only a call of this patient
// @route   GET /api/patients/:id/phone-calls/:callId/recording
const getPatientCallRecording = asyncHandler(async (req, res) => {
  const patient = await viewablePatient(req);
  if (!mongoose.isValidObjectId(req.params.callId)) return res.status(404).json({ success: false, message: 'Call not found' });
  const call = await require('../models/PhoneCall').findOne({ _id: req.params.callId, ...patientPhoneQuery(patient) }).select('_id').lean();
  if (!call) return res.status(404).json({ success: false, message: 'This call is not of this patient' });
  await require('./phoneCallController').sendRecording(req, res, call._id);
});

// @desc    PDFs built in the Records Room for this patient (matched by the linked patient or by patient ID)
// @route   GET /api/patients/:id/record-room
const getPatientRecordRoom = asyncHandler(async (req, res) => {
  const patient = await Patient.findById(req.params.id).select('patientCode assignedDoctor assignedPsychologist approvalStatus').lean();
  if (!patient) return res.status(404).json({ success: false, message: 'Patient not found' });
  if (!canViewPatient(req.user, patient)) return res.status(403).json({ success: false, message: 'You can only view records of assigned patients' });
  const code = String(patient.patientCode || '').trim();
  // Also follow the Patient ID to the appointment(s) that carry it: the Records Room may be filed under the appointment code.
  const source = looseSource(code);
  const entries = source ? await AppointmentManagementEntry.find({ [`values.${RECEPTION_IDS.patientId}`]: { $regex: source, $options: 'i' } }).select('appointmentCode').lean() : [];
  const match = recordRoomConditions({ patientRef: patient._id, patientCode: code, appointmentCodes: entries.map((entry) => entry.appointmentCode) });
  const records = await RecordRoom.find({ $or: match, pdfUrl: { $nin: ['', null] } })
    .select('patientId appointmentId shelfNumber fileNumber indexNumber treatmentStatus pdfUrl pdfName pdfPageCount pdfUpdatedAt updatedAt')
    .sort({ pdfUpdatedAt: -1, updatedAt: -1 }).lean();
  res.json({ success: true, records: records.map((r) => ({
    id: String(r._id), appointmentId: r.appointmentId || '', shelfNumber: r.shelfNumber || '', fileNumber: r.fileNumber || '', indexNumber: r.indexNumber || '',
    treatmentStatus: r.treatmentStatus || 'bought', pdfUrl: r.pdfUrl, pdfName: r.pdfName || 'Records Room PDF', pdfPageCount: r.pdfPageCount || 0, pdfUpdatedAt: r.pdfUpdatedAt || r.updatedAt || null,
  })) });
});

// Creates a patient (pending accounts approval) from manually entered details. Throws an error with a statusCode when the details are not valid.
const httpError = (message, statusCode) => Object.assign(new Error(message), { statusCode });
const profileValues = (input) => Object.fromEntries(PROFILE_FIELDS.map((definition) => [definition.key, cleanProfileValue(definition, input?.[definition.key])]));
const createPatientRecord = async (input, user, { activityDetails } = {}) => {
  const {
    patientCode,
    patientName,
    category,
    age,
    number,
    guardianName,
    alternateNumber,
    patientHistoryBy,
    relativeName,
    currentStage,
    consultationDate,
    postCounselor,
  } = input;
  const ageText = String(age ?? '').trim();

  if (!patientCode || !patientName || !category || !ageText || !number) {
    throw httpError("Patient ID, patient name, category, age and father's number are required", 400);
  }

  const normalizedPatientCode = String(patientCode).trim().toUpperCase();
  const existingCode = await Patient.findOne({ patientCode: normalizedPatientCode });
  if (existingCode) {
    throw httpError('Patient ID already exists', 400);
  }

  if (!ALL_CATEGORIES.includes(category)) {
    throw httpError('Invalid patient category', 400);
  }

  if (category === 'autism_adhd' && !guardianName) {
    throw httpError('Father/Mother name is required for Autism/ADHD patients', 400);
  }

  const stageNum = Number(currentStage || 1);
  if (!STAGES.includes(stageNum)) {
    throw httpError(`Phase must be one of: ${STAGES.join(', ')}`, 400);
  }

  let selectedPostCounselor = null;
  if (postCounselor) {
    selectedPostCounselor = await User.findOne({ _id: postCounselor, role: ROLES.POST_COUNSELOR, isActive: true });
    if (!selectedPostCounselor) {
      throw httpError('Select a valid, active Post Counselor', 400);
    }
  }

  const stages = normalizeStages();
  const stageEntry = stages.find((stage) => stage.number === stageNum);
  stageEntry.patientHistoryBy = String(patientHistoryBy || '').trim();
  if (consultationDate) {
    const parsedConsultationDate = new Date(`${consultationDate}T00:00:00.000Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(consultationDate) || Number.isNaN(parsedConsultationDate.getTime()) || parsedConsultationDate.toISOString().slice(0, 10) !== consultationDate) {
      throw httpError('Invalid consultation date', 400);
    }
    stageEntry.consultationDate = consultationDate;
  }
  if (stageEntry && selectedPostCounselor) {
    stageEntry.postCounselor = selectedPostCounselor._id;
  }

  for (const [key, max] of [['centerName', 120], ['centerId', 80]]) {
    if (input[key] !== undefined && (typeof input[key] !== 'string' || input[key].trim().length > max)) {
      throw httpError(`${key} must be text up to ${max} characters`, 400);
    }
  }
  const patient = await Patient.create({
    patientCode: normalizedPatientCode,
    centerName: input.centerName,
    centerId: input.centerId,
    ...profileValues(input),
    patientName,
    category,
    age: ageText,
    number,
    // Other: whichever was given (it can be a child or an adult).
    guardianName: category !== 'mental_health' ? String(guardianName || '').trim() : '',
    alternateNumber: String(alternateNumber || '').trim(),
    relativeName: category !== 'autism_adhd' ? String(relativeName || '').trim() : '',
    currentStage: stageNum,
    source: 'manual',
    approvalStatus: 'pending',
    stages,
    activityLog: [
      {
        action: 'Patient manually added',
        details: activityDetails || `Created in All Patients by ${user?.name || 'Unknown'} — pending accounts approval`,
        actorName: user?.name || 'System',
        actorRole: user?.role || '',
      },
      ...(consultationDate ? [{
        action: `Phase ${stageNum} consultation date set`,
        details: consultationDate,
        actorName: user?.name || 'System',
        actorRole: user?.role || '',
      }] : []),
    ],
  });

  return patient;
};

// @desc    Manually create a patient when it was not received from the CRM webhook
// @route   POST /api/patients
// @access  Private/Admin, Manager, Post Counselor
const createPatient = asyncHandler(async (req, res) => {
  const patient = await createPatientRecord(req.body, req.user);
  await populateAssignments(patient);
  res.status(201).json({ success: true, patient: formatPatient(patient, req.user) });
});

// @desc    List patients awaiting accounts approval — newly added patients whose payments/
//          screenshots haven't been verified yet. Hidden from Assistant Doctor/Psychologist
//          until approved from here (or from the patient's own details page).
// @route   GET /api/patients/pending-approvals
// @access  Private/Admin, Doctor, Receptionist
// Every payment on this patient that still needs Admin/Doctor/Receptionist sign-off,
// with the stage it belongs to — this is the "which phase's payment" detail Accounts needs.
const pendingPaymentsOf = (patient) => {
  const rows = [];
  (patient.stages || []).forEach((stage) => {
    (stage.payments || []).forEach((payment) => {
      if (payment.approvalStatus !== 'pending') return;
      rows.push({
        paymentId: payment._id,
        stage: stage.number,
        stageLabel: STAGE_LABELS[stage.number],
        amount: payment.amount,
        date: payment.date,
        paymentMode: payment.paymentMode,
        paymentModeLabel: modeLabelOf(payment),
        paidByCard: Boolean(payment.paidByCard),
        cardCharge: Number(payment.cardCharge || 0),
        splits: payment.splits || [],
        payToBankName: payment.payToBankName || '',
        utr: payment.utr || '',
        transactionId: payment.transactionId || '',
        utrEntries: payment.utrEntries || [],
        receivedBy: payment.receivedBy || '',
        notes: payment.notes || '',
        recordedByName: payment.recordedByName || '',
        screenshotCount: (payment.screenshotFiles || []).length,
        screenshotFiles: withLegacyFile(payment.screenshotFiles || [], payment.screenshotUrl, 'Payment screenshot'),
      });
    });
  });
  return rows;
};

const getPendingApprovals = asyncHandler(async (req, res) => {
  if (!canReviewPatientApproval(req.user)) {
    return res.status(403).json({ success: false, message: 'Only Admin, Doctor or In Transit can review patient approvals' });
  }

  // A patient shows up here either because the patient itself is brand-new and unapproved,
  // or because it's already live but a later payment (on any stage) is awaiting sign-off.
  // Both fields are indexed (see Patient.js) so this $or stays a fast index lookup instead
  // of a full collection scan, and .lean() skips building a full Mongoose document for
  // every payment/follow-up/activity entry on each match.
  const patients = await Patient.find({
    $or: [{ approvalStatus: 'pending' }, { 'stages.payments.approvalStatus': 'pending' }],
  })
    .select('patientName patientCode category currentStage approvalStatus createdAt stages.number stages.totalAmount stages.postCounselor stages.payments')
    .populate('stages.postCounselor', 'name')
    .sort({ createdAt: -1 })
    .lean();

  res.status(200).json({
    success: true,
    count: patients.length,
    patients: patients.map((patient) => {
      const formatted = formatPatient(patient, req.user);
      return {
        id: formatted.id,
        patientCode: formatted.patientCode,
        patientName: formatted.patientName,
        category: formatted.category,
        categoryLabel: formatted.categoryLabel,
        currentStage: formatted.currentStage,
        currentStageLabel: formatted.currentStageLabel,
        approvalStatus: formatted.approvalStatus,
        createdAt: formatted.createdAt,
        stages: formatted.stages.map(({ number, postCounselor, totalAmount, amountPaid, remainingAmount, payments }) => ({
          number, postCounselor, totalAmount, amountPaid, remainingAmount, payments,
        })),
        pendingPayments: pendingPaymentsOf(patient),
      };
    }),
  });
});

// @desc    Approve a pending patient — clears the accounts gate so it behaves like every
//          other patient (visible to its assigned Assistant Doctor/Psychologist, counted
//          in dashboards, etc.)
// @route   PATCH /api/patients/:id/approve
// @access  Private/Admin, Doctor, Receptionist
const approvePatient = asyncHandler(async (req, res) => {
  if (!canReviewPatientApproval(req.user)) {
    return res.status(403).json({ success: false, message: 'Only Admin, Doctor or In Transit can approve a patient' });
  }

  const patient = await Patient.findById(req.params.id);
  if (!patient) {
    return res.status(404).json({ success: false, message: 'Patient not found' });
  }

  if (patient.approvalStatus === 'approved') {
    return res.status(400).json({ success: false, message: 'This patient is already approved' });
  }

  patient.approvalStatus = 'approved';
  patient.approvedByName = req.user.name;
  patient.approvedAt = new Date();
  addActivity(patient, req.user, 'Patient approved', 'Cleared accounts approval — now visible to assigned staff');
  await patient.save();

  await populateAssignments(patient);
  await patient.populate('stages.postCounselor', 'name');
  res.status(200).json({ success: true, patient: formatPatient(patient, req.user, { includeActivity: true }) });
});

// @desc    Close ("inactive") or reopen ("active") a patient — a closed patient drops off
//          the main patient list, stops generating follow-up/family-session/medicine-
//          connect reminders, and can be reactivated any time. Nothing is deleted.
// @route   PATCH /api/patients/:id/status
// @access  Private/Admin, Doctor, Post Counselor
const updatePatientStatus = asyncHandler(async (req, res) => {
  if (!canTogglePatientActive(req.user)) {
    return res.status(403).json({ success: false, message: 'Only Admin, Doctor or Post Counselor can close/reopen a patient' });
  }

  const isActive = req.body.isActive !== false;
  const patient = await Patient.findById(req.params.id);
  if (!patient) {
    return res.status(404).json({ success: false, message: 'Patient not found' });
  }

  if ((patient.isActive !== false) === isActive) {
    return res.status(400).json({
      success: false,
      message: isActive ? 'This patient is already active' : 'This patient is already inactive',
    });
  }

  patient.isActive = isActive;
  if (isActive) {
    patient.reactivatedByName = req.user.name;
    patient.reactivatedAt = new Date();
    addActivity(patient, req.user, 'Patient reactivated', 'Back on the active patient list');
  } else {
    const reason = String(req.body.reason || '').trim();
    patient.inactiveReason = reason;
    patient.inactivatedByName = req.user.name;
    patient.inactivatedAt = new Date();
    addActivity(patient, req.user, 'Patient marked inactive', reason || 'No reason given');
  }
  await patient.save();

  await populateAssignments(patient);
  await patient.populate('stages.postCounselor', 'name');
  res.status(200).json({ success: true, patient: formatPatient(patient, req.user, { includeActivity: true }) });
});

// @route   PATCH /api/patients/:id/tags   body: { tag: 'actor', on: true | false }
// Puts a tag on a patient or takes it off (Admin, Manager, Doctor, Post Counselor). Works for an inactive patient too.
const setPatientTag = asyncHandler(async (req, res) => {
  const tag = String(req.body.tag || '').trim();
  if (!PATIENT_TAGS[tag]) return res.status(400).json({ success: false, message: 'Unknown tag' });
  if (!canEditTag(tag, req.user.role)) return res.status(403).json({ success: false, message: tag === KNOWN_PERSON_TAG ? 'Only the Doctor or the Admin can tag a Known person' : 'You cannot change patient tags' });
  const on = req.body.on !== false;
  const patient = await Patient.findById(req.params.id);
  if (!patient) return res.status(404).json({ success: false, message: 'Patient not found' });
  const tags = patient.tags || [];
  if (tags.includes(tag) === on) return res.status(400).json({ success: false, message: on ? `Already tagged "${PATIENT_TAGS[tag]}"` : `Not tagged "${PATIENT_TAGS[tag]}"` });
  patient.tags = on ? [...tags, tag] : tags.filter((t) => t !== tag);
  const meta = { ...(patient.tagMeta || {}) };
  if (on) meta[tag] = { at: new Date(), byName: req.user.name };
  else delete meta[tag];
  patient.tagMeta = meta;
  patient.markModified('tagMeta');
  addActivity(patient, req.user, on ? `Tagged "${PATIENT_TAGS[tag]}"` : `Tag "${PATIENT_TAGS[tag]}" removed`, tag === KNOWN_PERSON_TAG ? (on ? 'Payment waived: the medicine goes on without waiting for a payment' : 'Payments are needed again as usual') : '');
  await patient.save();
  // Tagged a Known person: an exception payment still waiting on this patient's purchase orders counts as approved.
  if (tag === KNOWN_PERSON_TAG && on) {
    const now = new Date();
    await require('../models/PurchaseOrder').updateMany(
      { patient: patient._id, 'exceptionPayment.required': true, 'exceptionPayment.approvedAt': null, status: 'pending' },
      {
        $set: { 'exceptionPayment.approvedAt': now, 'exceptionPayment.approvedBy': req.user._id, 'exceptionPayment.approvedByName': req.user.name, 'exceptionPayment.approvalNotes': 'Known person (patient tag): payment waived' },
        $push: { events: { at: now, action: 'Exception payment approved', details: 'Patient tagged Known person: payment waived', byName: req.user.name, byRole: req.user.role } },
      },
    );
  }
  await populateAssignments(patient);
  await patient.populate('stages.postCounselor', 'name');
  res.status(200).json({ success: true, patient: formatPatient(patient, req.user, { includeActivity: true }) });
});

// @route   GET /api/patients/tagged/:tag
// The patients with a tag, active and inactive (a PCC: only the ones they can open). Newest tag first.
const listTaggedPatients = asyncHandler(async (req, res) => {
  const tag = String(req.params.tag || '').trim();
  if (!PATIENT_TAGS[tag]) return res.status(400).json({ success: false, message: 'Unknown tag' });
  const rows = await Patient.find({ tags: tag })
    .select('patientName patientCode category currentStage isActive approvalStatus inactivatedAt assignedDoctor assignedPsychologist tagMeta')
    .populate('assignedDoctor', 'name').lean();
  const patients = rows.filter((p) => canAccessPatient(req.user, p)).map((p) => ({
    id: String(p._id), patientName: p.patientName, patientCode: p.patientCode || '', category: p.category, categoryLabel: CATEGORY_LABELS[p.category] || '',
    currentStage: p.currentStage || 1, isActive: p.isActive !== false, inactivatedAt: p.inactivatedAt || null,
    pccName: p.assignedDoctor?.name || '', taggedAt: p.tagMeta?.[tag]?.at || null, taggedByName: p.tagMeta?.[tag]?.byName || '',
  })).sort((a, b) => new Date(b.taggedAt || 0) - new Date(a.taggedAt || 0));
  res.json({ success: true, tag, label: PATIENT_TAGS[tag], patients, total: patients.length, active: patients.filter((p) => p.isActive).length });
});

// @desc    Update one or more fields on a patient (used by inline editing on the details page)
// @route   PATCH /api/patients/:id
// @access  Private/Admin, Manager, Post Counselor, Psychologist, Assistant Doctor (scoped); Receptionist assignments only
const updatePatient = asyncHandler(async (req, res) => {
  if (req.user.role === ROLES.IN_TRANSIT) {
    const assignmentFields = new Set(['assignedDoctor', 'assignedPsychologist']);
    const hasDisallowedField = Object.keys(req.body || {}).some((key) => !assignmentFields.has(key));
    if (hasDisallowedField || Object.keys(req.body || {}).length === 0) {
      return res.status(403).json({ success: false, message: 'In Transit can only assign the PCC or Psychologist here' });
    }
  }
  const {
    patientCode,
    patientName,
    category,
    age,
    number,
    guardianName,
    alternateNumber,
    patientHistoryBy,
    relativeName,
    currentStage,
    assignedDoctor,
    assignedPsychologist,
  } = req.body;

  const patient = await Patient.findById(req.params.id);
  if (!patient) {
    return res.status(404).json({ success: false, message: 'Patient not found' });
  }

  // A PCC may give any approved patient to another PCC (only the PCC is sent then), not only their own.
  const pccHandover = req.user.role === ROLES.ASSISTANT_DOCTOR && Object.keys(req.body || {}).length === 1 && req.body.assignedDoctor !== undefined
    && (patient.approvalStatus || 'approved') !== 'pending';
  if (!pccHandover && !canAccessPatient(req.user, patient)) {
    return res.status(403).json({ success: false, message: 'This patient is not assigned to you' });
  }
  const nameBefore = patient.patientName;

  const identityFields = ['patientCode', 'patientName', 'category'];
  const hasNonIdentityUpdate = Object.keys(req.body || {}).some((key) => !identityFields.includes(key));
  if (req.user.role === ROLES.PSYCHOLOGIST && hasNonIdentityUpdate) {
    return res.status(403).json({ success: false, message: 'Psychologist cannot edit patient details' });
  }

  const updateField = (fieldKey, nextValue, label) => {
    if (nextValue === undefined || sameValue(patient[fieldKey], nextValue)) return;
    const previousValue = patient[fieldKey] || 'Blank';
    patient[fieldKey] = nextValue;
    addActivity(patient, req.user, `${label} updated`, `From "${previousValue}" to "${nextValue || 'Blank'}"`);
  };

  if (patientCode !== undefined) {
    if (!canEditPatientIdentity(req.user)) {
      return res.status(403).json({ success: false, message: 'You do not have permission to edit Patient ID' });
    }
    const normalizedPatientCode = String(patientCode || '').trim().toUpperCase();
    if (!normalizedPatientCode) {
      return res.status(400).json({ success: false, message: 'Patient ID is required' });
    }
    if (!sameValue(patient.patientCode, normalizedPatientCode)) {
      const existingCode = await Patient.findOne({ patientCode: normalizedPatientCode, _id: { $ne: patient._id } });
      if (existingCode) {
        return res.status(400).json({ success: false, message: 'Patient ID already exists' });
      }
      updateField('patientCode', normalizedPatientCode, 'Patient ID');
    }
  }

  if (patientName !== undefined && !canEditPatientIdentity(req.user)) {
    return res.status(403).json({ success: false, message: 'You do not have permission to edit Patient name' });
  }
  updateField('patientName', patientName, 'Patient name');

  if (category !== undefined) {
    if (!canEditPatientIdentity(req.user)) {
      return res.status(403).json({ success: false, message: 'You do not have permission to edit patient category' });
    }
    if (!ALL_CATEGORIES.includes(category)) {
      return res.status(400).json({ success: false, message: 'Invalid patient category' });
    }
    updateField('category', category, 'Patient category');
  }

  // The profile age is the patient's age now: phases bought earlier keep the age they had, the current phase takes the new one.
  if (age !== undefined && cleanAge(age) && !sameValue(cleanAge(patient.age), cleanAge(age))) {
    freezePhaseAges(patient);
    const current = (patient.stages || []).find((s) => s.number === (patient.currentStage || 1));
    if (current) current.age = cleanAge(age);
  }
  updateField('age', age, 'Age');
  for (const [key, label, max] of [['centerName', 'Center name', 120], ['centerId', 'Center ID', 80]]) {
    const value = req.body[key];
    if (value !== undefined) {
      if (typeof value !== 'string' || value.trim().length > max) return res.status(400).json({ message: `${label} must be text up to ${max} characters` });
      updateField(key, value.trim(), label);
    }
  }
  for (const definition of PROFILE_FIELDS) {
    const raw = req.body[definition.key];
    if (raw === undefined) continue;
    if (typeof raw !== 'string') return res.status(400).json({ success: false, message: `${definition.label} must be text` });
    const value = cleanProfileValue(definition, raw);
    if (raw.trim() && !value) return res.status(400).json({ success: false, message: `Enter a valid ${definition.label.toLowerCase()}` });
    updateField(definition.key, value, definition.label);
  }
  updateField('number', number, "Father's number");
  updateField('guardianName', guardianName, 'Father/Mother name');
  updateField('alternateNumber', alternateNumber, "Mother's number");
  if (patientHistoryBy !== undefined) {
    if (!patient.stages || patient.stages.length !== STAGES.length) {
      patient.stages = normalizeStages(patient.stages);
    }
    const firstPhase = patient.stages.find((stage) => stage.number === 1);
    const nextName = String(patientHistoryBy || '').trim();
    const previousName = firstPhase.patientHistoryBy || patient.patientHistoryBy || '';
    if (!sameValue(previousName, nextName)) {
      addActivity(patient, req.user, 'Phase 1 patient history by updated', `From "${previousName || 'Blank'}" to "${nextName || 'Blank'}"`);
    }
    firstPhase.patientHistoryBy = nextName;
    patient.patientHistoryBy = '';
  }
  updateField('relativeName', relativeName, 'Relative name');

  if (currentStage !== undefined) {
    const stageNum = Number(currentStage);
    if (!STAGES.includes(stageNum)) {
      return res.status(400).json({ success: false, message: `Phase must be one of: ${STAGES.join(', ')}` });
    }
    if (!sameValue(patient.currentStage, stageNum)) {
      addActivity(patient, req.user, 'Current phase updated', `From ${STAGE_LABELS[patient.currentStage] || patient.currentStage} to ${STAGE_LABELS[stageNum]}`);
    }
    patient.currentStage = stageNum;
  }

  if (assignedDoctor !== undefined) {
    if (!PATIENT_PCC_CHANGE_ROLES.includes(req.user.role)) {
      return res.status(403).json({ success: false, message: 'Only the Admin, Manager, Doctor, In Transit or a PCC can change the PCC' });
    }
    if (!assignedDoctor && req.user.role === ROLES.ASSISTANT_DOCTOR) {
      return res.status(400).json({ success: false, message: 'Choose the PCC to give this patient to' });
    }
    if (!assignedDoctor) {
      if (patient.assignedDoctor) {
        addActivity(patient, req.user, 'PCC unassigned');
      }
      patient.assignedDoctor = null;
    } else {
      const doctor = await User.findOne({ _id: assignedDoctor, role: ROLES.ASSISTANT_DOCTOR, isActive: true });
      if (!doctor) {
        return res.status(400).json({ success: false, message: 'Select a valid, active PCC (Patient Care Coordinator)' });
      }
      if (!sameValue(patient.assignedDoctor, doctor._id)) {
        // Everything still to be done for the patient goes to the new PCC; what was done keeps who did it.
        const from = patient.assignedDoctor ? await User.findById(patient.assignedDoctor).select('name').lean() : null;
        patient.assignedDoctor = doctor._id;
        const moved = await require('../utils/pccHandover').handOverPatient({ patient, from, to: doctor, user: req.user });
        const parts = [moved.sessions ? `${moved.sessions} open Care Schedule session${moved.sessions === 1 ? '' : 's'}` : '', moved.explanations ? `${moved.explanations} medicine explanation${moved.explanations === 1 ? '' : 's'}` : ''].filter(Boolean);
        addActivity(patient, req.user, 'PCC assigned', `${from?.name ? `From ${from.name} to ` : ''}${doctor.name}${parts.length ? ` · moved to them: ${parts.join(', ')}` : ''}`);
      }
      patient.assignedDoctor = doctor._id;
    }
  }

  // The Psychologist role is retired: the stored psychologist stays on the patient as history and cannot be changed.
  if (assignedPsychologist !== undefined && String(assignedPsychologist || '') !== String(patient.assignedPsychologist || '')) {
    return res.status(400).json({ success: false, message: 'The Psychologist role has been retired; family sessions are handled by the PCC.' });
  }

  await patient.save();
  // A new name goes to the patient's purchase orders, medicine fulfilment jobs, Records Room ... too.
  if (!sameValue(nameBefore, patient.patientName)) {
    try { await require('../utils/patientNameCopies').syncPatientNameCopies(patient); }
    catch (error) { console.error(`Patient name not copied to the other records: ${error.message}`); }
  }
  await populateAssignments(patient);

  res.status(200).json({ success: true, patient: formatPatient(patient, req.user, { includeActivity: true }) });
});

// @desc    Update one stage's status/date/notes (used by the stage detail modal)
// @route   PATCH /api/patients/:id/stages/:number
// @access  Private/Admin, Manager, Post Counselor, Psychologist, Assistant Doctor (scoped)
const updatePatientStage = asyncHandler(async (req, res) => {
  const stageNum = parseInt(req.params.number, 10);
  if (!STAGES.includes(stageNum)) {
    return res.status(400).json({ success: false, message: 'Invalid phase number' });
  }

  const {
    status,
    date,
    notes,
    packageName,
    consultationDate,
    patientHistoryBy,
    age,
    purchaseOrder,
    totalAmount,
    postCounselor,
    medicineMonthsGiven,
    medicineExplainDate,
    medicineSupplyNote,
    medicineNextConnectDate,
    medicineNextConnectNote,
    medicineTakenDate,
    medicineFullyGiven,
    medicineConnectDone,
  } = req.body;
  if (status !== undefined && !ALL_STAGE_STATUSES.includes(status)) {
    return res.status(400).json({ success: false, message: `Status must be one of: ${ALL_STAGE_STATUSES.join(', ')}` });
  }

  const patient = await Patient.findById(req.params.id);
  if (!patient) {
    return res.status(404).json({ success: false, message: 'Patient not found' });
  }

  if (!canAccessPatient(req.user, patient)) {
    return res.status(403).json({ success: false, message: 'This patient is not assigned to you' });
  }

  if (!canEditPackageStage(req.user)) {
    const medicineFields = new Set([
      'patientHistoryBy', 'consultationDate',
      'medicineMonthsGiven', 'medicineExplainDate', 'medicineSupplyNote',
      'medicineNextConnectDate', 'medicineNextConnectNote', 'medicineTakenDate',
      'medicineFullyGiven', 'medicineConnectDone',
    ]);
    // Both can also mark a phase Not started / In progress / Completed (Care team list on Patient Details).
    const allowedFields = req.user.role === ROLES.MANAGER
      ? new Set(['patientHistoryBy', 'consultationDate', 'age', 'status'])
      : req.user.role === ROLES.ASSISTANT_DOCTOR ? new Set([...medicineFields, 'status']) : null;
    if (!allowedFields || !Object.keys(req.body).length ||
        Object.keys(req.body).some((key) => !allowedFields.has(key))) {
      return res.status(403).json({ success: false, message: 'You can only edit patient history by and medicine supply details for this phase' });
    }
  }

  // Backfill the full 6-entry array if this patient predates the stages field
  if (!patient.stages || patient.stages.length !== STAGES.length) {
    patient.stages = normalizeStages(patient.stages);
  }

  const stageEntry = patient.stages.find((s) => s.number === stageNum);
  if (stageEntry.transit?.enteredAt && !isAdminLike(req.user) && (medicineExplainDate !== undefined || ((status !== undefined || date !== undefined) && !stageEntry.transit.activatedAt))) {
    return res.status(409).json({ success: false, message: 'Use In Transit to schedule explanation and the assigned doctor completion page to start treatment' });
  }
  if (consultationDate !== undefined) {
    const nextDate = consultationDate || '';
    if (nextDate) {
      const parsedConsultationDate = new Date(`${nextDate}T00:00:00.000Z`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(nextDate) || Number.isNaN(parsedConsultationDate.getTime()) || parsedConsultationDate.toISOString().slice(0, 10) !== nextDate) {
        return res.status(400).json({ success: false, message: 'Invalid consultation date' });
      }
    }
    const previousDate = stageEntry.consultationDate ? stageEntry.consultationDate.toISOString().slice(0, 10) : '';
    if (previousDate !== nextDate) {
      addActivity(patient, req.user, `Phase ${stageNum} consultation date updated`, `From ${previousDate || 'Blank'} to ${nextDate || 'Blank'}`);
      stageEntry.consultationDate = nextDate || null;
    }
  }
  if (patientHistoryBy !== undefined) {
    const nextName = String(patientHistoryBy || '').trim();
    const previousName = stageEntry.patientHistoryBy || (stageNum === 1 ? patient.patientHistoryBy || '' : '');
    if (!sameValue(previousName, nextName)) {
      addActivity(patient, req.user, `Phase ${stageNum} patient history by updated`, `From "${previousName || 'Blank'}" to "${nextName || 'Blank'}"`);
    }
    stageEntry.patientHistoryBy = nextName;
    if (stageNum === 1) patient.patientHistoryBy = '';
  }
  if (age !== undefined) {
    const previousAge = phaseAge(patient, stageNum);
    if (!cleanAge(age)) return res.status(400).json({ success: false, message: 'Enter the age for this phase' });
    if (setPhaseAge(patient, stageEntry, age)) addActivity(patient, req.user, `Phase ${stageNum} age updated`, `From ${previousAge || 'Blank'} to ${cleanAge(age)}`);
  }
  if (status !== undefined && !sameValue(stageEntry.status, status)) {
    addActivity(patient, req.user, `Phase ${stageNum} status updated`, `From ${STAGE_STATUS_LABELS[stageEntry.status]} to ${STAGE_STATUS_LABELS[status]}`);
    stageEntry.status = status;
  }
  if (date !== undefined && !sameValue(stageEntry.date ? stageEntry.date.toISOString().slice(0, 10) : '', date || '')) {
    addActivity(patient, req.user, `Phase ${stageNum} date updated`, date || 'Cleared');
    stageEntry.date = date || null;
  }
  if (notes !== undefined && !sameValue(stageEntry.notes, notes)) {
    addActivity(patient, req.user, `Phase ${stageNum} notes updated`, notes || 'Cleared');
    stageEntry.notes = notes;
  }
  if (packageName !== undefined && !sameValue(stageEntry.packageName, packageName)) {
    addActivity(patient, req.user, `Phase ${stageNum} package updated`, packageName || 'Cleared');
    stageEntry.packageName = packageName;
  }
  if (purchaseOrder !== undefined) {
    const nextPurchaseOrder = String(purchaseOrder || '').trim().replace(/\s+/g, ' ');
    if (nextPurchaseOrder.length > 80) return res.status(400).json({ success: false, message: 'Purchase order must be 80 characters or fewer' });
    if (!sameValue(stageEntry.purchaseOrder, nextPurchaseOrder)) addActivity(patient, req.user, `Phase ${stageNum} purchase order updated`, nextPurchaseOrder || 'Cleared');
    stageEntry.purchaseOrder = nextPurchaseOrder;
  }
  if (totalAmount !== undefined) {
    const nextTotalAmount = Math.max(Number(totalAmount) || 0, 0);
    if (!sameValue(stageEntry.totalAmount, nextTotalAmount)) {
      addActivity(patient, req.user, `Phase ${stageNum} total amount updated`, `From ${stageEntry.totalAmount || 0} to ${nextTotalAmount}`);
    }
    stageEntry.totalAmount = nextTotalAmount;
  }
  if (postCounselor !== undefined) {
    if (!isAdminLike(req.user)) {
      return res.status(403).json({ success: false, message: 'Only Admin or Manager can update phase post counselor' });
    }
    if (!postCounselor) {
      if (stageEntry.postCounselor) {
        addActivity(patient, req.user, `Phase ${stageNum} post counselor cleared`);
      }
      stageEntry.postCounselor = null;
    } else {
      const counselor = await User.findOne({ _id: postCounselor, role: ROLES.POST_COUNSELOR, isActive: true });
      if (!counselor) {
        return res.status(400).json({ success: false, message: 'Select a valid, active Post Counselor' });
      }
      if (!sameValue(stageEntry.postCounselor, counselor._id)) {
        addActivity(patient, req.user, `Phase ${stageNum} post counselor updated`, counselor.name);
      }
      stageEntry.postCounselor = counselor._id;
    }
  }
  if (medicineMonthsGiven !== undefined) {
    const nextMonths = Math.max(Number(medicineMonthsGiven) || 0, 0);
    if (!sameValue(stageEntry.medicineMonthsGiven, nextMonths)) {
      addActivity(patient, req.user, `Phase ${stageNum} medicine months updated`, `From ${stageEntry.medicineMonthsGiven || 0} to ${nextMonths}`);
    }
    stageEntry.medicineMonthsGiven = nextMonths;
  }
  if (medicineExplainDate !== undefined) {
    const previousDate = stageEntry.medicineExplainDate ? stageEntry.medicineExplainDate.toISOString().slice(0, 10) : '';
    const nextDate = medicineExplainDate || '';
    if (!sameValue(previousDate, nextDate)) {
      addActivity(patient, req.user, `Phase ${stageNum} medicine explain date updated`, nextDate || 'Cleared');
    }
    stageEntry.medicineExplainDate = medicineExplainDate || null;
  }
  if (medicineSupplyNote !== undefined && !sameValue(stageEntry.medicineSupplyNote, medicineSupplyNote)) {
    addActivity(patient, req.user, `Phase ${stageNum} medicine supply note updated`, medicineSupplyNote || 'Cleared');
    stageEntry.medicineSupplyNote = medicineSupplyNote || '';
  }
  if (medicineNextConnectDate !== undefined) {
    const previousDate = stageEntry.medicineNextConnectDate ? stageEntry.medicineNextConnectDate.toISOString().slice(0, 10) : '';
    const nextDate = medicineNextConnectDate || '';
    if (!sameValue(previousDate, nextDate)) {
      addActivity(patient, req.user, `Phase ${stageNum} medicine next connect date updated`, nextDate || 'Cleared');
      if (stageEntry.medicineConnectDone) {
        addActivity(patient, req.user, `Phase ${stageNum} medicine connect reopened`, 'Next connect date changed');
      }
      stageEntry.medicineConnectDone = false;
      stageEntry.medicineConnectedAt = null;
      stageEntry.medicineConnectedByName = '';
    }
    stageEntry.medicineNextConnectDate = medicineNextConnectDate || null;
  }
  if (medicineNextConnectNote !== undefined && !sameValue(stageEntry.medicineNextConnectNote, medicineNextConnectNote)) {
    addActivity(patient, req.user, `Phase ${stageNum} medicine reminder note updated`, medicineNextConnectNote || 'Cleared');
    stageEntry.medicineNextConnectNote = medicineNextConnectNote || '';
  }
  if (medicineTakenDate !== undefined) {
    const previousDate = stageEntry.medicineTakenDate ? stageEntry.medicineTakenDate.toISOString().slice(0, 10) : '';
    const nextDate = medicineTakenDate || '';
    if (!sameValue(previousDate, nextDate)) {
      addActivity(patient, req.user, `Phase ${stageNum} medicine taken date updated`, nextDate || 'Cleared');
    }
    stageEntry.medicineTakenDate = medicineTakenDate || null;
  }
  if (medicineFullyGiven !== undefined) {
    const nextFullyGiven = medicineFullyGiven === true || medicineFullyGiven === 'true';
    if (Boolean(stageEntry.medicineFullyGiven) !== nextFullyGiven) {
      addActivity(patient, req.user, `Phase ${stageNum} medicine supply status updated`, nextFullyGiven ? 'Medicine fully given' : 'Medicine not fully given');
    }
    stageEntry.medicineFullyGiven = nextFullyGiven;
  }
  if (medicineConnectDone !== undefined) {
    const nextConnectDone = medicineConnectDone === true || medicineConnectDone === 'true';
    if (Boolean(stageEntry.medicineConnectDone) !== nextConnectDone) {
      addActivity(
        patient,
        req.user,
        `Phase ${stageNum} medicine connect ${nextConnectDone ? 'marked connected' : 'reopened'}`,
        nextConnectDone ? `Connected by ${req.user.name}` : 'Marked not connected',
      );
    }
    stageEntry.medicineConnectDone = nextConnectDone;
    stageEntry.medicineConnectedAt = nextConnectDone ? new Date() : null;
    stageEntry.medicineConnectedByName = nextConnectDone ? req.user.name : '';
  }

  await patient.save();
  await populateAssignments(patient);

  res.status(200).json({ success: true, patient: formatPatient(patient, req.user, { includeActivity: true }) });
});

// @desc    Log a payment made towards a stage's package (adds to, never overwrites, the running total)
// @route   POST /api/patients/:id/stages/:number/payments
// @access  Private/Admin, Manager, Post Counselor, Psychologist, Assistant Doctor (scoped)
const addStagePayment = asyncHandler(async (req, res) => {
  const stageNum = parseInt(req.params.number, 10);
  if (!STAGES.includes(stageNum)) {
    return res.status(400).json({ success: false, message: 'Invalid phase number' });
  }

  // "Card" on the form: saved as online + paid by card, with its card charge in its own field (utils/cardCharge).
  const cardMode = readCardMode(req.body.paymentMode, req.body.paidByCard);
  req.body.paymentMode = cardMode.paymentMode;
  const isOnline = (req.body.paymentMode || PAYMENT_MODES.ONLINE) === PAYMENT_MODES.ONLINE;
  const split = req.body.paymentMode === PAYMENT_MODES.SPLIT ? resolveSplit(req.body.splits) : null;
  const utrs = resolveUtrs({ entries: isOnline ? parseUtrEntries(req.body.utrEntries) : [], amount: Number(req.body.amount), utr: req.body.utr, transactionId: req.body.transactionId });
  const amountNum = split ? split.amount : Number(utrs.amount);
  if (!amountNum || amountNum <= 0) {
    return res.status(400).json({ success: false, message: 'Enter a valid payment amount' });
  }

  const paymentMode = req.body.paymentMode || PAYMENT_MODES.ONLINE;
  if (!ALL_PAYMENT_MODES.includes(paymentMode)) {
    return res.status(400).json({ success: false, message: `Payment mode must be one of: ${ALL_PAYMENT_MODES.join(', ')}` });
  }

  const patient = await Patient.findById(req.params.id);
  if (!patient) {
    return res.status(404).json({ success: false, message: 'Patient not found' });
  }

  if (!canAddStagePayment(req.user)) {
    return res.status(403).json({ success: false, message: 'You do not have access to add payments' });
  }

  if (!canAccessPatient(req.user, patient)) {
    return res.status(403).json({ success: false, message: 'This patient is not assigned to you' });
  }

  if (!patient.stages || patient.stages.length !== STAGES.length) {
    patient.stages = normalizeStages(patient.stages);
  }

  const stageEntry = patient.stages.find((s) => s.number === stageNum);
  // A phase with several POs: the payment is added for the PO it pays (Patient Details > the PO's section).
  let forPo = null;
  if (req.body.purchaseOrderId) {
    const PurchaseOrder = require('../models/PurchaseOrder');
    forPo = mongoose.Types.ObjectId.isValid(String(req.body.purchaseOrderId)) ? await PurchaseOrder.findOne({ _id: req.body.purchaseOrderId, patient: patient._id, phase: stageNum }).select('poNumber').lean() : null;
    if (!forPo) return res.status(400).json({ success: false, message: 'That purchase order is not in this phase' });
  }
  // The card charge never goes into the amount: the balance goes down by the amount only.
  const card = resolveCardCharge({ paymentMode, paidByCard: cardMode.paidByCard, amount: amountNum, splits: split?.splits, cardCharge: req.body.cardCharge });
  const screenshotFiles = toFileItems(filesFromRequest(req), 'payments');
  const bank = await resolvePayToBank(paymentMode, req.body.payToBank);
  stageEntry.payments.push({
    amount: amountNum,
    paidByCard: card.paidByCard,
    cardCharge: card.cardCharge,
    date: req.body.date || new Date(),
    paymentMode,
    payToBank: bank.payToBank,
    payToBankName: bank.payToBankName,
    utr: paymentMode === PAYMENT_MODES.ONLINE ? utrs.utr : split ? split.utr : '',
    transactionId: paymentMode === PAYMENT_MODES.ONLINE ? utrs.transactionId : '',
    utrEntries: paymentMode === PAYMENT_MODES.ONLINE ? utrs.utrEntries : [],
    receivedBy: paymentMode === PAYMENT_MODES.CASH ? req.body.receivedBy || '' : split ? split.receivedBy : '',
    splits: split ? split.splits : [],
    notes: String(req.body.notes || '').trim(),
    screenshotUrl: screenshotFiles[0]?.url || null,
    screenshotFiles,
    recordedByName: req.user.name,
    recordedBy: req.user._id,
    approvalStatus: 'pending',
  });
  addActivity(
    patient,
    req.user,
    `Payment added for Phase ${stageNum}${forPo ? ` (${forPo.poNumber})` : ''}`,
    `${amountNum} via ${split ? `split: ${splitText(split)}` : card.paidByCard ? 'Card' : PAYMENT_MODE_LABELS[paymentMode]}${chargeText(card.cardCharge)}${utrs.utrEntries.length ? ` (${utrs.utrEntries.length} transfers: ${utrs.utr})` : ''} — pending accounts approval${req.body.notes ? ` | Note: ${String(req.body.notes).trim()}` : ''}`
  );

  await patient.save();
  if (forPo) await linkPaymentToPo(forPo._id, stageEntry.payments[stageEntry.payments.length - 1]._id);
  await populateAssignments(patient);

  res.status(200).json({ success: true, patient: formatPatient(patient, req.user, { includeActivity: true }) });
});

// @desc    Edit a payment entry.
// @route   PATCH /api/patients/:id/stages/:number/payments/:paymentId
// @access  Private/Admin, Post Counselor
const updateStagePayment = asyncHandler(async (req, res) => {
  const stageNum = parseInt(req.params.number, 10);
  if (!STAGES.includes(stageNum)) {
    return res.status(400).json({ success: false, message: 'Invalid phase number' });
  }

  const patient = await Patient.findById(req.params.id);
  if (!patient) {
    return res.status(404).json({ success: false, message: 'Patient not found' });
  }

  if (!patient.stages || patient.stages.length !== STAGES.length) {
    patient.stages = normalizeStages(patient.stages);
  }

  const stageEntry = patient.stages.find((s) => s.number === stageNum);
  const payment = stageEntry.payments.id(req.params.paymentId);
  if (!payment) {
    return res.status(404).json({ success: false, message: 'Payment not found' });
  }

  if (payment.approvalStatus !== 'pending') {
    return res.status(409).json({ success: false, message: 'Approved or cancelled payments cannot be edited. Use cancellation or refund.' });
  }

  const editCardMode = readCardMode(req.body.paymentMode, req.body.paidByCard);
  req.body.paymentMode = editCardMode.paymentMode;
  const editOnline = (req.body.paymentMode || PAYMENT_MODES.ONLINE) === PAYMENT_MODES.ONLINE;
  const editSplit = req.body.paymentMode === PAYMENT_MODES.SPLIT ? resolveSplit(req.body.splits) : null;
  const editUtrs = resolveUtrs({ entries: editOnline ? parseUtrEntries(req.body.utrEntries) : [], amount: Number(req.body.amount), utr: req.body.utr, transactionId: req.body.transactionId });
  const amountNum = editSplit ? editSplit.amount : Number(editUtrs.amount);
  if (!amountNum || amountNum <= 0) {
    return res.status(400).json({ success: false, message: 'Enter a valid payment amount' });
  }

  const paymentMode = req.body.paymentMode || PAYMENT_MODES.ONLINE;
  if (!ALL_PAYMENT_MODES.includes(paymentMode)) {
    return res.status(400).json({ success: false, message: `Payment mode must be one of: ${ALL_PAYMENT_MODES.join(', ')}` });
  }

  const editCard = resolveCardCharge({ paymentMode, paidByCard: editCardMode.paidByCard, amount: amountNum, splits: editSplit?.splits, cardCharge: req.body.cardCharge });
  const previousSummary = `${payment.amount || 0} via ${modeLabelOf(payment)}${chargeText(payment.cardCharge)}${payment.notes ? ` | Note: ${payment.notes}` : ''}`;
  payment.amount = amountNum;
  payment.paidByCard = editCard.paidByCard;
  payment.cardCharge = editCard.cardCharge;
  payment.date = req.body.date || payment.date || new Date();
  payment.paymentMode = paymentMode;
  const bank = await resolvePayToBank(paymentMode, req.body.payToBank);
  payment.payToBank = bank.payToBank;
  payment.payToBankName = bank.payToBankName;
  payment.utr = paymentMode === PAYMENT_MODES.ONLINE ? editUtrs.utr : editSplit ? editSplit.utr : '';
  payment.transactionId = paymentMode === PAYMENT_MODES.ONLINE ? editUtrs.transactionId : '';
  payment.utrEntries = paymentMode === PAYMENT_MODES.ONLINE ? editUtrs.utrEntries : [];
  payment.receivedBy = paymentMode === PAYMENT_MODES.CASH ? req.body.receivedBy || '' : editSplit ? editSplit.receivedBy : '';
  payment.splits = editSplit ? editSplit.splits : [];
  payment.notes = String(req.body.notes || '').trim();
  payment.editedByName = req.user.name;
  payment.editedAt = new Date();
  const screenshotFiles = toFileItems(filesFromRequest(req), 'payments');
  if (screenshotFiles.length) {
    payment.screenshotUrl = screenshotFiles[0].url;
    payment.screenshotFiles = mergeFileItems(payment.screenshotFiles || [], screenshotFiles);
  }

  addActivity(
    patient,
    req.user,
    `Payment edited for Phase ${stageNum}`,
    `From ${previousSummary} to ${amountNum} via ${editSplit ? `split: ${splitText(editSplit)}` : editCard.paidByCard ? 'Card' : PAYMENT_MODE_LABELS[paymentMode]}${chargeText(editCard.cardCharge)}${payment.notes ? ` | Note: ${payment.notes}` : ''}`
  );

  await patient.save();
  await populateAssignments(patient);

  res.status(200).json({ success: true, patient: formatPatient(patient, req.user, { includeActivity: true }) });
});

// @desc    Delete a payment entry from a phase
// @route   DELETE /api/patients/:id/stages/:number/payments/:paymentId
// @access  Private/Admin
const deleteStagePayment = asyncHandler(async (req, res) => {
  const stageNum = parseInt(req.params.number, 10);
  if (!STAGES.includes(stageNum)) {
    return res.status(400).json({ success: false, message: 'Invalid phase number' });
  }

  const patient = await Patient.findById(req.params.id);
  if (!patient) {
    return res.status(404).json({ success: false, message: 'Patient not found' });
  }

  const stageEntry = patient.stages?.find((stage) => stage.number === stageNum);
  const payment = stageEntry?.payments.id(req.params.paymentId);
  if (!payment) {
    return res.status(404).json({ success: false, message: 'Payment not found' });
  }

  if (payment.refunds?.length) {
    return res.status(409).json({ success: false, message: 'Payments with refund history cannot be deleted.' });
  }

  const details = `${payment.amount} via ${PAYMENT_MODE_LABELS[payment.paymentMode] || payment.paymentMode} (payment ID: ${payment._id})`;
  const screenshotUrls = [payment.screenshotUrl, ...(payment.screenshotFiles || []).map((file) => file.url)].filter(Boolean);
  payment.deleteOne();
  addActivity(patient, req.user, `Payment deleted for Phase ${stageNum}`, details);
  await patient.save();
  await Promise.all([...new Set(screenshotUrls)].map(deleteUploadedFileByUrl));
  await populateAssignments(patient);

  res.status(200).json({ success: true, patient: formatPatient(patient, req.user, { includeActivity: true }) });
});

// @desc    Approve one payment entry so it counts as accounts-verified — this is the
//          per-payment approval that keeps firing for an existing, already-approved
//          patient every time a new payment comes in on any stage.
// @route   PATCH /api/patients/:id/stages/:number/payments/:paymentId/approve
// @access  Private/Admin, Doctor, Receptionist
const approveStagePayment = asyncHandler(async (req, res) => {
  if (!canReviewPatientApproval(req.user)) {
    return res.status(403).json({ success: false, message: 'Only Admin, Doctor or In Transit can approve a payment' });
  }

  const stageNum = parseInt(req.params.number, 10);
  if (!STAGES.includes(stageNum)) {
    return res.status(400).json({ success: false, message: 'Invalid phase number' });
  }

  const patient = await Patient.findById(req.params.id);
  if (!patient) {
    return res.status(404).json({ success: false, message: 'Patient not found' });
  }

  if (!patient.stages || patient.stages.length !== STAGES.length) {
    patient.stages = normalizeStages(patient.stages);
  }

  const stageEntry = patient.stages.find((s) => s.number === stageNum);
  const payment = stageEntry?.payments.id(req.params.paymentId);
  if (!payment) {
    return res.status(404).json({ success: false, message: 'Payment not found' });
  }

  if (payment.approvalStatus !== 'pending') {
    return res.status(400).json({ success: false, message: 'Only pending payments can be approved' });
  }

  payment.approvalStatus = 'approved';
  payment.approvedByName = req.user.name;
  payment.approvedAt = new Date();
  addActivity(
    patient,
    req.user,
    `Payment approved for Phase ${stageNum}`,
    `${payment.amount} via ${PAYMENT_MODE_LABELS[payment.paymentMode] || payment.paymentMode}`
  );

  await patient.save();
  await populateAssignments(patient);
  await patient.populate('stages.postCounselor', 'name');

  res.status(200).json({ success: true, patient: formatPatient(patient, req.user, { includeActivity: true }) });
});

const findPaymentForFinancialAction = async (req, res) => {
  const stageNum = Number(req.params.number);
  if (!STAGES.includes(stageNum)) {
    res.status(400).json({ success: false, message: 'Invalid phase number' });
    return null;
  }
  const patient = await Patient.findById(req.params.id);
  if (!patient) {
    res.status(404).json({ success: false, message: 'Patient not found' });
    return null;
  }
  const payment = patient.stages?.find((stage) => stage.number === stageNum)?.payments.id(req.params.paymentId);
  if (!payment) {
    res.status(404).json({ success: false, message: 'Payment not found' });
    return null;
  }
  return { patient, payment, stageNum };
};

const saveFinancialPatient = async (patient, res) => {
  // Force a version check for scalar status updates as well as refund array changes.
  patient.increment();
  try {
    await patient.save();
    return true;
  } catch (error) {
    if (error.name !== 'VersionError') throw error;
    res.status(409).json({ success: false, message: 'This payment changed while you were working. Refresh before retrying.' });
    return false;
  }
};

// Cancelled payments the signed-in user added (by id; older payments by name) and has not marked checked yet, from the
// last 30 days - shown as red alerts on the Patients page and on that patient's page. Not when they cancelled it themselves.
const CANCEL_ALERT_DAYS = 30;
const cancelAlertRecipient = (pay, user) => (pay.recordedBy ? String(pay.recordedBy) === String(user._id) : Boolean(pay.recordedByName) && pay.recordedByName === user.name);
const getPaymentCancelAlerts = asyncHandler(async (req, res) => {
  const since = new Date(Date.now() - CANCEL_ALERT_DAYS * 86400000);
  const mine = { $or: [{ recordedBy: req.user._id }, { recordedBy: null, recordedByName: req.user.name }] };
  const filter = { 'stages.payments': { $elemMatch: { approvalStatus: 'cancelled', cancelledAt: { $gte: since }, cancelAlertCheckedAt: null, ...mine } } };
  if (req.query.patientId && mongoose.Types.ObjectId.isValid(String(req.query.patientId))) filter._id = req.query.patientId;
  const patients = await Patient.find(filter).select('patientName patientCode stages.number stages.payments').lean();
  const alerts = [];
  for (const patient of patients) for (const stage of patient.stages || []) for (const pay of stage.payments || []) {
    if (pay.approvalStatus !== 'cancelled' || pay.cancelAlertCheckedAt || !pay.cancelledAt || new Date(pay.cancelledAt) < since) continue;
    if (!cancelAlertRecipient(pay, req.user) || pay.cancelledByName === req.user.name) continue;
    alerts.push({
      patientId: String(patient._id), patientName: patient.patientName, patientCode: patient.patientCode || '', phase: stage.number, paymentId: String(pay._id),
      amount: pay.amount, paymentMode: pay.paymentMode || 'online', utr: pay.utr || '', receivedBy: pay.receivedBy || '', date: pay.date,
      cancelledByName: pay.cancelledByName || '', cancelledAt: pay.cancelledAt, reason: pay.cancellationReason || '',
    });
  }
  alerts.sort((a, b) => new Date(b.cancelledAt) - new Date(a.cancelledAt));
  res.json({ success: true, alerts });
});

// @route PATCH /api/patients/:id/stages/:number/payments/:paymentId/cancel-alert   The person who added it (or the admin) marks it checked.
const checkPaymentCancelAlert = asyncHandler(async (req, res) => {
  const patient = await Patient.findById(req.params.id);
  if (!patient) return res.status(404).json({ success: false, message: 'Patient not found' });
  const stage = (patient.stages || []).find((s) => s.number === parseInt(req.params.number, 10));
  const pay = stage?.payments.id(req.params.paymentId);
  if (!pay || pay.approvalStatus !== 'cancelled') return res.status(404).json({ success: false, message: 'Cancelled payment not found' });
  if (!isAdminLike(req.user) && !cancelAlertRecipient(pay, req.user)) return res.status(403).json({ success: false, message: 'Only the person who added this payment marks it checked' });
  if (!pay.cancelAlertCheckedAt) {
    pay.cancelAlertCheckedAt = new Date();
    pay.cancelAlertCheckedByName = req.user.name;
    addActivity(patient, req.user, `Cancelled payment checked for Phase ${stage.number}`, `${pay.amount} | cancelled by ${pay.cancelledByName}`);
    await patient.save();
  }
  res.json({ success: true });
});

const cancelStagePayment = asyncHandler(async (req, res) => {
  const found = await findPaymentForFinancialAction(req, res);
  if (!found) return;
  const { patient, payment, stageNum } = found;
  const reason = String(req.body.reason || '').trim();
  if (!reason) return res.status(400).json({ success: false, message: 'Cancellation reason is required' });
  if (payment.approvalStatus === 'cancelled') return res.status(409).json({ success: false, message: 'Payment is already cancelled' });
  if (payment.refunds?.length) return res.status(409).json({ success: false, message: 'Payment with a refund cannot be cancelled' });
  payment.approvalStatus = 'cancelled';
  payment.cancelledByName = req.user.name;
  payment.cancelledAt = new Date();
  payment.cancellationReason = reason;
  addActivity(patient, req.user, `Payment cancelled for Phase ${stageNum}`, `${payment.amount} | Reason: ${reason}`);
  if (!await saveFinancialPatient(patient, res)) return;
  await populateAssignments(patient);
  res.json({ success: true, patient: formatPatient(patient, req.user, { includeActivity: true }) });
});

const initiatePaymentRefund = asyncHandler(async (req, res) => {
  let patient;
  let candidates;
  if (req.params.paymentId) {
    const found = await findPaymentForFinancialAction(req, res);
    if (!found) return;
    patient = found.patient;
    if (!isApprovedPayment(found.payment)) return res.status(409).json({ success: false, message: 'Only approved payments can be refunded' });
    candidates = [{ payment: found.payment, stageNum: found.stageNum }];
  } else {
    patient = await Patient.findById(req.params.id);
    if (!patient) return res.status(404).json({ success: false, message: 'Patient not found' });
    candidates = (patient.stages || []).flatMap((stage) => (stage.payments || [])
      .filter(isApprovedPayment).map((payment) => ({ payment, stageNum: stage.number })));
  }
  const amount = Number(req.body.amount);
  const reason = String(req.body.reason || '').trim();
  if (!Number.isFinite(amount) || amount <= 0 || Math.abs(Math.round(amount * 100) - amount * 100) > 0.000001) {
    return res.status(400).json({ success: false, message: 'Enter a valid refund amount with at most two decimal places' });
  }
  if (!reason) return res.status(400).json({ success: false, message: 'Refund reason is required' });
  const available = candidates.map((entry) => ({ ...entry, cents: Math.max(0,
    Math.round(Number(entry.payment.amount) * 100) - (entry.payment.refunds || []).reduce((sum, refund) => sum + Math.round(Number(refund.amount) * 100), 0)) }));
  const totalCents = available.reduce((sum, entry) => sum + entry.cents, 0);
  let remainingCents = Math.round(amount * 100);
  if (remainingCents > totalCents) {
    return res.status(409).json({ success: false, message: 'Refund exceeds the remaining refundable amount' });
  }
  if (req.body.refundMode === 'full' && remainingCents !== totalCents) {
    return res.status(409).json({ success: false, message: 'Available refund amount changed. Refresh and try again.' });
  }
  const proofFiles = toFileItems(filesFromRequest(req), 'payments');
  for (const { payment, stageNum, cents } of available) {
    const allocated = Math.min(remainingCents, cents);
    if (allocated <= 0) continue;
    payment.refunds.push({ amount: allocated / 100, reason, initiatedByName: req.user.name, proofFiles });
    addActivity(patient, req.user, `Refund initiated for Phase ${stageNum}`, `${allocated / 100} against payment ${payment._id} | Reason: ${reason}`);
    remainingCents -= allocated;
  }
  if (!await saveFinancialPatient(patient, res)) return;
  await populateAssignments(patient);
  res.json({ success: true, patient: formatPatient(patient, req.user, { includeActivity: true }) });
});

const updatePaymentRefund = asyncHandler(async (req, res) => {
  const found = await findPaymentForFinancialAction(req, res);
  if (!found) return;
  const { patient, payment, stageNum } = found;
  const refund = payment.refunds.id(req.params.refundId);
  if (!refund) return res.status(404).json({ success: false, message: 'Refund not found' });
  const action = req.body.action;
  if (action === 'pay' && refund.status === 'initiated') {
    const mode = req.body.paymentMode;
    const reference = String(req.body.referenceNumber || '').trim();
    if (!['cash', 'online'].includes(mode)) return res.status(400).json({ success: false, message: 'Select a payout mode' });
    refund.status = 'paid';
    refund.paymentMode = mode;
    refund.referenceNumber = reference;
    refund.proofFiles = mergeFileItems(refund.proofFiles || [], toFileItems(filesFromRequest(req), 'payments'));
    refund.payoutNote = String(req.body.payoutNote || '').trim();
    refund.paidAt = new Date();
    refund.paidByName = req.user.name;
    addActivity(patient, req.user, `Refund paid for Phase ${stageNum}`, `${refund.amount} against payment ${payment._id} | ${mode}${reference ? ` | ${reference}` : ''}`);
  } else if (action === 'settle' && refund.status === 'paid') {
    refund.status = 'settled';
    refund.settledAt = new Date();
    refund.settledByName = req.user.name;
    addActivity(patient, req.user, `Refund settled for Phase ${stageNum}`, `${refund.amount} against payment ${payment._id}`);
  } else {
    return res.status(409).json({ success: false, message: 'Invalid refund action for its current status' });
  }
  if (!await saveFinancialPatient(patient, res)) return;
  await populateAssignments(patient);
  res.json({ success: true, patient: formatPatient(patient, req.user, { includeActivity: true }) });
});

// @desc    Upload (or replace) the patient-record file for a stage
// @route   POST /api/patients/:id/stages/:number/record
// @access  Private/Admin, Manager, Post Counselor, Psychologist, Assistant Doctor (scoped)
const getUploadsFilePathFromUrl = (url) => {
  if (!url) return null;
  const relativePath = String(url).replace(/^\//, '');
  const uploadsRoot = path.resolve(__dirname, '../../uploads');
  const filePath = path.resolve(__dirname, '../..', relativePath);
  if (!filePath.toLowerCase().startsWith(`${uploadsRoot.toLowerCase()}${path.sep}`)) return null;
  return filePath;
};

const deleteUploadedFileByUrl = async (url) => {
  const filePath = getUploadsFilePathFromUrl(url);
  if (!filePath) return;
  try {
    await fs.promises.unlink(filePath);
  } catch (error) {
    if (error.code !== 'ENOENT') {
      console.warn(`Could not delete uploaded file ${filePath}: ${error.message}`);
    }
  }
};

const removeAttachmentReferences = (value, targetUrl) => {
  if (!value || typeof value !== 'object') return 0;
  let removed = 0;

  if (Array.isArray(value)) {
    for (let index = value.length - 1; index >= 0; index -= 1) {
      const item = value[index];
      if (item && typeof item === 'object' && item.url === targetUrl) {
        value.splice(index, 1);
        removed += 1;
      } else {
        removed += removeAttachmentReferences(item, targetUrl);
      }
    }
    return removed;
  }

  for (const [key, item] of Object.entries(value)) {
    if (key.toLowerCase().endsWith('url') && item === targetUrl) {
      value[key] = null;
      removed += 1;
    } else if (item && typeof item === 'object') {
      removed += removeAttachmentReferences(item, targetUrl);
    }
  }
  return removed;
};

const hasAttachmentReference = (value, targetUrl) => {
  if (!value || typeof value !== 'object') return false;
  if (Array.isArray(value)) {
    return value.some((item) => (item && typeof item === 'object' && item.url === targetUrl)
      || hasAttachmentReference(item, targetUrl));
  }
  return Object.entries(value).some(([key, item]) => (
    (key.toLowerCase().endsWith('url') && item === targetUrl)
    || (item && typeof item === 'object' && hasAttachmentReference(item, targetUrl))
  ));
};

const stageMedicineRequests = (stage) => [
  ...(stage.medicineRequest && stage.medicineRequest.status !== MEDICINE_STATUSES.NOT_REQUESTED
    ? [stage.medicineRequest] : []),
  ...(stage.medicineRequests || []),
];

const findStageMedicineRequest = (stage, requestId) => {
  if (!requestId || requestId === 'legacy') return stage.medicineRequest;
  return (stage.medicineRequests || []).find((request) => request.requestId === requestId);
};

// @desc    Remove a patient and records owned by that patient
// @route   DELETE /api/patients/:id
// @access  Private/Admin
const deletePatient = asyncHandler(async (req, res) => {
  const patient = await Patient.findById(req.params.id);
  if (!patient) {
    return res.status(404).json({ success: false, message: 'Patient not found' });
  }

  const calls = await CallLog.find({ patient: patient._id }).select('recordingFileUrl');
  const fileUrls = new Set(calls.map((call) => call.recordingFileUrl).filter(Boolean));
  const collectFiles = (value) => {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) return value.forEach(collectFiles);
    for (const [key, item] of Object.entries(value)) {
      if (key.toLowerCase().endsWith('url') && typeof item === 'string' && item.startsWith('/uploads/')) {
        fileUrls.add(item);
      } else if (item && typeof item === 'object') {
        collectFiles(item);
      }
    }
  };
  collectFiles(patient.toObject().stages);

  await AdviceRequest.deleteMany({ patient: patient._id });
  await DigitalMarketingReview.deleteMany({ patient: patient._id });
  await CallLog.deleteMany({ patient: patient._id });
  await Patient.deleteOne({ _id: patient._id });
  await Promise.all([...fileUrls].map(deleteUploadedFileByUrl));

  res.status(200).json({ success: true, message: 'Patient deleted' });
});

const regenerateStageRecordPdf = async (patient, stageEntry, stageNum) => {
  const scans = stageEntry.recordScanFiles || [];
  if (!scans.length) {
    await deleteUploadedFileByUrl(stageEntry.recordFileUrl);
    stageEntry.recordFileUrl = null;
    stageEntry.recordFileName = '';
    stageEntry.recordFiles = [];
    stageEntry.recordPdfPageCount = 0;
    stageEntry.recordPdfUpdatedAt = null;
    return;
  }

  const pdfFileName = `patient-${patient._id}-phase-${stageNum}-records.pdf`;
  const pdfPath = path.join(__dirname, '../../uploads/records', pdfFileName);
  const pdfImages = scans.map((file) => ({
    filePath: getUploadsFilePathFromUrl(file.url),
    uploadedAt: file.uploadedAt,
    uploadedByName: file.uploadedByName,
  }));
  await writeImagesPdf({ filePath: pdfPath, images: pdfImages });

  stageEntry.recordFileUrl = `/uploads/records/${pdfFileName}`;
  stageEntry.recordFileName = `Phase ${stageNum} scanned records (${scans.length} pages).pdf`;
  stageEntry.recordFiles = [{ url: stageEntry.recordFileUrl, fileName: stageEntry.recordFileName }];
  stageEntry.recordPdfPageCount = scans.length;
  stageEntry.recordPdfUpdatedAt = new Date();
};

// @desc    Delete one uploaded patient attachment without deleting its parent record
// @route   DELETE /api/patients/:id/attachments
// @access  Private/Admin
const deletePatientAttachment = asyncHandler(async (req, res) => {
  const targetUrl = String(req.body?.url || '').trim();
  if (!/^\/uploads\/[a-zA-Z0-9/_\-.]+$/.test(targetUrl) || !getUploadsFilePathFromUrl(targetUrl)) {
    return res.status(400).json({ success: false, message: 'Select a valid uploaded file' });
  }

  const patient = await Patient.findById(req.params.id);
  if (!patient) return res.status(404).json({ success: false, message: 'Patient not found' });

  if (!patient.stages || patient.stages.length !== STAGES.length) {
    patient.stages = normalizeStages(patient.stages);
  }

  for (const stage of patient.stages) {
    const scanIndex = (stage.recordScanFiles || []).findIndex((scan) => scan.url === targetUrl);
    if (scanIndex !== -1) {
      const [removedScan] = stage.recordScanFiles.splice(scanIndex, 1);
      await deleteUploadedFileByUrl(targetUrl);
      await regenerateStageRecordPdf(patient, stage, stage.number);
      addActivity(patient, req.user, `Record scan deleted for Phase ${stage.number}`, removedScan.fileName || 'Scanned page removed');
      await patient.save();
      await populateAssignments(patient);
      return res.json({ success: true, patient: formatPatient(patient, req.user, { includeActivity: true }) });
    }
    if (stage.recordFileUrl === targetUrl) {
      return res.status(409).json({ success: false, message: 'Delete the scanned pages individually so the record PDF can be rebuilt correctly' });
    }
  }

  const stages = patient.stages.map((stage) => stage.toObject?.() || stage);
  const removed = removeAttachmentReferences(stages, targetUrl);
  if (!removed) return res.status(404).json({ success: false, message: 'Attachment not found on this patient' });

  patient.stages = stages;
  addActivity(patient, req.user, 'Uploaded attachment deleted', path.basename(targetUrl));
  await patient.save();
  if (!hasAttachmentReference(patient.toObject().stages, targetUrl)) await deleteUploadedFileByUrl(targetUrl);
  await populateAssignments(patient);
  res.json({ success: true, patient: formatPatient(patient, req.user, { includeActivity: true }) });
});

const uploadStageRecord = asyncHandler(async (req, res) => {
  const stageNum = parseInt(req.params.number, 10);
  if (!STAGES.includes(stageNum)) {
    return res.status(400).json({ success: false, message: 'Invalid phase number' });
  }

  const uploadedFiles = filesFromRequest(req);
  if (!uploadedFiles.length) {
    return res.status(400).json({ success: false, message: 'No file uploaded' });
  }
  const invalidFile = uploadedFiles.find((file) => !['image/jpeg', 'image/png'].includes(file.mimetype));
  if (invalidFile) {
    return res.status(400).json({ success: false, message: 'Only JPG or PNG images can be scanned into patient record PDF' });
  }

  const patient = await Patient.findById(req.params.id);
  if (!patient) {
    return res.status(404).json({ success: false, message: 'Patient not found' });
  }

  if (!canAccessPatient(req.user, patient)) {
    return res.status(403).json({ success: false, message: 'This patient is not assigned to you' });
  }

  if (!canEditPatientRecords(req.user)) {
    return res.status(403).json({ success: false, message: 'You do not have access to edit patient records' });
  }

  if (!patient.stages || patient.stages.length !== STAGES.length) {
    patient.stages = normalizeStages(patient.stages);
  }

  const stageEntry = patient.stages.find((s) => s.number === stageNum);
  const uploadedItems = toFileItems(uploadedFiles, 'records').map((file) => ({
    ...file,
    uploadedAt: new Date(),
    uploadedByName: req.user.name,
  }));
  stageEntry.recordScanFiles = [...(stageEntry.recordScanFiles || []), ...uploadedItems];
  await regenerateStageRecordPdf(patient, stageEntry, stageNum);
  addActivity(
    patient,
    req.user,
    `Record scans appended for Phase ${stageNum}`,
    `${uploadedItems.length} page(s) added. Total ${stageEntry.recordScanFiles.length} page(s).`
  );

  await patient.save();
  await populateAssignments(patient);

  res.status(200).json({ success: true, patient: formatPatient(patient, req.user, { includeActivity: true }) });
});

const deleteStageRecordScan = asyncHandler(async (req, res) => {
  if (!canEditPatientRecords(req.user)) {
    return res.status(403).json({ success: false, message: 'You do not have access to edit patient records' });
  }

  const stageNum = parseInt(req.params.number, 10);
  if (!STAGES.includes(stageNum)) {
    return res.status(400).json({ success: false, message: 'Invalid phase number' });
  }

  const patient = await Patient.findById(req.params.id);
  if (!patient) {
    return res.status(404).json({ success: false, message: 'Patient not found' });
  }

  if (!canAccessPatient(req.user, patient)) {
    return res.status(403).json({ success: false, message: 'This patient is not assigned to you' });
  }

  if (!patient.stages || patient.stages.length !== STAGES.length) {
    patient.stages = normalizeStages(patient.stages);
  }

  const stageEntry = patient.stages.find((s) => s.number === stageNum);
  const scans = stageEntry.recordScanFiles || [];
  const scanIndex = scans.findIndex((scan) => String(scan._id) === String(req.params.scanId));
  if (scanIndex === -1) {
    return res.status(404).json({ success: false, message: 'Scanned page not found' });
  }

  const [removedScan] = scans.splice(scanIndex, 1);
  stageEntry.recordScanFiles = scans;
  await deleteUploadedFileByUrl(removedScan?.url);
  await regenerateStageRecordPdf(patient, stageEntry, stageNum);
  addActivity(
    patient,
    req.user,
    `Record scan deleted for Phase ${stageNum}`,
    removedScan?.fileName || 'Scanned page removed'
  );

  await patient.save();
  await populateAssignments(patient);

  res.status(200).json({ success: true, patient: formatPatient(patient, req.user, { includeActivity: true }) });
});

// @desc    Assistant Doctor/Doctor/Admin/Receptionist sends a stage medicine request with prescription
// @route   POST /api/patients/:id/stages/:number/medicine-request
// @access  Private/Admin, Doctor, Assistant Doctor (scoped), Receptionist
const requestStageMedicine = asyncHandler(async (req, res) => {
  const stageNum = parseInt(req.params.number, 10);
  if (!STAGES.includes(stageNum)) {
    return res.status(400).json({ success: false, message: 'Invalid phase number' });
  }

  if (!isAdminLike(req.user) && ![ROLES.DOCTOR, ROLES.IN_TRANSIT].includes(req.user.role)) {
    return res.status(403).json({ success: false, message: 'You do not have permission to request medicine' });
  }

  // Medicine details are optional: the Medicine Department works from the master sheet and the patient file.
  const { medicines, notes } = req.body;
  // No prescription upload any more: the Medicine Department reads the patient's Records Room PDF.
  const uploadedFiles = filesFromRequest(req);

  const patient = await Patient.findById(req.params.id);
  if (!patient) {
    return res.status(404).json({ success: false, message: 'Patient not found' });
  }

  if (!canAccessPatient(req.user, patient)) {
    return res.status(403).json({ success: false, message: 'This patient is not assigned to you' });
  }

  if (!patient.stages || patient.stages.length !== STAGES.length) {
    patient.stages = normalizeStages(patient.stages);
  }

  const stageEntry = patient.stages.find((s) => s.number === stageNum);
  const prescriptionFiles = toFileItems(uploadedFiles, 'prescriptions');
  // The ready date fixed in post counselling (PO paper) is used as it is; only the admin can send another one.
  const fixedDate = fixedReadyDate({ stage: stageEntry });
  const requestedReadyBy = fixedDate && !canOverrideFixed(req.user) ? fixedDate : (req.body.readyByDate || stageEntry.transit?.expectedReadyDate);
  if (isInTransit(stageEntry)) {
    if (stageEntry.transit?.holdActive || stageEntry.transit?.removedAt) return res.status(409).json({ success: false, message: 'This case is on hold or removed' });
    if ((patient.approvalStatus || 'approved') !== 'approved' || (!paymentWaived(patient) && transitPaymentSummary(stageEntry).pendingCount)) return res.status(400).json({ success: false, message: 'Approve the patient and submitted payments before requesting medicine' });
    const ready = requestedReadyBy;
    if (!ready || !Number.isFinite(new Date(ready).getTime())) return res.status(400).json({ success: false, message: 'Set the medicine ready date in In Transit first' });
  }
  const createNew = req.body.createNew === 'true' || req.body.createNew === true;
  const existingRequest = createNew ? null : findStageMedicineRequest(stageEntry, req.body.requestId);
  if (!createNew && req.body.requestId && !existingRequest) {
    return res.status(404).json({ success: false, message: 'Medicine request not found' });
  }
  // Once the medicine department has made it, only Admin may change the request —
  // updating resets it to "requested", which would undo the department's work.
  if (
    existingRequest
    && MEDICINE_LOCKED_STATUSES.includes(existingRequest.status)
    && !isAdminLike(req.user)
  ) {
    return res.status(403).json({ success: false, message: 'This medicine request is already done — only Admin or Manager can update it' });
  }
  const nextRequest = {
    ...emptyMedicineRequest(),
    ...(existingRequest?.toObject?.() || existingRequest || {}),
    ...(createNew ? { requestId: crypto.randomUUID() } : {}),
    status: MEDICINE_STATUSES.REQUESTED,
    medicines,
    notes: notes || '',
    prescriptionUrl: prescriptionFiles[0]?.url || existingRequest?.prescriptionUrl || null,
    prescriptionFileName: prescriptionFiles[0]?.fileName || existingRequest?.prescriptionFileName || '',
    prescriptionFiles: mergeFileItems(existingRequest?.prescriptionFiles || [], prescriptionFiles),
    readyByDate: requestedReadyBy || existingRequest?.readyByDate || null,
    requestedAt: new Date(),
    requestedByName: req.user.name,
  };
  if (createNew) {
    stageEntry.medicineRequests.push(nextRequest);
    if (stageEntry.transit) beginSupplyRound(stageEntry, stageEntry.medicineRequests[stageEntry.medicineRequests.length - 1], req.user);
  } else if (req.body.requestId && req.body.requestId !== 'legacy') {
    Object.assign(existingRequest, nextRequest);
  } else {
    stageEntry.medicineRequest = nextRequest;
  }

  addActivity(patient, req.user, `${createNew ? 'Medicine requested' : 'Medicine request updated'} for Phase ${stageNum}`, `${medicines} | Request: ${nextRequest.requestId || 'legacy'}`);

  await patient.save();
  await populateAssignments(patient);

  res.status(201).json({ success: true, patient: formatPatient(patient, req.user, { includeActivity: true }) });
});

const formatMedicineListItem = (patient, stage, request) => ({
  patientId: patient._id,
  patientName: patient.patientName,
  patientNumber: patient.number,
  categoryLabel: CATEGORY_LABELS[patient.category],
  stage: stage.number,
  stageLabel: STAGE_LABELS[stage.number],
  requestId: request?.requestId || 'legacy',
  medicineRequest: formatMedicineRequest(request),
  // Days late against the ready-by date (made, released) and the planned dispatch date - kept once done.
  delay: request ? medicineDelays({ expected: request.readyByDate, madeAt: request.madeAt, releasedAt: request.sentToCourierAt, ...dispatchDelayInput({ stage, request: request.toObject ? request.toObject() : request }) }) : null,
  payment: transitPaymentSummary(stage),
  canRelease: !stage.transit?.holdActive && !stage.transit?.removedAt && (patient.approvalStatus || 'approved') === 'approved' && request?.status === 'made' && (paymentWaived(patient) || (transitPaymentSummary(stage).remaining <= 0 && transitPaymentSummary(stage).pendingCount === 0)),
});

// @desc    Medicine department/admin list medicine requests by status
// @route   GET /api/medicine/requests
// @access  Private/Admin, Medicine Department
const listMedicineRequests = asyncHandler(async (req, res) => {
  const statuses = String(req.query.status || `${MEDICINE_STATUSES.REQUESTED},${MEDICINE_STATUSES.IN_PROCESS}`)
    .split(',')
    .map((status) => status.trim())
    .filter(Boolean);

  if (statuses.some((status) => !ACTIVE_MEDICINE_STATUSES.includes(status))) {
    return res.status(400).json({ success: false, message: 'Invalid medicine status filter' });
  }

  const patients = await Patient.find({
    $or: [
      { 'stages.medicineRequest.status': { $in: statuses } },
      { 'stages.medicineRequests.status': { $in: statuses } },
    ],
  }).select('patientName number category approvalStatus stages.number stages.totalAmount stages.payments stages.transit stages.medicineRequest stages.medicineRequests').lean();
  const rows = [];

  patients.forEach((patient) => {
    normalizeStages(patient.stages).forEach((stage) => {
      stageMedicineRequests(stage).forEach((request) => {
        if (statuses.includes(request.status)) rows.push(formatMedicineListItem(patient, stage, request));
      });
    });
  });

  if (rows.some((row) => row.medicineRequest?.status === 'made')) {
    const { activeJobRequestIds, madeStillPending } = require('../utils/legacyHandover');
    const active = await activeJobRequestIds();
    rows.forEach((row) => {
      if (row.medicineRequest?.status === 'made') row.medicineRequest.oldFlowComplete = !madeStillPending({ ...row.medicineRequest, requestId: row.medicineRequest.requestId || row.requestId }, active);
    });
  }

  rows.sort((a, b) => {
    const left = a.medicineRequest.requestedAt || a.medicineRequest.madeAt || 0;
    const right = b.medicineRequest.requestedAt || b.medicineRequest.madeAt || 0;
    return new Date(right) - new Date(left);
  });

  res.status(200).json({ success: true, count: rows.length, rows });
});

// @desc    Medicine department/admin updates medicine preparation status
// @route   PATCH /api/medicine/requests/:patientId/stages/:number
// @access  Private/Admin, Medicine Department
const updateMedicineRequestStatus = asyncHandler(async (req, res) => {
  const stageNum = parseInt(req.params.number, 10);
  if (!STAGES.includes(stageNum)) {
    return res.status(400).json({ success: false, message: 'Invalid phase number' });
  }

  const { status } = req.body;
  if (req.body.action === 'selfPickup') return res.status(403).json({ success: false, message: 'In Transit records self-pickup after medicine release' });
  if (status === MEDICINE_STATUSES.CANCELLED && !isAdminLike(req.user)) {
    return res.status(403).json({ success: false, message: 'Only Admin or Manager can cancel a medicine request' });
  }
  if (![MEDICINE_STATUSES.IN_PROCESS, MEDICINE_STATUSES.MADE, MEDICINE_STATUSES.SENT_TO_COURIER, MEDICINE_STATUSES.CANCELLED].includes(status)) {
    return res.status(400).json({ success: false, message: 'Invalid medicine status update' });
  }

  const patient = await Patient.findById(req.params.patientId);
  if (!patient) {
    return res.status(404).json({ success: false, message: 'Patient not found' });
  }

  if (!patient.stages || patient.stages.length !== STAGES.length) {
    patient.stages = normalizeStages(patient.stages);
  }

  const stageEntry = patient.stages.find((s) => s.number === stageNum);
  const requestDoc = findStageMedicineRequest(stageEntry, req.body.requestId);
  if (!requestDoc) return res.status(404).json({ success: false, message: 'Medicine request not found' });
  const currentRequest = { ...emptyMedicineRequest(), ...(requestDoc.toObject?.() || requestDoc) };
  if (status === MEDICINE_STATUSES.CANCELLED) {
    const nextRequest = { ...currentRequest, status, cancelledAt: new Date(), cancelledByName: req.user.name, cancelReason: String(req.body.cancelReason || '').trim() };
    if (req.body.requestId && req.body.requestId !== 'legacy') Object.assign(requestDoc, nextRequest);
    else stageEntry.medicineRequest = nextRequest;
    addActivity(patient, req.user, `Medicine request cancelled for Phase ${stageNum}`, `${nextRequest.cancelReason || 'Cancelled by Admin'} | Request: ${currentRequest.requestId || 'legacy'}`);
    await patient.save();
    await populateAssignments(patient);
    return res.status(200).json({ success: true, patient: formatPatient(patient, req.user, { includeActivity: true }), item: formatMedicineListItem(patient, stageEntry, findStageMedicineRequest(stageEntry, req.body.requestId)) });
  }
  const uploadedFiles = filesFromRequest(req);
  const existingMedicineImages = withLegacyFile(currentRequest.medicineImages || [], currentRequest.medicineImageUrl, currentRequest.medicineImageFileName);
  if ([MEDICINE_STATUSES.SENT_TO_COURIER, MEDICINE_STATUSES.CANCELLED].includes(currentRequest.status) || (status === MEDICINE_STATUSES.IN_PROCESS && currentRequest.status === MEDICINE_STATUSES.MADE)) {
    return res.status(409).json({ success: false, message: 'Medicine preparation cannot move backwards after completion or release' });
  }
  if (currentRequest.status === MEDICINE_STATUSES.NOT_REQUESTED) {
    return res.status(400).json({ success: false, message: 'Medicine has not been requested for this phase' });
  }
  // The ready date fixed in post counselling cannot be changed by In Transit or the Medicine Department.
  const fixedDate = fixedReadyDate({ stage: stageEntry });
  const dateLocked = Boolean(fixedDate) && !canOverrideFixed(req.user);
  if (dateLocked && req.body.action === 'setReadyBy') {
    return res.status(403).json({ success: false, message: 'The medicine ready date is set by post counselling on the PO paper; only the admin can change it' });
  }
  const readyByInput = dateLocked
    ? (currentRequest.readyByDate ? null : new Date(fixedDate))
    : (req.body.readyByDate ? new Date(req.body.readyByDate) : null);
  if (readyByInput && Number.isNaN(readyByInput.getTime())) {
    return res.status(400).json({ success: false, message: 'Enter a valid medicine ready-by date' });
  }
  if (req.body.action === 'setReadyBy') {
    if (![MEDICINE_STATUSES.REQUESTED, MEDICINE_STATUSES.IN_PROCESS].includes(currentRequest.status)) {
      return res.status(400).json({ success: false, message: 'Ready-by date can only be changed before the medicine is made' });
    }
    if (!readyByInput) return res.status(400).json({ success: false, message: 'Medicine ready-by date is required' });
    Object.assign(requestDoc, { readyByDate: readyByInput, readyBySetByName: req.user.name, readyBySetAt: new Date() });
    addActivity(patient, req.user, `Medicine ready-by date updated for Phase ${stageNum}`, `${readyByInput.toISOString().slice(0, 10)} | Request: ${currentRequest.requestId || 'legacy'}`);
    await patient.save();
    await populateAssignments(patient);
    return res.status(200).json({ success: true, patient: formatPatient(patient, req.user, { includeActivity: true }), item: formatMedicineListItem(patient, stageEntry, findStageMedicineRequest(stageEntry, req.body.requestId)) });
  }
  if (status === MEDICINE_STATUSES.IN_PROCESS && !readyByInput && !currentRequest.readyByDate) {
    return res.status(400).json({ success: false, message: 'Enter the date by which the medicine will be ready' });
  }
  if (status === MEDICINE_STATUSES.MADE && ['savePackaging', 'selfPickup'].includes(req.body.action)) {
    if (currentRequest.status !== MEDICINE_STATUSES.MADE) {
      return res.status(400).json({ success: false, message: 'Medicine must be marked made first' });
    }
    const text = (field) => String(req.body[field] || '').trim().slice(0, 500);
    const isPickup = req.body.action === 'selfPickup';
    let nextRequest;
    let detail;
    if (!isPickup) {
      const packagedByName = text('packagedByName');
      const chitsWrittenByName = text('chitsWrittenByName');
      const lastMedicineCheckedByName = text('lastMedicineCheckedByName');
      if (!packagedByName || !chitsWrittenByName || !lastMedicineCheckedByName) {
        return res.status(400).json({ success: false, message: 'Packaging by, chits written by and last medicine checking by are required' });
      }
      nextRequest = { ...currentRequest, packagedByName, chitsWrittenByName, lastMedicineCheckedByName, packagingDetailsFilledByName: req.user.name, packagingDetailsFilledAt: new Date() };
      detail = `Packaging details saved | Packaging: ${packagedByName} | Chits: ${chitsWrittenByName} | Last checking: ${lastMedicineCheckedByName}`;
    } else {
      if (!currentRequest.packagedByName || !currentRequest.chitsWrittenByName || !currentRequest.lastMedicineCheckedByName) {
        return res.status(400).json({ success: false, message: 'Fill packaging details before self pickup' });
      }
      const receiverName = text('receiverName');
      const receiverPhone = text('receiverPhone');
      if (!receiverName || !receiverPhone) {
        return res.status(400).json({ success: false, message: 'Receiver name and receiver phone are required' });
      }
      const proof = toFileItems(uploadedFiles, 'courier');
      nextRequest = {
        ...currentRequest,
        courier: {
          ...emptyCourier(),
          status: COURIER_STATUSES.DELIVERED,
          deliveryMode: 'self',
          receiverName,
          receiverPhone,
          receivedByName: text('receivedByName') || receiverName,
          notes: text('notes'),
          deliveredAt: new Date(),
          deliveredByName: req.user.name,
          ...(proof.length ? { deliveryProofUrl: proof[0].url, deliveryProofFileName: proof[0].fileName, deliveryProofImages: proof } : {}),
        },
      };
      detail = `Self pickup by ${nextRequest.courier.receivedByName}`;
    }
    if (req.body.requestId && req.body.requestId !== 'legacy') Object.assign(requestDoc, nextRequest);
    else stageEntry.medicineRequest = nextRequest;
    addActivity(patient, req.user, `Medicine ${isPickup ? 'self pickup' : 'packaging details'} updated for Phase ${stageNum}`, `${detail} | Request: ${currentRequest.requestId || 'legacy'}`);
    const delivery = isPickup ? await continueDeliveryPlan(patient, stageEntry) : null;
    await patient.save();
    await populateAssignments(patient);
    return res.status(200).json({ success: true, patient: formatPatient(patient, req.user, { includeActivity: true }), item: formatMedicineListItem(patient, stageEntry, findStageMedicineRequest(stageEntry, req.body.requestId)), ...(delivery ? { delivery } : {}) });
  }
  if (status === MEDICINE_STATUSES.MADE && !uploadedFiles.length && !existingMedicineImages.length) {
    return res.status(400).json({ success: false, message: 'Medicine image is required before marking medicine made' });
  }
  if (status === MEDICINE_STATUSES.SENT_TO_COURIER && !existingMedicineImages.length) {
    return res.status(400).json({ success: false, message: 'Upload medicine image before sending to courier' });
  }
  if (status === MEDICINE_STATUSES.SENT_TO_COURIER) {
    if (currentRequest.status !== MEDICINE_STATUSES.MADE) return res.status(409).json({ success: false, message: 'Mark medicine ready before release' });
    const pay = await paymentForRequest(patient, stageEntry, currentRequest);
    if ((patient.approvalStatus || 'approved') !== 'approved' || (!pay.waived && (pay.remaining > 0 || pay.pendingCount))) return res.status(400).json({ success: false, message: 'In Transit must approve the patient and full medicine payment before release' });
    if (stageEntry.transit?.holdActive || stageEntry.transit?.removedAt) return res.status(409).json({ success: false, message: 'This case is on hold or removed' });
    if (!(req.body.packagedByName || currentRequest.packagedByName) || !(req.body.chitsWrittenByName || currentRequest.chitsWrittenByName) || !(req.body.lastMedicineCheckedByName || currentRequest.lastMedicineCheckedByName)) {
      return res.status(400).json({ success: false, message: 'Packaging by, chits written by and last medicine checking by are required before sending to courier' });
    }
  }
  const packaging = {
    packagedByName: req.body.packagedByName || currentRequest.packagedByName,
    chitsWrittenByName: req.body.chitsWrittenByName || currentRequest.chitsWrittenByName,
    lastMedicineCheckedByName: req.body.lastMedicineCheckedByName || currentRequest.lastMedicineCheckedByName,
  };
  if (status === MEDICINE_STATUSES.SENT_TO_COURIER) {
    if (!stageEntry.transit) stageEntry.transit = {};
    ensureSupplyRound(stageEntry, req.user);
    Object.assign(stageEntry.transit, { financialReleasedAt: new Date(), financialReleasedByName: req.user.name });
  }

  const medicineImages = toFileItems(uploadedFiles, 'medicine');
  const nextRequest = {
    ...currentRequest,
    status,
    ...(status === MEDICINE_STATUSES.IN_PROCESS ? { inProcessAt: new Date(), inProcessByName: req.user.name } : {}),
    ...(readyByInput && [MEDICINE_STATUSES.IN_PROCESS, MEDICINE_STATUSES.MADE].includes(status) ? { readyByDate: readyByInput, readyBySetByName: req.user.name, readyBySetAt: new Date() } : {}),
    ...(status === MEDICINE_STATUSES.MADE
      ? {
          madeAt: new Date(),
          madeByName: String(req.body.madeByName || '').trim().slice(0, 120) || req.user.name,
          ...(medicineImages.length
            ? {
                medicineImageUrl: medicineImages[0].url,
                medicineImageFileName: medicineImages[0].fileName,
                medicineImages: mergeFileItems(currentRequest.medicineImages || [], medicineImages),
              }
            : {}),
        }
      : {}),
    ...(status === MEDICINE_STATUSES.SENT_TO_COURIER
      ? {
          ...packaging,
          ...(req.body.packagedByName ? { packagingDetailsFilledByName: req.user.name, packagingDetailsFilledAt: new Date() } : {}),
          sentToCourierAt: new Date(),
          sentToCourierByName: req.user.name,
        }
      : {}),
  };
  if (req.body.requestId && req.body.requestId !== 'legacy') {
    Object.assign(requestDoc, nextRequest);
  } else {
    stageEntry.medicineRequest = nextRequest;
  }

  addActivity(
    patient,
    req.user,
    `Medicine status updated for Phase ${stageNum}`,
    status === MEDICINE_STATUSES.SENT_TO_COURIER
      ? `${MEDICINE_STATUS_LABELS[status]} | Packaging: ${packaging.packagedByName} | Chits: ${packaging.chitsWrittenByName} | Last checking: ${packaging.lastMedicineCheckedByName} | Request: ${currentRequest.requestId || 'legacy'}`
      : `${MEDICINE_STATUS_LABELS[status]} | Request: ${currentRequest.requestId || 'legacy'}`
  );

  await patient.save();
  await populateAssignments(patient);

  res.status(200).json({
    success: true,
    patient: formatPatient(patient, req.user, { includeActivity: true }),
    item: formatMedicineListItem(patient, stageEntry, findStageMedicineRequest(stageEntry, req.body.requestId)),
  });
});

// @desc    Courier department/admin list courier records
// @route   GET /api/courier/requests
// @access  Private/Admin, Dispatch & Courier
const listCourierRequests = asyncHandler(async (req, res) => {
  const statusFilter = String(req.query.status || 'all')
    .split(',')
    .map((status) => status.trim())
    .filter(Boolean);
  const patients = await Patient.find({
    $or: [
      { 'stages.medicineRequest.status': MEDICINE_STATUSES.SENT_TO_COURIER },
      { 'stages.medicineRequests.status': MEDICINE_STATUSES.SENT_TO_COURIER },
    ],
  }).select('patientName number category stages.number stages.medicineRequest stages.medicineRequests').lean();
  const rows = [];

  patients.forEach((patient) => {
    normalizeStages(patient.stages).forEach((stage) => {
      stageMedicineRequests(stage).forEach((request) => {
        if (request.status !== MEDICINE_STATUSES.SENT_TO_COURIER) return;
        if (!statusFilter.includes('all') && !statusFilter.includes(request.courier?.status || COURIER_STATUSES.PENDING)) return;
        rows.push(formatMedicineListItem(patient, stage, request));
      });
    });
  });

  rows.sort((a, b) => {
    const aDate = a.medicineRequest.courier.deliveredAt || a.medicineRequest.courier.dispatchedAt || a.medicineRequest.sentToCourierAt || 0;
    const bDate = b.medicineRequest.courier.deliveredAt || b.medicineRequest.courier.dispatchedAt || b.medicineRequest.sentToCourierAt || 0;
    return new Date(bDate) - new Date(aDate);
  });

  res.status(200).json({ success: true, count: rows.length, rows });
});

const deleteMedicineRequest = asyncHandler(async (req, res) => {
  if (req.user.role !== ROLES.ADMIN) return res.status(403).json({ success: false, message: 'Only Admin can delete requests' });
  const stageNum = parseInt(req.params.number, 10);
  if (!STAGES.includes(stageNum)) return res.status(400).json({ success: false, message: 'Invalid phase number' });
  const patient = await Patient.findById(req.params.patientId);
  if (!patient) return res.status(404).json({ success: false, message: 'Patient not found' });
  patient.stages = normalizeStages(patient.stages);
  const stageEntry = patient.stages.find((stage) => stage.number === stageNum);
  const requestId = req.body?.requestId || req.query.requestId || 'legacy';
  if (requestId === 'legacy') {
    if (!stageEntry.medicineRequest || stageEntry.medicineRequest.status === MEDICINE_STATUSES.NOT_REQUESTED) return res.status(404).json({ success: false, message: 'Medicine request not found' });
    stageEntry.medicineRequest = emptyMedicineRequest();
  } else {
    const index = (stageEntry.medicineRequests || []).findIndex((request) => request.requestId === requestId);
    if (index < 0) return res.status(404).json({ success: false, message: 'Medicine request not found' });
    stageEntry.medicineRequests.splice(index, 1);
  }
  addActivity(patient, req.user, `Medicine request deleted for Phase ${stageNum}`, `Request: ${requestId}`);
  await patient.save();
  await populateAssignments(patient);
  res.status(200).json({ success: true, message: 'Request deleted' });
});

// @desc    Admin removes only the courier step; the medicine stays in Medicine Made
// @route   DELETE /api/courier/requests/:patientId/stages/:number
const deleteCourierRequest = asyncHandler(async (req, res) => {
  if (req.user.role !== ROLES.ADMIN) return res.status(403).json({ success: false, message: 'Only Admin can delete courier requests' });
  const stageNum = parseInt(req.params.number, 10);
  if (!STAGES.includes(stageNum)) return res.status(400).json({ success: false, message: 'Invalid phase number' });
  const patient = await Patient.findById(req.params.patientId);
  if (!patient) return res.status(404).json({ success: false, message: 'Patient not found' });
  patient.stages = normalizeStages(patient.stages);
  const stageEntry = patient.stages.find((stage) => stage.number === stageNum);
  const requestId = req.body?.requestId || req.query.requestId || 'legacy';
  const requestDoc = findStageMedicineRequest(stageEntry, requestId);
  if (!requestDoc || requestDoc.status !== MEDICINE_STATUSES.SENT_TO_COURIER) return res.status(404).json({ success: false, message: 'Courier request not found' });
  const currentRequest = { ...emptyMedicineRequest(), ...(requestDoc.toObject?.() || requestDoc) };
  const nextRequest = { ...currentRequest, status: MEDICINE_STATUSES.MADE, sentToCourierAt: null, sentToCourierByName: '', courier: emptyCourier() };
  if (stageEntry.transit) { stageEntry.transit.financialReleasedAt = null; stageEntry.transit.financialReleasedByName = ''; }
  if (requestId !== 'legacy') Object.assign(requestDoc, nextRequest);
  else stageEntry.medicineRequest = nextRequest;
  addActivity(patient, req.user, `Courier request deleted for Phase ${stageNum}`, `Medicine kept in Medicine Made | Request: ${requestId}`);
  await patient.save();
  await populateAssignments(patient);
  res.status(200).json({ success: true, message: 'Courier request deleted' });
});

// @desc    Courier department/admin updates courier dispatch or delivery details
// @route   PATCH /api/courier/requests/:patientId/stages/:number
// @access  Private/Admin, Dispatch & Courier
const updateCourierRequest = asyncHandler(async (req, res) => {
  const stageNum = parseInt(req.params.number, 10);
  if (!STAGES.includes(stageNum)) {
    return res.status(400).json({ success: false, message: 'Invalid phase number' });
  }

  const { status } = req.body;
  if (status === COURIER_STATUSES.CANCELLED && !isAdminLike(req.user)) {
    return res.status(403).json({ success: false, message: 'Only Admin or Manager can cancel a courier request' });
  }
  if (![COURIER_STATUSES.DISPATCHED, COURIER_STATUSES.DELIVERED, COURIER_STATUSES.CANCELLED].includes(status)) {
    return res.status(400).json({ success: false, message: 'Invalid courier status update' });
  }

  const patient = await Patient.findById(req.params.patientId);
  if (!patient) {
    return res.status(404).json({ success: false, message: 'Patient not found' });
  }

  if (!patient.stages || patient.stages.length !== STAGES.length) {
    patient.stages = normalizeStages(patient.stages);
  }

  const stageEntry = patient.stages.find((s) => s.number === stageNum);
  const requestDoc = findStageMedicineRequest(stageEntry, req.body.requestId);
  if (!requestDoc) return res.status(404).json({ success: false, message: 'Medicine request not found' });
  const currentRequest = { ...emptyMedicineRequest(), ...(requestDoc.toObject?.() || requestDoc) };
  const currentCourier = { ...emptyCourier(), ...(currentRequest.courier?.toObject?.() || currentRequest.courier || {}) };
  const uploadedFiles = filesFromRequest(req);
  const existingPackageImages = withLegacyFile(currentCourier.packageImages || [], currentCourier.packageImageUrl, currentCourier.packageImageFileName);
  if (currentRequest.status !== MEDICINE_STATUSES.SENT_TO_COURIER) {
    return res.status(400).json({ success: false, message: 'Medicine has not been sent to courier yet' });
  }

  if (status === COURIER_STATUSES.CANCELLED) {
    const nextRequest = { ...currentRequest, courier: { ...currentCourier, status, cancelledAt: new Date(), cancelledByName: req.user.name, cancelReason: String(req.body.cancelReason || '').trim() } };
    if (req.body.requestId && req.body.requestId !== 'legacy') Object.assign(requestDoc, nextRequest);
    else stageEntry.medicineRequest = nextRequest;
    addActivity(patient, req.user, `Courier request cancelled for Phase ${stageNum}`, `${nextRequest.courier.cancelReason || 'Cancelled by Admin'} | Request: ${currentRequest.requestId || 'legacy'}`);
    await patient.save();
    await populateAssignments(patient);
    return res.status(200).json({ success: true, patient: formatPatient(patient, req.user, { includeActivity: true }), item: formatMedicineListItem(patient, stageEntry, findStageMedicineRequest(stageEntry, req.body.requestId)) });
  }

  const pay = await paymentForRequest(patient, stageEntry, currentRequest);
  if ((!pay.waived && (pay.remaining > 0 || pay.pendingCount)) || (patient.approvalStatus || 'approved') !== 'approved') return res.status(400).json({ success: false, message: 'Patient approval and full verified payment required before handover' });
  if (stageEntry.transit?.holdActive || stageEntry.transit?.removedAt) return res.status(409).json({ success: false, message: 'This case is on hold or removed' });
  if (currentCourier.status === COURIER_STATUSES.DELIVERED || (status === COURIER_STATUSES.DISPATCHED && currentCourier.status === COURIER_STATUSES.DISPATCHED)) return res.status(409).json({ success: false, message: 'This handover has already been recorded' });
  if (isInTransit(stageEntry)) {
    const self = req.body.deliveryMode === 'self' || currentCourier.deliveryMode === 'self';
    if (!(self ? stageEntry.transit?.pickupScheduledAt : stageEntry.transit?.dispatchScheduledAt)) return res.status(400).json({ success: false, message: 'Schedule dispatch or pickup in In Transit first' });
  }
  if (status === COURIER_STATUSES.DISPATCHED) {
    const deliveryMode = req.body.deliveryMode === 'self' ? 'self' : 'courier';
    const required = deliveryMode === 'self'
      ? ['receiverName', 'receiverPhone']
      : ['receiverName', 'receiverPhone', 'address', 'courierPartner', 'trackingNumber'];
    const missing = required.find((field) => !req.body[field]);
    if (missing) {
      return res.status(400).json({
        success: false,
        message: deliveryMode === 'self'
          ? 'Receiver name and receiver phone are required'
          : 'Receiver, address, courier partner and tracking number are required',
      });
    }
    if (deliveryMode === 'courier' && !uploadedFiles.length && !existingPackageImages.length) {
      return res.status(400).json({ success: false, message: 'Package image is required before dispatch' });
    }
  }

  if (status === COURIER_STATUSES.DELIVERED) {
    const isSelfPickupDelivery = req.body.deliveryMode === 'self' || currentCourier.deliveryMode === 'self';
    if (!isSelfPickupDelivery && currentCourier.status !== COURIER_STATUSES.DISPATCHED) {
      return res.status(400).json({ success: false, message: 'Dispatch courier before marking delivered' });
    }
    if (isSelfPickupDelivery) {
      const missing = ['receiverName', 'receiverPhone'].find((field) => !req.body[field] && !currentCourier[field]);
      if (missing) {
        return res.status(400).json({ success: false, message: 'Receiver name and receiver phone are required' });
      }
    } else if (!req.body.receivedByName) {
      return res.status(400).json({ success: false, message: 'Received by whom is required' });
    }
  }

  const deliveryMode = req.body.deliveryMode === 'self' ? 'self' : (currentCourier.deliveryMode || 'courier');

  const nextCourier = {
    ...currentCourier,
    status,
    receiverName: req.body.receiverName || currentCourier.receiverName,
    receiverPhone: req.body.receiverPhone || currentCourier.receiverPhone,
    address: req.body.address || currentCourier.address,
    courierPartner: req.body.courierPartner || currentCourier.courierPartner,
    deliveryMode,
    selfPickupByName: req.body.deliveryMode === 'self' ? '' : (req.body.selfPickupByName || currentCourier.selfPickupByName),
    trackingNumber: req.body.trackingNumber || currentCourier.trackingNumber,
    paymentPaidBy: req.body.paymentPaidBy || currentCourier.paymentPaidBy,
    paymentAmount: req.body.paymentAmount !== undefined ? Math.max(Number(req.body.paymentAmount) || 0, 0) : currentCourier.paymentAmount,
    paymentMode: req.body.paymentMode || currentCourier.paymentMode,
    notes: req.body.notes || currentCourier.notes,
    ...(status === COURIER_STATUSES.DISPATCHED ? { dispatchedAt: new Date(), dispatchedByName: req.user.name } : {}),
    ...(status === COURIER_STATUSES.DELIVERED
      ? {
          deliveredAt: new Date(),
          deliveredByName: req.user.name,
          receivedByName: deliveryMode === 'self'
            ? (req.body.receivedByName || req.body.receiverName || currentCourier.receiverName)
            : req.body.receivedByName,
        }
      : {}),
  };

  const courierImages = toFileItems(uploadedFiles, 'courier');
  if (courierImages.length) {
    if (status === COURIER_STATUSES.DELIVERED) {
      nextCourier.deliveryProofUrl = courierImages[0].url;
      nextCourier.deliveryProofFileName = courierImages[0].fileName;
      nextCourier.deliveryProofImages = mergeFileItems(currentCourier.deliveryProofImages || [], courierImages);
    } else {
      nextCourier.packageImageUrl = courierImages[0].url;
      nextCourier.packageImageFileName = courierImages[0].fileName;
      nextCourier.packageImages = mergeFileItems(currentCourier.packageImages || [], courierImages);
    }
  }

  const nextRequest = {
    ...currentRequest,
    courier: nextCourier,
  };
  if (req.body.requestId && req.body.requestId !== 'legacy') {
    Object.assign(requestDoc, nextRequest);
  } else {
    stageEntry.medicineRequest = nextRequest;
  }

  addActivity(
    patient,
    req.user,
    `Courier ${status} for Phase ${stageNum}`,
    status === COURIER_STATUSES.DELIVERED
      ? nextCourier.deliveryMode === 'self'
        ? `Self pickup delivered to ${nextCourier.receivedByName} | Request: ${currentRequest.requestId || 'legacy'}`
        : `Received by ${nextCourier.receivedByName} | Request: ${currentRequest.requestId || 'legacy'}`
      : nextCourier.deliveryMode === 'self'
        ? `Self pickup by ${nextCourier.receiverName} | Request: ${currentRequest.requestId || 'legacy'}`
        : `${nextCourier.trackingNumber} | Request: ${currentRequest.requestId || 'legacy'}`
  );

  const delivery = status === COURIER_STATUSES.DELIVERED ? await continueDeliveryPlan(patient, stageEntry) : null;
  await patient.save();
  await populateAssignments(patient);

  res.status(200).json({
    success: true,
    patient: formatPatient(patient, req.user, { includeActivity: true }),
    item: formatMedicineListItem(patient, stageEntry, findStageMedicineRequest(stageEntry, req.body.requestId)),
    ...(delivery ? { delivery } : {}),
  });
});

// --- Follow-ups & Family Sessions -----------------------------------------
// Both share the exact same shape (dateTime/status/notes) and live inside a
// specific stage, so the logic is written once and reused via a factory.

// @desc    Schedule a new Follow-up / Family Session for a specific stage
// @route   POST /api/patients/:id/stages/:number/followups | .../family-sessions
// @access  Private/Admin, Manager, Post Counselor, Psychologist, Assistant Doctor (scoped)
const addScheduleEntry = (fieldKey) =>
  asyncHandler(async (req, res) => {
    // From 2026-11-21 follow-ups, family sessions and trackers are made only by the Care Schedule (from the medicine
    // start date); the old ones are kept and closed there.
    if (!req.allowOldSchedule) {
      return res.status(410).json({ success: false, message: 'Follow-ups and family sessions are on the Care Schedule now (made from the medicine start date). Open "Follow-ups & Family Sessions".' });
    }
    if (fieldKey === 'followUps' && req.user.role === ROLES.PSYCHOLOGIST) {
      return res.status(403).json({ success: false, message: 'Follow-ups are only visible to the assigned Assistant Doctor' });
    }

    const stageNum = parseInt(req.params.number, 10);
    if (!STAGES.includes(stageNum)) {
      return res.status(400).json({ success: false, message: 'Invalid phase number' });
    }

    const { dateTime, notes, followUpType } = req.body;
    if (!dateTime) {
      return res.status(400).json({ success: false, message: 'Date & time is required' });
    }

    const patient = await Patient.findById(req.params.id);
    if (!patient) {
      return res.status(404).json({ success: false, message: 'Patient not found' });
    }

    if (!canAccessPatient(req.user, patient)) {
      return res.status(403).json({ success: false, message: 'This patient is not assigned to you' });
    }

    if (!patient.stages || patient.stages.length !== STAGES.length) {
      patient.stages = normalizeStages(patient.stages);
    }

    const stageEntry = patient.stages.find((s) => s.number === stageNum);
    const requestedFollowUpType = String(followUpType || '').toLowerCase();
    const allowedTypes = fieldKey === 'followUps' ? ['normal', 'sfs', 'tracker', 'video'] : ['normal', 'sfs'];
    const normalizedFollowUpType = allowedTypes.includes(requestedFollowUpType) ? requestedFollowUpType : 'normal';
    stageEntry[fieldKey].push({ dateTime, notes: notes || '', followUpType: normalizedFollowUpType, createdByName: req.user.name });
    addActivity(
      patient,
      req.user,
      `${fieldKey === 'followUps'
        ? `${normalizedFollowUpType === 'sfs' ? 'SFS follow-up' : normalizedFollowUpType === 'tracker' ? 'Tracker follow-up' : normalizedFollowUpType === 'video' ? 'Video upload follow-up' : 'Follow-up'}`
        : normalizedFollowUpType === 'sfs' ? 'Short follow-up' : 'Family session'} scheduled for Phase ${stageNum}`,
      `${new Date(dateTime).toLocaleString('en-IN')}${notes ? ` - ${notes}` : ''}`
    );
    await patient.save();
    await populateAssignments(patient);

    res.status(201).json({ success: true, patient: formatPatient(patient, req.user, { includeActivity: true }) });
  });

// @desc    Update a Follow-up / Family Session entry (status, notes, or reschedule)
// @route   PATCH /api/patients/:id/stages/:number/followups/:entryId | .../family-sessions/:entryId
// @access  Private/Admin, Manager, Post Counselor, Psychologist, Assistant Doctor (scoped)
const updateScheduleEntry = (fieldKey) =>
  asyncHandler(async (req, res) => {
    if (cannotUpdateScheduleType(req.user, fieldKey)) {
      return res.status(403).json({ success: false, message: 'You do not have permission to update this schedule' });
    }

    const stageNum = parseInt(req.params.number, 10);
    if (!STAGES.includes(stageNum)) {
      return res.status(400).json({ success: false, message: 'Invalid phase number' });
    }

    const { dateTime, status, notes, followUpType, completionName, completionDetails, trackerSubmissionUrl, meetRecordingUrl, completionFormType, completionHtml, cancelReason } = req.body;
    const uploadedCompletionFiles = filesFromRequest(req);
    let completionFormData = req.body.completionFormData;
    if (typeof completionFormData === 'string') {
      try {
        completionFormData = JSON.parse(completionFormData || 'null');
      } catch {
        completionFormData = null;
      }
    }
    if (status !== undefined && !ALL_SCHEDULE_STATUSES.includes(status)) {
      return res.status(400).json({ success: false, message: `Status must be one of: ${ALL_SCHEDULE_STATUSES.join(', ')}` });
    }
    const patient = await Patient.findById(req.params.id);
    if (!patient) {
      return res.status(404).json({ success: false, message: 'Patient not found' });
    }

    if (!canAccessPatient(req.user, patient)) {
      return res.status(403).json({ success: false, message: 'This patient is not assigned to you' });
    }

    if (!patient.stages || patient.stages.length !== STAGES.length) {
      patient.stages = normalizeStages(patient.stages);
    }

    const stageEntry = patient.stages.find((s) => s.number === stageNum);
    const entry = stageEntry[fieldKey].id(req.params.entryId);
    if (!entry) {
      return res.status(404).json({ success: false, message: 'Entry not found' });
    }

    const isShortFollowUp = entry.followUpType === 'sfs';
    const isTrackerFollowUp = fieldKey === 'followUps' && entry.followUpType === 'tracker';
    const isVideoFollowUp = fieldKey === 'followUps' && entry.followUpType === 'video';
    if (status === 'sent' && !isTrackerFollowUp && !isVideoFollowUp) {
      return res.status(400).json({ success: false, message: 'Only tracker and video follow-ups can be marked sent/requested' });
    }
    if (status === 'completed') {
      if (isVideoFollowUp) {
        return res.status(400).json({ success: false, message: 'Upload the requested video to mark this follow-up done' });
      }
      const hasCompletionAttachment = uploadedCompletionFiles.length > 0 || (entry.completionFiles || []).length > 0;
      if (fieldKey === 'familySessions' && isShortFollowUp && !String(completionDetails || '').trim()) {
        return res.status(400).json({ success: false, message: 'Add a short follow-up note' });
      }
      if (isShortFollowUp && !String(completionDetails || '').trim() && !hasCompletionAttachment) {
        return res.status(400).json({ success: false, message: 'Add an SFS note or upload a photo/file' });
      }
      if (isTrackerFollowUp && !String(trackerSubmissionUrl || '').trim()) {
        return res.status(400).json({ success: false, message: 'Tracker submission link is required to mark tracker done' });
      }
    }
    if (status === 'cancelled' && !String(cancelReason || '').trim()) {
      return res.status(400).json({ success: false, message: 'Cancellation reason is required' });
    }

    const scheduleLabel = fieldKey === 'followUps'
      ? (isShortFollowUp ? 'SFS follow-up' : isTrackerFollowUp ? 'Tracker follow-up' : isVideoFollowUp ? 'Video upload follow-up' : 'Follow-up')
      : isShortFollowUp ? 'Short follow-up' : 'Family session';
    if (dateTime !== undefined && !sameValue(new Date(entry.dateTime).toISOString(), new Date(dateTime).toISOString())) {
      addActivity(patient, req.user, `${scheduleLabel} rescheduled for Phase ${stageNum}`, new Date(dateTime).toLocaleString('en-IN'));
      entry.dateTime = dateTime;
    }
    if (notes !== undefined && !sameValue(entry.notes, notes)) {
      addActivity(patient, req.user, `${scheduleLabel} notes updated for Phase ${stageNum}`, notes || 'Cleared');
      entry.notes = notes;
    }
    if (followUpType !== undefined) {
      if (!isAdminLike(req.user)) {
        return res.status(403).json({ success: false, message: 'Only Admin or Manager can edit schedule type' });
      }
      const nextFollowUpType = String(followUpType || 'normal').toLowerCase();
      const allowedTypes = fieldKey === 'followUps' ? ['normal', 'sfs', 'tracker', 'video'] : ['normal', 'sfs'];
      if (!allowedTypes.includes(nextFollowUpType)) {
        return res.status(400).json({ success: false, message: `Schedule type must be one of: ${allowedTypes.join(', ')}` });
      }
      if (!sameValue(entry.followUpType || 'normal', nextFollowUpType)) {
        addActivity(patient, req.user, `${scheduleLabel} type updated for Phase ${stageNum}`, `From ${entry.followUpType || 'normal'} to ${nextFollowUpType}`);
        entry.followUpType = nextFollowUpType;
      }
    }
    if (fieldKey === 'familySessions' && meetRecordingUrl !== undefined) {
      const nextMeetRecordingUrl = String(meetRecordingUrl || '').trim();
      if (!sameValue(entry.meetRecordingUrl || '', nextMeetRecordingUrl)) {
        entry.meetRecordingUrl = nextMeetRecordingUrl;
        addActivity(
          patient,
          req.user,
          `Family session recording link ${nextMeetRecordingUrl ? 'updated' : 'cleared'} for Phase ${stageNum}`,
          nextMeetRecordingUrl || 'Cleared'
        );
      }
    }

    if (status !== undefined) {
      if (status === 'sent') {
        if (isVideoFollowUp) {
          entry.videoRequestedAt = new Date();
          entry.videoRequestedByName = req.user.name;
        } else {
          entry.trackerSentAt = new Date();
          entry.trackerSentByName = req.user.name;
        }
      }
      if (status === 'cancelled') {
        entry.cancelReason = String(cancelReason || '').trim();
        entry.cancelledAt = new Date();
        entry.cancelledByName = req.user.name;
      }
      if (status === 'completed') {
        entry.completionName = isShortFollowUp
          ? (completionName || 'SFS Call')
          : isTrackerFollowUp
            ? 'Tracker Submission'
            : completionName;
        entry.completionDetails = isTrackerFollowUp ? (completionDetails || 'Tracker submitted') : completionDetails;
        const completionFiles = toFileItems(uploadedCompletionFiles, 'schedule');
        entry.completionFiles = mergeFileItems(entry.completionFiles || [], completionFiles);
        entry.trackerSubmissionUrl = isTrackerFollowUp ? String(trackerSubmissionUrl || '').trim() : '';
        entry.meetRecordingUrl = fieldKey === 'familySessions' ? String(meetRecordingUrl || '').trim() : '';
        entry.completedAt = new Date();
        entry.completedByName = req.user.name;
        entry.completedByRole = req.user.role;
        entry.completionFormType = isShortFollowUp ? 'sfs' : isTrackerFollowUp ? 'tracker' : completionFormType || (fieldKey === 'followUps' ? 'followup_full' : 'family_section_a');
        entry.completionFormData = (isShortFollowUp || isTrackerFollowUp) ? null : completionFormData || null;
        if (isShortFollowUp || isTrackerFollowUp) {
          entry.completionPdfUrl = null;
          entry.completionPdfName = '';
        } else {
          const safePatientId = String(patient._id);
          const safeEntryId = String(entry._id);
          const pdfName = `${fieldKey === 'followUps' ? 'followup' : 'family-session'}-${safeEntryId}.pdf`;
          const pdfPath = path.join(__dirname, '../../uploads/forms', safePatientId, pdfName);
          const submittedMeta = completionFormData?.meta || {};
          // Keep the form open for retry if its original layout cannot be rendered.
          try {
            await writeTextPdf({
              filePath: pdfPath,
              html: completionHtml,
              requireHtml: true,
              title: fieldKey === 'followUps'
                ? 'MANOVAIDYA - AUTISM FOLLOW-UP ROUTINE & COMPLIANCE CHECK'
                : 'MANOVAIDYA WELLNESS PVT. LTD. - FAMILY SESSION RECORD',
              metaRows: [
                `Patient: ${patient.patientName}`,
                submittedMeta.patient ? `Patient details: ${submittedMeta.patient}` : '',
                submittedMeta.dateRecord ? `Record details: ${submittedMeta.dateRecord}` : '',
                `Phase: ${stageNum}`,
                `Scheduled: ${new Date(entry.dateTime).toLocaleString('en-IN')}`,
                `Completed: ${new Date().toLocaleString('en-IN')}`,
                `Completed by/with: ${completionName}`,
                fieldKey === 'familySessions' && meetRecordingUrl ? `Google Meet recording: ${meetRecordingUrl}` : '',
                `Summary: ${completionDetails}`,
              ].filter(Boolean),
              formData: completionFormData?.sections || completionFormData || {},
            });
            entry.completionPdfUrl = `/uploads/forms/${safePatientId}/${pdfName}`;
            entry.completionPdfName = pdfName;
          } catch (pdfError) {
            console.error(`Completion PDF generation failed for ${fieldKey} ${safeEntryId}:`, pdfError.message);
            return res.status(503).json({ message: 'Form PDF could not be generated. Please keep your form open and retry after the server PDF browser is configured.' });
          }
        }
      }
      if (!sameValue(entry.status, status)) {
        addActivity(
          patient,
          req.user,
          `${scheduleLabel} ${status === 'completed' ? 'marked done' : status === 'sent' ? 'marked sent' : status === 'cancelled' ? 'cancelled' : 'status updated'} for Phase ${stageNum}`,
          status === 'completed'
            ? (isTrackerFollowUp
                ? `Tracker link: ${trackerSubmissionUrl}`
                : `${entry.completionName}: ${entry.completionDetails || `${(entry.completionFiles || []).length} attachment(s)`}`)
            : status === 'sent'
              ? (isVideoFollowUp ? 'Video requested from patient/guardian' : 'Tracker sent to parents')
              : status === 'cancelled'
                ? `Reason: ${entry.cancelReason}`
                : status
        );
      }
      entry.status = status;
    }

    await patient.save();
    await populateAssignments(patient);

    res.status(200).json({ success: true, patient: formatPatient(patient, req.user, { includeActivity: true }) });
  });

// Video follow-ups use a dedicated completion endpoint so a successful, playable
// compressed upload is required before the entry can become Done.
const uploadFollowUpVideo = asyncHandler(async (req, res) => {
  if (cannotUpdateScheduleType(req.user, 'followUps')) {
    if (req.file?.path) await fs.promises.unlink(req.file.path).catch(() => {});
    return res.status(403).json({ success: false, message: 'You do not have permission to update this schedule' });
  }

  const stageNum = parseInt(req.params.number, 10);
  if (!STAGES.includes(stageNum)) {
    if (req.file?.path) await fs.promises.unlink(req.file.path).catch(() => {});
    return res.status(400).json({ success: false, message: 'Invalid phase number' });
  }
  if (!req.file) {
    return res.status(400).json({ success: false, message: 'Select a video to upload' });
  }

  let outputPath = '';
  try {
    const patient = await Patient.findById(req.params.id);
    if (!patient) return res.status(404).json({ success: false, message: 'Patient not found' });
    if (!canAccessPatient(req.user, patient)) {
      return res.status(403).json({ success: false, message: 'This patient is not assigned to you' });
    }

    const stageEntry = patient.stages?.find((stage) => stage.number === stageNum);
    const entry = stageEntry?.followUps.id(req.params.entryId);
    if (!entry) return res.status(404).json({ success: false, message: 'Follow-up not found' });
    if (entry.followUpType !== 'video') {
      return res.status(400).json({ success: false, message: 'Video can only be uploaded to a video follow-up' });
    }
    if (entry.status !== 'sent') {
      return res.status(409).json({ success: false, message: 'Mark Video Requested before uploading the video' });
    }

    const outputName = `followup-video-${patient._id}-${entry._id}-${Date.now()}.mp4`;
    outputPath = path.join(__dirname, '../../uploads/followup-videos', outputName);
    const previousVideoUrl = entry.videoUrl;
    const compressed = await compressFollowUpVideo({ inputPath: req.file.path, outputPath });

    entry.videoUrl = `/uploads/followup-videos/${outputName}`;
    entry.videoFileName = path.parse(req.file.originalname || 'follow-up-video').name + '.mp4';
    entry.videoSize = compressed.size;
    entry.status = 'completed';
    entry.completedAt = new Date();
    entry.completedByName = req.user.name;
    entry.completedByRole = req.user.role;
    entry.completionName = 'Requested Video';
    entry.completionDetails = 'Requested video uploaded and compressed';
    entry.completionFormType = 'video';
    addActivity(
      patient,
      req.user,
      `Video upload follow-up marked done for Phase ${stageNum}`,
      `${entry.videoFileName} (${(compressed.size / (1024 * 1024)).toFixed(1)} MB)`
    );

    await patient.save();
    if (previousVideoUrl && previousVideoUrl !== entry.videoUrl) await deleteUploadedFileByUrl(previousVideoUrl);
    await populateAssignments(patient);
    return res.status(200).json({ success: true, patient: formatPatient(patient, req.user, { includeActivity: true }) });
  } catch (error) {
    if (outputPath) await fs.promises.unlink(outputPath).catch(() => {});
    error.statusCode = error.statusCode || 400;
    if (!error.message || error.message.startsWith('Video compression failed')) {
      error.message = 'Video could not be processed. Upload a valid MP4, MOV, WebM, AVI, or 3GP video.';
    }
    throw error;
  } finally {
    await fs.promises.unlink(req.file.path).catch(() => {});
  }
});

const deleteScheduleEntry = (fieldKey) =>
  asyncHandler(async (req, res) => {
    const stageNum = parseInt(req.params.number, 10);
    if (!STAGES.includes(stageNum)) {
      return res.status(400).json({ success: false, message: 'Invalid phase number' });
    }

    const patient = await Patient.findById(req.params.id);
    if (!patient) {
      return res.status(404).json({ success: false, message: 'Patient not found' });
    }

    const stageEntry = patient.stages?.find((stage) => stage.number === stageNum);
    const entry = stageEntry?.[fieldKey].id(req.params.entryId);
    if (!entry) {
      return res.status(404).json({ success: false, message: 'Entry not found' });
    }

    const fileUrls = [entry.completionPdfUrl, entry.videoUrl, ...(entry.completionFiles || []).map((file) => file.url)].filter(Boolean);
    const entryType = fieldKey === 'followUps' ? 'Follow-up' : 'Family session';
    const details = `Scheduled ${entry.dateTime.toISOString()} | status: ${entry.status} | entry ID: ${entry._id}`;
    entry.deleteOne();
    addActivity(patient, req.user, `${entryType} deleted for Phase ${stageNum}`, details);
    await patient.save();
    await Promise.all([...new Set(fileUrls)].map(deleteUploadedFileByUrl));
    await populateAssignments(patient);

    res.status(200).json({ success: true, patient: formatPatient(patient, req.user, { includeActivity: true }) });
  });

// @desc    Follow-ups / Family Sessions grouped by assignee, with status counts
// @route   GET /api/schedule/followups | /api/schedule/family-sessions
// @access  Private/Admin, Manager, Post Counselor, Psychologist, Assistant Doctor (scoped)
// Follow-ups group by the patient's assigned Assistant Doctor (only that doctor sees their own row).
// Family Sessions group by whoever scheduled the entry — there's no "assigned Psychologist" concept yet.
const listScheduleEntries = (fieldKey, { groupByAssignedDoctor = false, groupByAssignedPsychologist = false } = {}) =>
  asyncHandler(async (req, res) => {
    if (cannotSeeScheduleType(req.user, fieldKey)) {
      return res.status(200).json({
        success: true,
        rows: [],
        totals: { upcoming: 0, late: 0, done: 0, done_late: 0, cancelled: 0 },
      });
    }

    // Closed patients drop off the Follow-ups/Family Sessions tracking pages too.
    const filter = { isActive: { $ne: false } };
    if (req.user.role === ROLES.ASSISTANT_DOCTOR) {
      filter.assignedDoctor = req.user._id;
      filter.approvalStatus = { $ne: 'pending' }; // treat missing (pre-existing patients) as approved
    } else if (req.user.role === ROLES.PSYCHOLOGIST) {
      filter.assignedPsychologist = req.user._id;
      filter.approvalStatus = { $ne: 'pending' }; // treat missing (pre-existing patients) as approved
    }

    const rangeStart = req.query.from ? new Date(req.query.from) : null;
    const rangeEnd = req.query.to ? new Date(req.query.to) : null;
    const hasRange = rangeStart && rangeEnd && !Number.isNaN(rangeStart.getTime()) && !Number.isNaN(rangeEnd.getTime());

    if (hasRange) {
      filter[`stages.${fieldKey}`] = { $elemMatch: { dateTime: { $gte: rangeStart, $lte: rangeEnd } } };
    } else {
      filter[`stages.${fieldKey}.0`] = { $exists: true };
    }

    // Only this one schedule field is ever read here — selecting the whole "stages" tree
    // (payments, medicine/courier data, record files) made this scan very slow at scale.
    let query = Patient.find(filter)
      .select(
        `patientName patientCode category stages.number assignedDoctor assignedPsychologist `
        + `stages.${fieldKey}.dateTime stages.${fieldKey}.status stages.${fieldKey}.followUpType `
        + `stages.${fieldKey}.notes stages.${fieldKey}.createdByName stages.${fieldKey}.trackerSubmissionUrl `
        + `stages.${fieldKey}.videoRequestedAt stages.${fieldKey}.videoRequestedByName `
        + `stages.${fieldKey}.videoUrl stages.${fieldKey}.videoFileName stages.${fieldKey}.videoSize `
        + `stages.${fieldKey}.cancelReason stages.${fieldKey}.cancelledAt stages.${fieldKey}.cancelledByName `
        + `stages.${fieldKey}.delivery.key stages.${fieldKey}.delivery.title stages.${fieldKey}.delivery.template stages.${fieldKey}.delivery.auto `
        + `stages.${fieldKey}.delivery.role stages.${fieldKey}.delivery.mode stages.${fieldKey}.delivery.duration `
        + `stages.${fieldKey}.delivery.confirmedAt stages.${fieldKey}.delivery.missedAt stages.${fieldKey}.delivery.missReason stages.${fieldKey}.delivery.rescheduledTo`
      )
      .lean();
    if (groupByAssignedDoctor) {
      query = query.populate('assignedDoctor', 'name');
    }
    if (groupByAssignedPsychologist) {
      query = query.populate('assignedPsychologist', 'name');
    }
    const patients = await query;

    const grouped = new Map();
    const emptyCounts = () => ({ upcoming: 0, late: 0, done: 0, done_late: 0, cancelled: 0 });

    patients.forEach((p) => {
      const patientAssignee = groupByAssignedDoctor
        ? (p.assignedDoctor && p.assignedDoctor.name) || 'Unassigned'
        : (p.assignedPsychologist && p.assignedPsychologist.name) || 'Unassigned';

      (p.stages || []).forEach((s) => {
        (s[fieldKey] || []).filter((e) => {
          if (!hasRange) return true;
          const date = e.dateTime ? new Date(e.dateTime) : null;
          return date && date >= rangeStart && date <= rangeEnd;
        }).forEach((e) => {
          const formatted = formatScheduleEntry(e);
          const assignee = groupByAssignedDoctor || groupByAssignedPsychologist
            ? patientAssignee
            : formatted.createdByName || 'Unassigned';

          if (!grouped.has(assignee)) {
            grouped.set(assignee, { assignee, counts: emptyCounts(), entries: [] });
          }
          const bucket = grouped.get(assignee);
          bucket.counts[formatted.displayStatus] += 1;
          bucket.entries.push({
            ...formatted,
            patientId: p._id,
            patientName: p.patientName,
            category: p.category,
            categoryLabel: CATEGORY_LABELS[p.category],
            stageNumber: s.number,
            stageLabel: STAGE_LABELS[s.number],
          });
        });
      });
    });

    const rows = Array.from(grouped.values()).sort((a, b) => a.assignee.localeCompare(b.assignee));

    const totals = rows.reduce((acc, row) => {
      Object.keys(acc).forEach((key) => {
        acc[key] += row.counts[key];
      });
      return acc;
    }, emptyCounts());

    res.status(200).json({ success: true, rows, totals });
  });

const getScheduleReminders = asyncHandler(async (req, res) => {
  // Reminder visibility:
  //  - Manager and Doctor see late/upcoming reminders across the working team.
  //  - Assistant Doctor sees their assigned patients' follow-ups.
  //  - Psychologist sees their assigned patients' family sessions.
  //  - Post Counselor sees medicine connect reminders for stages assigned to them.
  //  - Admin does not receive these operational reminders.
  const reminderRoles = [ROLES.MANAGER, ROLES.DOCTOR, ROLES.ASSISTANT_DOCTOR, ROLES.PSYCHOLOGIST, ROLES.POST_COUNSELOR];
  if (!reminderRoles.includes(req.user.role)) {
    return res.status(200).json({ success: true, count: 0, reminders: [] });
  }

  // Closed patients never generate reminders for anyone.
  const filter = { isActive: { $ne: false } };
  if (req.user.role === ROLES.ASSISTANT_DOCTOR) {
    filter.assignedDoctor = req.user._id;
    filter.approvalStatus = { $ne: 'pending' }; // treat missing (pre-existing patients) as approved
  } else if (req.user.role === ROLES.PSYCHOLOGIST) {
    filter.assignedPsychologist = req.user._id;
    filter.approvalStatus = { $ne: 'pending' }; // treat missing (pre-existing patients) as approved
  }

  const includeUpcoming24 = req.query.window === '24h';
  // This runs on every 15s poll from the reminder bell/toasts, and for Manager/Post
  // Counselor it scans the whole collection — keep the projection to just the schedule/
  // medicine-connect fields collectScheduleReminders reads, not the full "stages" tree.
  // The scan is the slow part on our database link; it is shared by every screen asking for the same role / person
  // and refreshed in the background (utils/readCache), so the bell and toasts answer at once.
  const patients = await cached(`schedule-patients|${JSON.stringify(filter)}`, () => Patient.find(filter)
    .select(
      'patientName patientCode category stages.number stages.followUps stages.familySessions '
      + 'stages.medicineNextConnectDate stages.medicineConnectDone stages.medicineNextConnectNote stages.postCounselor '
      + 'stages.medicineRequest.requestId stages.medicineRequest.courier.status stages.medicineRequest.courier.deliveredAt stages.medicineRequest.courier.deliveredByName '
      + 'stages.medicineRequests.requestId stages.medicineRequests.courier.status stages.medicineRequests.courier.deliveredAt stages.medicineRequests.courier.deliveredByName '
      + 'assignedDoctor assignedPsychologist'
    )
    .populate('assignedDoctor', 'name')
    .populate('assignedPsychologist', 'name')
    .populate('stages.postCounselor', 'name')
    .lean());

  const reminders = collectScheduleReminders(patients, req.user, { includeUpcoming24 });
  res.status(200).json({ success: true, count: reminders.length, reminders });
});

// The optional popup after a follow-up / family session is done: "Facing problem" or
// "Improvement found" with a note. "None" sends nothing. A done entry can be noted again later.
const setScheduleOutcome = (fieldKey) =>
  asyncHandler(async (req, res) => {
    if (cannotUpdateScheduleType(req.user, fieldKey)) {
      return res.status(403).json({ success: false, message: 'You do not have permission to update this schedule' });
    }
    const stageNum = parseInt(req.params.number, 10);
    if (!STAGES.includes(stageNum)) {
      return res.status(400).json({ success: false, message: 'Invalid phase number' });
    }
    const outcome = String(req.body.outcome || '').trim();
    const note = String(req.body.note || '').trim();
    if (outcome && !SCHEDULE_OUTCOMES.includes(outcome)) {
      return res.status(400).json({ success: false, message: 'Choose Facing problem or Improvement found' });
    }
    if (outcome && !note) {
      return res.status(400).json({ success: false, message: outcome === 'problem' ? 'Write the problem the patient is facing' : 'Write what improvement was found' });
    }
    if (note.length > 2000) {
      return res.status(400).json({ success: false, message: 'Keep the note under 2000 characters' });
    }

    const patient = await Patient.findById(req.params.id);
    if (!patient) {
      return res.status(404).json({ success: false, message: 'Patient not found' });
    }
    if (!canAccessPatient(req.user, patient)) {
      return res.status(403).json({ success: false, message: 'This patient is not assigned to you' });
    }
    const stageEntry = (patient.stages || []).find((stage) => stage.number === stageNum);
    const entry = stageEntry?.[fieldKey]?.id(req.params.entryId);
    if (!entry) {
      return res.status(404).json({ success: false, message: 'Entry not found' });
    }
    if (entry.status !== 'completed') {
      return res.status(400).json({ success: false, message: 'Mark the session done first' });
    }

    const label = fieldKey === 'followUps' ? 'Follow-up' : 'Family session';
    entry.outcome = outcome;
    entry.outcomeNote = outcome ? note : '';
    entry.outcomeAt = outcome ? new Date() : null;
    entry.outcomeByName = outcome ? req.user.name || '' : '';
    addActivity(
      patient,
      req.user,
      outcome ? `${label} outcome noted for Phase ${stageNum}: ${SCHEDULE_OUTCOME_LABELS[outcome]}` : `${label} outcome cleared for Phase ${stageNum}`,
      outcome ? note : ''
    );
    await patient.save();

    const month = monthKeyOf(entry.completedAt || entry.dateTime);
    try {
      await syncImprovementToMarketing(patient, month, req.user);
    } catch (syncError) {
      // The outcome is saved; the marketing sheet catches up on the next note.
      console.error('Digital marketing improvement sync failed:', syncError.message);
    }

    await populateAssignments(patient);
    res.status(200).json({ success: true, patient: formatPatient(patient, req.user, { includeActivity: true }) });
  });

const addFollowUp = addScheduleEntry('followUps');
const updateFollowUp = updateScheduleEntry('followUps');
const deleteFollowUp = deleteScheduleEntry('followUps');
const addFamilySession = addScheduleEntry('familySessions');
const updateFamilySession = updateScheduleEntry('familySessions');
const deleteFamilySession = deleteScheduleEntry('familySessions');
const setFollowUpOutcome = setScheduleOutcome('followUps');
const setFamilySessionOutcome = setScheduleOutcome('familySessions');
const getFollowUps = listScheduleEntries('followUps', { groupByAssignedDoctor: true });
const getFamilySessions = listScheduleEntries('familySessions', { groupByAssignedDoctor: true });

module.exports = {
  setPatientTag, listTaggedPatients,
  getPatients, exportPatients,
  checkPatientCode,
  getDashboardStats,
  getStaffDashboardStats,
  getPaymentsLedger,
  getRefundsLedger,
  getPatientById, getPatientPurchaseOrders,
  deletePatient,
  deletePatientAttachment,
  getPatientCallLogs,
  getPatientPhoneCalls,
  getPatientCallRecording,
  getPatientRecordRoom,
  createPatient,
  createPatientRecord,
  addPoPaperImages,
  getPendingApprovals,
  approvePatient,
  updatePatientStatus,
  updatePatient,
  updatePatientStage,
  addStagePayment,
  updateStagePayment,
  deleteStagePayment,
  approveStagePayment,
  cancelStagePayment, getPaymentCancelAlerts, checkPaymentCancelAlert,
  initiatePaymentRefund,
  updatePaymentRefund,
  uploadStageRecord,
  deleteStageRecordScan,
  requestStageMedicine,
  listMedicineRequests,
  updateMedicineRequestStatus,
  deleteMedicineRequest,
  deleteCourierRequest,
  listCourierRequests,
  updateCourierRequest,
  addFollowUp,
  updateFollowUp,
  uploadFollowUpVideo,
  deleteFollowUp,
  addFamilySession,
  updateFamilySession,
  deleteFamilySession,
  setFollowUpOutcome,
  setFamilySessionOutcome,
  getFollowUps,
  getFamilySessions,
  getScheduleReminders,
};

const formatActivityEntry = (entry) => ({
  id: entry._id,
  action: entry.action,
  details: entry.details || '',
  actorName: entry.actorName || 'System',
  actorRole: entry.actorRole || '',
  createdAt: entry.createdAt,
});
