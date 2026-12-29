const crypto = require('crypto');
const mongoose = require('mongoose');
const Patient = require('../models/Patient');
const { cached } = require('../utils/readCache');
const PurchaseOrder = require('../models/PurchaseOrder');
const BankAccount = require('../models/BankAccount');
const { asyncHandler } = require('../middleware/errorHandler');
const { ROLES, isAdminLike } = require('../constants/roles');
const { STAGES } = require('../constants/treatmentStages');
const { supplyOption, supplyOptionByLabel, supplyLabel, AGE_BANDS, ageBandByLabel, ageBandFor } = require('../constants/supplyPlans');
const { setPhaseAge, phaseAge } = require('../utils/phaseAge');
const purchase = require('../utils/purchaseOrderRecord');
const { assertPurchaseComplete, withBankName, paymentFromPaper } = require('../utils/convertPatient');
const { createWithPoNumber } = require('../utils/poNumber');
const { parseUtrEntries, resolveUtrs } = require('../utils/utrEntries');
const { resolveSplit, modeLabelOf } = require('../utils/splitPayment');
const { readCardMode, resolveCardCharge, chargeText } = require('../utils/cardCharge');
const { buildPoView, STAGE_KEYS, isPendingStage, findRequest } = require('../utils/purchaseOrderFlow');
const { poPaymentSummary, earlierPhaseBalance } = require('../utils/poPayment');
const { beginSupplyRound } = require('../utils/transitFlow');

const PO_VIEW_ROLES = [ROLES.ADMIN, ROLES.DOCTOR, ROLES.MANAGER, ROLES.POST_COUNSELOR, ROLES.IN_TRANSIT];
const PO_CREATE_ROLES = [ROLES.ADMIN, ROLES.DOCTOR, ROLES.POST_COUNSELOR, ROLES.IN_TRANSIT];
const PO_VERIFY_ROLES = [ROLES.ADMIN, ROLES.DOCTOR, ROLES.IN_TRANSIT];

const fail = (message, statusCode = 400) => { throw Object.assign(new Error(message), { statusCode }); };
const clean = (value, max = 300) => String(value ?? '').trim().replace(/[\r\n\t]+/g, ' ').slice(0, max);
// The checklist lines ticked on a verification step.
const checksOf = (body) => (Array.isArray(body?.checks) ? body.checks.map((c) => clean(c, 250)).filter(Boolean).slice(0, 10) : []);
const longText = (value, max = 2000) => String(value ?? '').trim().slice(0, max);
const fileItems = (files = [], folder = 'purchase-orders') => files.map((file) => ({ url: `/uploads/${folder}/${file.filename}`, fileName: file.originalname }));
// Single-field uploads give an array, multi-field uploads give { field: [...] }.
const filesOf = (req, field) => (Array.isArray(req.files) ? req.files : (req.files?.[field] || []));
const parseDay = (value, label, { required = false } = {}) => {
  const text = clean(value, 40);
  if (!text) { if (required) fail(`Enter the ${label}`); return null; }
  const d = /^\d{4}-\d{2}-\d{2}$/.test(text) ? new Date(`${text}T00:00:00.000+05:30`) : new Date(text);
  if (Number.isNaN(d.getTime())) fail(`Enter a valid ${label}`);
  return d;
};
const amountOf = (value, label, { min = 0 } = {}) => {
  const raw = String(value ?? '').replace(/,/g, '').trim();
  if (raw === '') return 0;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min || n > 100000000) fail(`Enter a valid ${label}`);
  return Math.round(n * 100) / 100;
};
const parseSupply = (body, { required = false } = {}) => {
  const [plan, part] = body.supplyKey ? String(body.supplyKey).split(':') : [body.supplyPlan, body.supplyPart];
  if (!plan && !part) { if (required) fail('Select the supply category (6 months / 1+5 / 2+4 / custom months)'); return null; }
  const option = supplyOption(plan, part);
  if (!option) fail(plan === 'CUSTOM' ? 'Custom supply: choose the months / days of medicine (1 day to 12 months)' : 'Select a valid supply category');
  return option;
};
const { fixedReadyDate, readyDateFromPostCounselling, canOverrideFixed } = require('../utils/medicineDelay');
const { patientDocuments } = require('../utils/patientDocuments');
const { emitMedicineJobChanged } = require('../realtime/salesSheetSocket');
const { cleanCaseCategory, patientCaseCategory } = require('../utils/caseCategory');
const { assertExceptionApproved } = require('../utils/paymentException');
const adminEdit = require('../utils/poAdminEdit');
const fullEdit = require('../utils/poFullEdit');
const { syncEntryFromPo } = require('../utils/postCounselingAdminEdit');
const { accountRole } = require('../constants/platform');
const event = (po, user, action, details = '') => po.events.push({ at: new Date(), action, details, byName: user.name, byRole: user.role });
const logActivity = (patient, user, action, details = '') => patient.activityLog.push({ action, details, actorName: user.name, actorRole: user.role });

const loadPo = async (id) => {
  if (!mongoose.Types.ObjectId.isValid(String(id))) fail('Purchase order not found', 404);
  const po = await PurchaseOrder.findById(id);
  if (!po) fail('Purchase order not found', 404);
  return po;
};
const loadPatient = async (id) => {
  const patient = await Patient.findById(id);
  if (!patient) fail('Patient not found', 404);
  return patient;
};
// Older patients may be missing a phase entry; add the empty one instead of failing.
const stageOf = (patient, number) => {
  let stage = patient.stages.find((s) => s.number === number);
  if (!stage) {
    patient.stages.push({ number });
    stage = patient.stages.find((s) => s.number === number);
  }
  if (!stage.transit) stage.transit = {};
  return stage;
};
// The PO details page also shows the Medicine Department's progress on this PO's request.
const respond = async (res, po, patient, status = 200) => {
  let job = null;
  if (po.medicineRequestId) {
    try { const MedicineJob = require('../models/MedicineJob'); job = await MedicineJob.findOne({ patient: po.patient, phase: po.phase, requestId: po.medicineRequestId }).lean(); } catch { job = null; }
  }
  const [documents, caseCategory] = await Promise.all([patientDocuments(patient), patientCaseCategory(patient)]);
  // The other POs of the phase: each PO is paid on its own.
  const phasePos = mongoose.connection.readyState === 1 ? await PurchaseOrder.find({ patient: po.patient, phase: po.phase }).select('poNumber amount paymentIds medicineRequestId status ownPaymentsOnly createdAt carriedForwardAmount').lean() : [];
  res.status(status).json({ success: true, purchaseOrder: { ...buildPoView(po, patient.toObject ? patient.toObject() : patient, { includeEvents: true, job, phasePos }), patientDocuments: documents, patientCaseCategory: caseCategory } });
};

// Validates the payment typed on a PO form. Returns null when no payment was entered.
const paymentFromBody = async (body, files, user, poNumber) => {
  // "Card" on the form: saved as online + paid by card, with its card charge in its own field (utils/cardCharge).
  const cardMode = readCardMode(body.paymentMode, body.paidByCard);
  const mode = cardMode.paymentMode;
  // Paid partly online / cash / card the same day: one payment, its amount is the total of the parts.
  const split = mode === 'split' && (body.splits || body.paymentAmount) ? resolveSplit(body.splits) : null;
  // Several same-day transfers (UTRs) make up one payment: its amount is their total.
  const utrs = resolveUtrs({ entries: mode === 'online' ? parseUtrEntries(body.utrEntries) : [], amount: null, utr: body.utr, transactionId: body.transactionId });
  const amount = split ? split.amount : utrs.utrEntries.length ? utrs.amount : amountOf(body.paymentAmount, 'payment amount');
  if (!amount) return null;
  if (!['cash', 'online', 'split'].includes(mode)) fail('Select cash, online or split for the payment');
  let bank = { payToBank: null, payToBankName: '' };
  if (mode === 'online' || split) {
    if (!split && !clean(utrs.utr, 120) && !utrs.utrEntries.length) fail(cardMode.paidByCard ? 'Enter the card slip / approval number of the card payment' : 'Enter the UTR / reference of the online payment');
    if (split ? split.needsProof && !files.length : !files.length) fail(split ? 'Attach the payment screenshot of the online part' : cardMode.paidByCard ? 'Attach the card slip / payment screenshot' : 'Attach the payment screenshot');
    const bankId = clean(body.payToBank, 24);
    if (bankId) {
      if (!mongoose.Types.ObjectId.isValid(bankId)) fail('Select a valid bank');
      const found = await BankAccount.findOne({ _id: bankId, isActive: true }).lean();
      if (!found) fail('Select an active bank');
      bank = { payToBank: found._id, payToBankName: found.displayName || found.name };
    }
  } else if (mode === 'cash' && !clean(body.receivedBy, 120)) fail('Enter who received the cash');
  const items = fileItems(files);
  // The card charge never goes into the amount: the PO balance goes down by the amount only.
  const card = resolveCardCharge({ paymentMode: mode, paidByCard: cardMode.paidByCard, amount, splits: split?.splits, cardCharge: body.cardCharge });
  return {
    _id: new mongoose.Types.ObjectId(),
    amount, date: parseDay(body.paymentDate, 'payment date') || new Date(), paymentMode: mode,
    paidByCard: card.paidByCard, cardCharge: card.cardCharge,
    ...bank,
    utr: mode === 'online' ? clean(utrs.utr, 1000) : split ? split.utr : '',
    transactionId: mode === 'online' ? clean(utrs.transactionId, 1000) : '',
    utrEntries: mode === 'online' ? utrs.utrEntries : [],
    receivedBy: mode === 'cash' ? clean(body.receivedBy, 120) : split ? split.receivedBy : '',
    splits: split ? split.splits : [],
    notes: [`PO ${poNumber}`, longText(body.paymentNotes, 1500)].filter(Boolean).join(' | '),
    screenshotUrl: items[0]?.url || null, screenshotFiles: items,
    recordedByName: user.name, recordedBy: user._id || null, approvalStatus: 'pending',
  };
};

// Every PO with its patient, as list views (used by the list and by the sidebar task counts).
// Shared for a minute by every screen asking for the same views, refreshed behind them after a save (utils/readCache).
// A deleted PO leaves every list at once: the cached answer may still be the one from before the delete.
// fresh: the caller has just saved and waits for the list as it is now (the card it edited must not read old).
const deletedPoIds = new Set();
const loadPoViews = (filter = { patient: { $ne: null } }, options = {}) => cached(`po-views|${JSON.stringify(filter)}|${Boolean(options.includeHandover)}`, () => buildPoViews(filter, options), { fresh: Boolean(options.fresh) })
  .then((views) => (deletedPoIds.size ? views.filter((v) => !deletedPoIds.has(v.id)) : views));
const buildPoViews = async (filter, { includeHandover = false } = {}) => {
  const pos = await PurchaseOrder.find(filter).select('-events').sort({ createdAt: -1 }).limit(2000).lean();
  const patientIds = [...new Set(pos.map((po) => String(po.patient)))];
  const patients = await Patient.find({ _id: { $in: patientIds } })
    .select(`patientName patientCode number age category approvalStatus currentStage isActive stages.number stages.totalAmount stages.payments stages.transit stages.medicineRequest stages.medicineRequests stages.medicineExplainDate stages.carePlan${includeHandover ? ' guardianName relativeName address city assignedDoctor' : ''}`)
    .populate(includeHandover ? { path: 'assignedDoctor', select: 'name' } : [])
    .lean();
  const byId = new Map(patients.map((p) => [String(p._id), p]));
  const MedicineJob = require('../models/MedicineJob');
  const jobs = await MedicineJob.find({ patient: { $in: patientIds } }).select('patient phase requestId currentStage status hold stages.key stages.doneAt stages.doneByName').lean();
  const jobOf = new Map(jobs.map((j) => [`${j.patient}-${j.phase}-${j.requestId}`, j]));
  // The POs of each patient's phase, grouped once (a filter per PO was slow with many POs).
  const phasePosOf = new Map();
  pos.forEach((o) => { const key = `${o.patient}-${o.phase}`; if (!phasePosOf.has(key)) phasePosOf.set(key, []); phasePosOf.get(key).push(o); });
  return pos.filter((po) => byId.has(String(po.patient)))
    .map((po) => buildPoView(po, byId.get(String(po.patient)), { includeHandover, job: po.medicineRequestId ? jobOf.get(`${po.patient}-${po.phase}-${po.medicineRequestId}`) || null : null, phasePos: phasePosOf.get(`${po.patient}-${po.phase}`) || [] }));
};

// Courier Requests / Delivered Couriers: every PO whose medicine In Transit has scheduled (courier, porter or self
// pickup with its expected date), read from the PO's In Transit timeline. It is "to send" until it is dispatched or
// collected, then it is under "delivered" (on the way until the patient's receipt is confirmed).
// The In Transit step the case is on now (or "Treatment started" once all are done).
const transitNowOf = (v) => {
  const now = v.steps.find((s) => s.branch === 'transit' && s.state === 'current');
  if (now) return { key: now.key, label: now.label, waitText: now.waitText || '' };
  return v.steps.some((s) => s.key === 'started' && s.done) ? { key: 'started', label: 'Treatment started', waitText: '', done: true } : null;
};
const MED_LABEL = { requested: 'Waiting for Medicine Dept', in_process: 'Being prepared', made: 'Medicine ready', sent_to_courier: 'Released by Medicine Dept' };
const courierHandovers = async () => {
  const views = await loadPoViews({ status: 'verified', medicineRequestId: { $nin: ['', null] } }, { includeHandover: true });
  // A PO whose medicine already left but is no longer the phase's current request keeps its own courier record.
  const earlier = views.filter((v) => !v.isPhaseCurrentRequest && v.medicine && ['dispatched', 'delivered'].includes(v.courier?.status)).map((v) => ({
    poId: v.id, poNumber: v.poNumber, patientId: v.patientId, patientName: v.patientName, patientCode: v.patientCode, patientPhone: v.patientPhone, phase: v.phase, supplyLabel: v.supplyLabel,
    section: 'delivered', received: v.courier.status === 'delivered', mode: v.courier.deliveryMode === 'self' ? 'pickup' : v.courier.deliveryMode || 'courier', expectedAt: null,
    medicine: { status: v.medicine.status, label: MED_LABEL[v.medicine.status] || v.medicine.status, readyByDate: v.medicine.readyByDate, requestedAt: v.medicine.requestedAt },
    payment: v.poPayment, nextStep: transitNowOf(v), delay: v.delay,
    courier: { status: v.courier.status, partner: v.courier.courierPartner, tracking: v.courier.trackingNumber, receivedByName: v.courier.receivedByName, deliveredAt: v.courier.deliveredAt, dispatchedAt: v.courier.dispatchedAt, packageImages: [], deliveryProofImages: [] },
  }));
  return [...earlier, ...views.filter((v) => v.isPhaseCurrentRequest && v.handover?.mode && v.medicine && v.medicine.status !== 'cancelled'
    && (v.steps.find((s) => s.key === 'scheduled')?.done || ['dispatched', 'delivered'].includes(v.handover.courier.status)))
    .map((v) => {
      const h = v.handover;
      const pickup = h.mode === 'pickup';
      const sent = pickup ? h.courier.status === 'delivered' : ['dispatched', 'delivered'].includes(h.courier.status);
      const transitNow = transitNowOf(v);
      return {
        poId: v.id, poNumber: v.poNumber, patientId: v.patientId, patientName: v.patientName, patientCode: v.patientCode, patientPhone: v.patientPhone, phase: v.phase, supplyLabel: v.supplyLabel,
        section: sent ? 'delivered' : 'pending', received: h.courier.status === 'delivered',
        mode: h.mode, expectedAt: pickup ? h.pickupAt : h.dispatchAt, plannedCourier: h.plannedCourier, plannedAddress: h.plannedAddress, planNote: pickup ? h.pickupNote : h.planNote,
        scheduledByName: h.setByName, scheduledAt: h.setAt, explanationAt: h.explanationAt, explanationMode: h.explanationMode, pcc: h.pcc.name,
        medicine: { status: v.medicine.status, label: MED_LABEL[v.medicine.status] || v.medicine.status, readyByDate: v.medicine.readyByDate, requestedAt: v.medicine.requestedAt },
        payment: v.poPayment,
        nextStep: transitNow,
        delay: v.delay, courier: h.courier,
      };
    })].sort((a, b) => new Date(a.expectedAt || 0) - new Date(b.expectedAt || 0));
};

// ---- "Ready, Not Delivered": medicines made (doctor's final verification passed) that have not reached the patient yet,
// with every reason it is held: release, the call, the schedule, payment / PO paper, the dispatch, the receipt, a late
// follow-up, a passed schedule date, a hold - plus In Transit's own note.
const DAY_MS = 86400000;
const istDayOf = (v) => new Date(v).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const daysSince = (v, now = new Date()) => (v ? Math.max(0, Math.round((Date.parse(istDayOf(now)) - Date.parse(istDayOf(v))) / DAY_MS)) : null);
const readyNotDelivered = async (now = new Date()) => {
  const views = await loadPoViews({ status: 'verified', medicineRequestId: { $nin: ['', null] } }, { includeHandover: true });
  return readyNotDeliveredFrom(views, now);
};
const readyNotDeliveredFrom = (views, now = new Date()) => {
  return views.filter((v) => v.status === 'verified' && v.isPhaseCurrentRequest && v.medicine && ['made', 'sent_to_courier'].includes(v.medicine.status) && v.courier?.status !== 'delivered' && !v.phaseRemoved)
    .map((v) => {
      const h = v.handover || {};
      const step = (key) => v.steps.find((s) => s.key === key);
      const open = (key) => { const s = step(key); return s && s.state !== 'done' ? s : null; };
      const dispatched = v.courier?.status === 'dispatched';
      const pickup = h.mode === 'pickup';
      const plannedAt = pickup ? h.pickupAt : h.dispatchAt;
      const reasons = [];
      if (v.phaseHold) reasons.push({ tone: 'danger', text: 'On hold' });
      if (open('released')) reasons.push({ tone: 'warning', text: 'Not released by Medicine Department yet', detail: open('released').waitText });
      if (open('calls')) reasons.push({ tone: 'warning', text: 'Delivery schedule call not done', detail: open('calls').text || open('calls').waitText });
      (v.callFollowUps || []).filter((f) => f.overdue).forEach((f) => reasons.push({ tone: f.lateDays ? 'danger' : 'warning', text: `Follow-up call due (${f.label})${f.lateDays ? ` - ${f.lateDays} day${f.lateDays === 1 ? '' : 's'} late` : ''}` }));
      if (open('scheduled')) reasons.push({ tone: 'warning', text: 'Delivery not scheduled' });
      const pay = v.poPayment || {};
      if (pay.pendingCount) reasons.push({ tone: 'warning', text: `${pay.pendingCount} payment${pay.pendingCount === 1 ? '' : 's'} waiting for verification` });
      else if (open('fullpay')) reasons.push({ tone: 'warning', text: /PO paper/.test(open('fullpay').waitText || '') ? 'PO paper not signed by patient' : 'No payment verified yet', detail: `Paid Rs ${pay.amountPaid || 0} of Rs ${pay.totalAmount || 0}` });
      if (!dispatched && plannedAt && new Date(plannedAt) < now && istDayOf(plannedAt) !== istDayOf(now)) reasons.push({ tone: 'danger', text: `${pickup ? 'Pickup' : 'Dispatch'} date passed ${daysSince(plannedAt, now)} day${daysSince(plannedAt, now) === 1 ? '' : 's'} ago`, detail: istDayOf(plannedAt) });
      if (dispatched) reasons.push({ tone: 'info', text: `On the way since ${istDayOf(v.courier.dispatchedAt || now)} - receipt not confirmed`, detail: [v.courier.courierPartner, v.courier.trackingNumber].filter(Boolean).join(' / ') });
      else if (!reasons.length && open('handover')) reasons.push({ tone: 'warning', text: pickup ? 'Waiting for the patient to collect' : 'Ready to dispatch' });
      const madeAt = v.medicine.madeAt;
      return {
        poId: v.id, poNumber: v.poNumber, patientId: v.patientId, patientName: v.patientName, patientCode: v.patientCode, patientPhone: v.patientPhone, phase: v.phase, supplyLabel: v.supplyLabel,
        madeAt, releasedAt: v.medicine.releasedAt, waitingDays: daysSince(madeAt, now),
        state: dispatched ? 'on_the_way' : v.medicine.status === 'made' ? 'not_released' : 'not_sent',
        mode: h.mode || '', plannedAt, nextStep: transitNowOf(v), reasons, note: h.stuckNote || null,
        payment: pay,
      };
    })
    .sort((a, b) => (b.waitingDays ?? 0) - (a.waitingDays ?? 0));
};
// @route GET /api/courier/ready-not-delivered
const listReadyNotDelivered = asyncHandler(async (req, res) => {
  const rows = await readyNotDelivered();
  res.json({ success: true, count: rows.length, rows });
});

// Self Pickup Schedule lists the pickups, Porter / Courier Schedule the rest.
const byDelivery = (kind) => (r) => (kind === 'pickup' ? r.mode === 'pickup' : kind === 'shipped' ? r.mode !== 'pickup' : true);

// @route GET /api/courier/handovers?section=pending|delivered&mode=pickup|shipped
const listCourierHandovers = asyncHandler(async (req, res) => {
  const section = req.query.section === 'delivered' ? 'delivered' : 'pending';
  const rows = (await courierHandovers()).filter((r) => r.section === section).filter(byDelivery(req.query.mode));
  if (section === 'delivered') rows.sort((a, b) => new Date(b.courier.deliveredAt || b.courier.dispatchedAt || 0) - new Date(a.courier.deliveredAt || a.courier.dispatchedAt || 0));
  res.json({ success: true, count: rows.length, rows });
});

// @route GET /api/purchase-orders?stage=&q=&patient=&fresh=1
const listPurchaseOrders = asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.patient) {
    if (!mongoose.Types.ObjectId.isValid(String(req.query.patient))) fail('Invalid patient');
    filter.patient = req.query.patient;
  } else filter.patient = { $ne: null };
  let items = await loadPoViews(filter, { fresh: req.query.fresh === '1' });
  const q = clean(req.query.q, 100).toLowerCase();
  if (q) items = items.filter((item) => [item.poNumber, item.patientName, item.patientCode, item.patientPhone].some((v) => String(v || '').toLowerCase().includes(q)));
  const counts = Object.fromEntries(STAGE_KEYS.map((key) => [key, items.filter((item) => item.stageKey === key).length]));
  counts.all = items.length;
  counts.pending = items.filter((item) => isPendingStage(item.stageKey)).length;
  // Of those, how many wait for the signed-in role (orange marks on the page).
  // The Manager's own steps are the Admin's (the step lists name the Admin only).
  const myRole = isAdminLike(req.user) ? ROLES.ADMIN : req.user.role;
  const mine = items.filter((item) => item.actionBy.includes(myRole));
  const mineCounts = Object.fromEntries(STAGE_KEYS.map((key) => [key, mine.filter((item) => item.stageKey === key).length]));
  mineCounts.all = mine.length;
  mineCounts.pending = mine.length;
  counts.mine = mineCounts;
  const stage = STAGE_KEYS.includes(req.query.stage) || req.query.stage === 'pending' ? req.query.stage : '';
  if (stage === 'pending') items = items.filter((item) => isPendingStage(item.stageKey));
  else if (stage) items = items.filter((item) => item.stageKey === stage);
  res.json({ success: true, counts, items });
});

// @route GET /api/purchase-orders/:id
const getPurchaseOrder = asyncHandler(async (req, res) => {
  const po = await loadPo(req.params.id);
  const patient = await Patient.findById(po.patient).populate('assignedDoctor', 'name').lean();
  if (!patient) fail('Patient not found', 404);
  await respond(res, po, patient);
});

// The balances a new PO can take as its value: a PO's unpaid balance (verified, not carried yet), or a phase's
// earlier payments made without any PO (id "phase-N").
const carryablePos = async (patient) => {
  if (mongoose.connection.readyState !== 1) return [];
  const all = await PurchaseOrder.find({ patient: patient._id }).select('poNumber phase amount paymentIds supplyPlan supplyPart carriedForwardAmount carriedForwardTo status ownPaymentsOnly createdAt').sort({ createdAt: -1 }).lean();
  const fromPos = all.filter((po) => po.status === 'verified' && !po.carriedForwardTo).map((po) => {
    const stage = (patient.stages || []).find((s) => s.number === po.phase) || {};
    const pay = poPaymentSummary(stage, po, all.filter((o) => o.phase === po.phase));
    return { id: String(po._id), poNumber: po.poNumber, phase: po.phase, supplyLabel: supplyLabel(po.supplyPlan, po.supplyPart), amount: po.amount, paid: pay.amountPaid, pending: pay.pendingAmount || 0, balance: pay.remaining };
  }).filter((p) => p.balance > 0);
  const fromPhases = (patient.stages || []).map((stage) => {
    const earlier = earlierPhaseBalance(stage, all.filter((o) => o.phase === stage.number));
    return earlier && { id: `phase-${stage.number}`, noPo: true, poNumber: `Phase ${stage.number} payments (no PO)`, phase: stage.number, supplyLabel: '', amount: earlier.total, paid: earlier.paid, pending: earlier.pending, balance: earlier.balance };
  }).filter(Boolean);
  return [...fromPhases, ...fromPos];
};

// @route GET /api/purchase-orders/form?patient=&phase=
// The PO paper (sections F, G, H) prefilled for a new purchase order of an existing patient.
const getPurchaseOrderForm = asyncHandler(async (req, res) => {
  const patient = await Patient.findById(req.query.patient).lean();
  if (!patient) fail('Patient not found', 404);
  const phase = STAGES.includes(parseInt(req.query.phase, 10)) ? parseInt(req.query.phase, 10) : (patient.currentStage || 1);
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const registration = {
    category: patient.category, fatherName: patient.fatherName || patient.guardianName || '', motherName: patient.motherName || '',
    fatherNumber: patient.number || '', motherNumber: patient.alternateNumber || '',
  };
  const values = purchase.defaults({ record: null, registration, counselorName: req.user.name, today });
  values.orderedTreatment = `${{ mental_health: 'Mental Health', other: 'Other' }[patient.category] || 'Autism / ADHD'} / Phase ${phase}`;
  res.json({ success: true, definitions: purchase.definitions(), values, contacts: registration, phase, previous: await carryablePos(patient) });
});

// @route POST /api/purchase-orders/upload   (multipart: screenshot[]) - PO paper images and payment screenshots
const uploadPaperFiles = asyncHandler(async (req, res) => {
  const files = (req.files || []).map((file) => ({ url: `/uploads/payments/${file.filename}`, fileName: file.originalname }));
  if (!files.length) fail('Choose an image first');
  res.status(201).json({ success: true, files });
});

// @route POST /api/purchase-orders   body: { patientId, phase, fee, purchase: <PO paper values> }
// A new purchase order for any phase of an existing patient, filled on the same PO paper as at conversion (payment
// collection, EMI, PO & consent, PO image, payment screenshots or cash details). The number is generated here. The
// amount received becomes a pending phase payment linked to this PO, exactly like the payment saved at conversion.
const createPurchaseOrder = asyncHandler(async (req, res) => {
  const body = req.body || {};
  const patient = await loadPatient(body.patientId);
  if (patient.isActive === false) fail('This patient is closed. Reactivate the patient first');
  const phase = parseInt(body.phase, 10);
  if (!STAGES.includes(phase)) fail('Select the phase');
  // From a previous PO: this PO's value is that PO's unpaid balance (taken here, not typed).
  let previous = null;
  if (body.fromPoId) {
    previous = (await carryablePos(patient)).find((p) => p.id === String(body.fromPoId));
    if (!previous) fail('That balance is not open any more (paid, or taken into another PO already)');
  }
  const fee = previous ? previous.balance : amountOf(body.fee, 'PO value / approved fee');
  if (!(fee > 0)) fail('Enter the PO value (approved fee)');
  const cleaned = purchase.cleanPurchase(body.purchase, fee);
  // A PO can be made with no first payment: the mode is needed only when an amount is received now.
  if (Number(cleaned.values.amountReceivedNow || 0) > 0) assertPurchaseComplete(cleaned.values);
  const supply = supplyOptionByLabel(cleaned.values.supplyOrder);
  if (!supply) fail('Select the medicine supply on this PO (6 months / 1+5 / 2+4, or custom with the months / days)');
  // The age group (medicine dose) comes from the patient age on the paper: required, as at conversion.
  if (!ageBandByLabel(cleaned.values.ageGroup)) fail('Enter the patient age on this PO (the age group comes from it)');
  const paper = await withBankName(cleaned.values);
  const readyBy = parseDay(paper.medicineReadyDate, 'medicine ready date');
  const received = Number(paper.amountReceivedNow || 0);
  // In Transit verifies the payment from these, so a received amount must come with its proof.
  if (received > 0 && ['Online', 'Card (+3%)'].includes(paper.mode)) {
    if (!clean(paper.utrReference, 120)) fail('Enter the UTR / payment reference of the amount received');
    if (!(paper.screenshots || []).length) fail('Attach the payment screenshot');
  }
  if (received > 0 && paper.mode === 'Cash' && !clean(paper.cashReceiver || paper.cashHandedTo, 120)) fail('Enter who received the cash');

  const po = await createWithPoNumber(PurchaseOrder, {
    patient: patient._id, patientCode: patient.patientCode || '', patientName: patient.patientName,
    phase, supplyPlan: supply.plan, supplyPart: supply.part, ageBand: ageBandByLabel(paper.ageGroup),
    packageName: clean(paper.orderedTreatment, 200), amount: fee, medicineReadyDate: readyBy, notes: longText(paper.paymentNotes),
    paperImages: paper.paperImages || [], status: 'pending', source: 'manual', createdByName: req.user.name, createdByRole: req.user.role,
    // Starts fresh: only its own payments count (never the phase's earlier payments made without a PO).
    ownPaymentsOnly: true,
    // A Known person (patient tag): the exception comes approved (their payment is waived).
    ...(body.exceptionPayment === true ? { exceptionPayment: { required: true, reason: longText(body.exceptionPaymentReason), requestedAt: new Date(), requestedByName: req.user.name, ...(require('../constants/patientTags').paymentWaived(patient) ? { approvedAt: new Date(), approvedByName: 'Known person (patient tag)', approvalNotes: 'Known person: payment waived' } : {}) } } : {}),
    ...(previous ? { previousPo: previous.noPo ? null : previous.id, previousPoNumber: previous.poNumber } : {}),
    events: [{ at: new Date(), action: 'PO created', details: `Phase ${phase} | ${supply.label} | Rs ${fee}${previous ? ` | balance of ${previous.poNumber}` : ''}${received > 0 ? ` | Rs ${received} received (${paper.mode})` : ''}`, byName: req.user.name, byRole: req.user.role }],
  });
  try {
    const values = { ...paper, poNo: po.poNumber };
    po.paperValues = { ...values, totals: cleaned.totals };
    const stage = stageOf(patient, phase);
    const payment = paymentFromPaper(values, { cardCharge: cleaned.totals.cardCharge, user: req.user });
    if (payment) {
      stage.payments.push(payment);
      po.paymentIds.push(payment._id);
      event(po, req.user, 'Payment added', `Rs ${payment.amount} via ${paper.mode}${chargeText(payment.cardCharge)} - pending verification`);
      logActivity(patient, req.user, `Payment added for Phase ${phase}`, `${payment.amount} via ${paper.mode} — PO ${po.poNumber}, pending accounts approval`);
    }
    // Keep the phase fields the older screens read in step with its first purchase order.
    if (!String(stage.purchaseOrder || '').trim()) stage.purchaseOrder = po.poNumber;
    if (!Number(stage.totalAmount || 0)) stage.totalAmount = fee;
    if (!stage.packageName && po.packageName) stage.packageName = po.packageName;
    if (!stage.poPaper) stage.poPaper = { values, totals: { ...cleaned.totals, approvedProgramFee: fee }, savedAt: new Date(), savedByName: req.user.name, source: 'purchase_order' };
    if (!stage.transit.enteredAt) stage.transit.enteredAt = new Date();
    if (readyBy && !stage.transit.expectedReadyDate) stage.transit.expectedReadyDate = readyBy;
    logActivity(patient, req.user, `Purchase order created for Phase ${phase}`, `${po.poNumber} | ${supply.label} | Rs ${fee}${previous ? ` | balance of ${previous.poNumber}` : ''}`);
    // The earlier no-PO balance of a phase is taken once: the phase remembers which PO it went to.
    if (previous?.noPo) {
      stageOf(patient, previous.phase).earlierBalanceCarried = { poId: po._id, poNumber: po.poNumber, amount: fee, paid: previous.paid, total: previous.amount, at: new Date(), byName: req.user.name };
      logActivity(patient, req.user, `Phase ${previous.phase} earlier balance moved to ${po.poNumber}`, `Paid Rs ${previous.paid} of Rs ${previous.amount} without a PO; balance Rs ${fee} is now on ${po.poNumber}`);
    }
    await patient.save();
    await po.save();
    if (previous && !previous.noPo) {
      // The balance now belongs to the new PO: the earlier one no longer owes it.
      await PurchaseOrder.updateOne({ _id: previous.id, carriedForwardTo: null }, {
        $set: { carriedForwardTo: po._id, carriedForwardToNumber: po.poNumber, carriedForwardAmount: fee, carriedForwardAt: new Date() },
        $push: { events: { at: new Date(), action: 'Balance carried to a new PO', details: `Rs ${fee} to ${po.poNumber}`, byName: req.user.name, byRole: req.user.role } },
      });
    }
  } catch (error) {
    await PurchaseOrder.deleteOne({ _id: po._id }).catch(() => {});
    throw error;
  }
  await respond(res, po, patient, 201);
});

// @route PATCH /api/purchase-orders/:id   (multipart: paper[])
// Correct a PO before In Transit has checked it (the Post Counselor who made it, or the admin), or after In Transit
// sent it back. A sent-back PO goes to In Transit for checking again.
const updatePurchaseOrder = asyncHandler(async (req, res) => {
  const po = await loadPo(req.params.id);
  if (!['pending', 'rejected'].includes(po.status)) fail('A verified purchase order cannot be edited');
  const admin = canOverrideFixed(req.user);
  if (po.status === 'pending' && po.detailsVerifiedAt && !admin) fail('In Transit has already checked this PO; ask In Transit to send it back to correct it', 409);
  const body = req.body || {};
  const changes = [];
  const supply = parseSupply(body);
  // The supply is the Post Counselor's decision: they (and the admin) may change it; In Transit cannot.
  const ownsPlan = admin || req.user.role === ROLES.POST_COUNSELOR;
  const supplyChanged = supply && (supply.plan !== po.supplyPlan || supply.part !== po.supplyPart);
  if (supplyChanged && po.supplyPlan && !ownsPlan) fail('The medicine supply is set by post counselling on the PO paper; only the Post Counselor or the admin can change it', 403);
  if (supplyChanged) {
    po.supplyPlan = supply.plan; po.supplyPart = supply.part; changes.push(supply.label);
    if (po.paperValues?.supplyOrder !== undefined) { po.paperValues = { ...po.paperValues, supplyOrder: supply.label, supplyMonths: supply.custom ? String(supply.months) : '' }; po.markModified('paperValues'); }
  }
  if (body.packageName !== undefined) po.packageName = clean(body.packageName, 200);
  if (body.amount !== undefined) { po.amount = amountOf(body.amount, 'PO amount'); changes.push(`Rs ${po.amount}`); }
  if (body.medicineReadyDate !== undefined) {
    const next = parseDay(body.medicineReadyDate, 'medicine ready date');
    const changed = String(next?.getTime() || '') !== String(po.medicineReadyDate ? new Date(po.medicineReadyDate).getTime() : '');
    if (changed && po.medicineReadyDate && readyDateFromPostCounselling(po) && !admin) fail('The medicine ready date is set by post counselling on the PO paper; only the admin can change it', 403);
    if (changed) { po.medicineReadyDate = next; changes.push(`ready by ${next ? next.toISOString().slice(0, 10) : '-'}`); }
  }
  if (body.notes !== undefined) po.notes = longText(body.notes);
  const paper = fileItems(filesOf(req, 'paper'));
  if (paper.length) { po.paperImages.push(...paper); changes.push(`${paper.length} PO image(s)`); }
  const resubmitted = po.status === 'rejected';
  // A corrected PO is checked from the start again.
  if (resubmitted) Object.assign(po, { status: 'pending', detailsVerifiedAt: null, detailsVerifiedByName: '', detailsChecks: [] });
  event(po, req.user, resubmitted ? 'Corrected and sent for verification again' : 'PO edited before verification', [changes.join(' | '), resubmitted && po.rejectReason ? `answering: ${po.rejectReason}` : ''].filter(Boolean).join(' | '));
  await po.save();
  const patient = await Patient.findById(po.patient).populate('assignedDoctor', 'name').lean();
  await respond(res, po, patient);
});

// What the whole-PO edit needs to know about the work standing on a PO: its medicine request, the Medicine
// Department's job (accepted or not) and the other POs of its phase.
const editStateOf = async (po, patient, stage) => {
  const request = po.medicineRequestId ? findRequest(stage, po.medicineRequestId) : null;
  const job = request ? await require('../models/MedicineJob').findOne({ patient: patient._id, phase: po.phase, requestId: po.medicineRequestId }) : null;
  const accepted = Boolean((request && !['requested', 'cancelled'].includes(request.status)) || (job && (job.currentStage || 0) > 0));
  const phasePos = mongoose.connection.readyState === 1 ? await PurchaseOrder.find({ patient: po.patient, phase: po.phase }).select('poNumber amount paymentIds status ownPaymentsOnly createdAt').sort({ createdAt: -1 }).lean() : [];
  return { request, job, accepted, phasePos };
};

// @route GET /api/purchase-orders/:id/admin-edit
// The PO form filled as the PO stands now, for the Admin's "Edit" (utils/poFullEdit.js), with what is closed and why.
const getAdminEditForm = asyncHandler(async (req, res) => {
  if (req.user.role !== ROLES.ADMIN) fail('Only the Admin can change a purchase order at any step', 403);
  const po = await loadPo(req.params.id);
  adminEdit.assertEditable(po);
  const patient = await loadPatient(po.patient);
  const stage = stageOf(patient, po.phase);
  const locks = fullEdit.editLocks({ po, stage, ...(await editStateOf(po, patient, stage)) });
  const step = fullEdit.inStep(po);
  const pay = poPaymentSummary(stage, po, []);
  res.json({ success: true, form: {
    id: String(po._id), poNumber: po.poNumber, status: po.status, phase: po.phase, amount: Number(po.amount || 0),
    patientName: patient.patientName || po.patientName || '', patientCode: patient.patientCode || po.patientCode || '', currentStage: patient.currentStage || 1,
    definitions: purchase.definitions(), values: fullEdit.editValues(po, { patientAge: phaseAge(patient, po.phase) }),
    contacts: { fatherNumber: patient.number || '', motherNumber: patient.alternateNumber || '' },
    locks, lockedKeys: fullEdit.lockedKeys(locks),
    // Shown as their own boxes only when they no longer say what the paper says (null = they follow the paper).
    packageName: step.packageName ? null : po.packageName || '', notes: step.notes ? null : po.notes || '',
    exceptionPayment: { required: Boolean(po.exceptionPayment?.required), reason: po.exceptionPayment?.reason || '' },
    paid: Number(pay.amountPaid || 0), carried: Number(po.carriedForwardAmount || 0), carriedTo: po.carriedForwardToNumber || '',
  } });
});

// The whole PO form saved by the Admin: PO value, phase, exception payment and every box of the PO paper. Only what
// differs is changed; what is closed (utils/poFullEdit.js) stays as it is whatever was sent. No step is undone.
const editWholePurchaseOrder = async (req, res, po, body, reason) => {
  const patient = await loadPatient(po.patient);
  let stage = stageOf(patient, po.phase);
  const { request, job, accepted, phasePos } = await editStateOf(po, patient, stage);
  const locks = fullEdit.editLocks({ po, stage, request, accepted, phasePos });
  const now = new Date();
  const changes = [];
  const also = [];

  // 1. What was sent, checked before anything is written.
  const valueChange = adminEdit.adminChanges(po, { amount: body.amount });
  const fee = valueChange.length ? valueChange[0].value : Number(po.amount || 0);
  const step = fullEdit.inStep(po);
  const ownBoxes = adminEdit.adminChanges(po, { ...(step.packageName ? {} : { packageName: body.packageName }), ...(step.notes ? {} : { notes: body.notes }) });

  const base = fullEdit.editValues(po, { patientAge: phaseAge(patient, po.phase) });
  const known = { paperImages: base.paperImages, screenshots: base.screenshots };
  const before = fullEdit.normalise(base, Number(po.amount || 0), known, { tolerant: true, allowOverpaid: true });
  const sent = { ...body.purchase, ...Object.fromEntries(fullEdit.lockedKeys(locks).map((key) => [key, base[key]])) };
  const after = fullEdit.normalise(sent, fee, known, { allowOverpaid: Boolean(locks.payment) });
  const bankBefore = po.paperValues?.payToBankName || '';
  let bankAfter = bankBefore;
  if (String(after.payToBank || '') !== String(before.payToBank || '')) bankAfter = (await withBankName(after)).payToBankName;
  const paperChanges = fullEdit.paperChanges(before, after, { bankBefore, bankAfter });
  const changed = new Set(paperChanges.map((c) => c.field));

  const supply = changed.has('supplyOrder') ? supplyOptionByLabel(after.supplyOrder) : null;
  if (changed.has('supplyOrder') && !supply) fail('Select the medicine supply on this PO (6 months / 1+5 / 2+4, or custom with the months / days)');
  if (changed.has('patientAge') && !ageBandFor(after.patientAge)) fail('Enter the patient age on this PO (the age group comes from it)');
  const dateChanged = changed.has('medicineReadyDate');
  const readyBy = dateChanged ? parseDay(after.medicineReadyDate, 'medicine ready date') : po.medicineReadyDate;
  if (dateChanged && !readyBy && request && request.status !== 'cancelled') fail('Enter the medicine ready expected date: medicine is already requested on this PO');

  const paymentChanged = fullEdit.PAYMENT_KEYS.some((key) => changed.has(key));
  if (paymentChanged) {
    // Checked as when a PO is made: In Transit verifies the payment from these.
    if (!(Number(after.amountReceivedNow || 0) > 0)) fail('The amount received cannot be emptied here. To take this payment off the PO, cancel it under "Payments on this PO"');
    assertPurchaseComplete(after);
    if (['Online', 'Card (+3%)'].includes(after.mode)) {
      if (!clean(after.utrReference, 120)) fail('Enter the UTR / payment reference of the amount received');
      if (!(after.screenshots || []).length) fail('Attach the payment screenshot');
    }
    if (after.mode === 'Cash' && !clean(after.cashReceiver || after.cashHandedTo, 120)) fail('Enter who received the cash');
  }

  const wantPhase = body.phase === undefined || body.phase === '' ? po.phase : parseInt(body.phase, 10);
  const phaseChanged = wantPhase !== po.phase;
  if (phaseChanged && !STAGES.includes(wantPhase)) fail('Select the phase');
  if (phaseChanged && locks.phase) fail(locks.phase, 409);

  let exception = null;
  if (body.exceptionPayment !== undefined && !locks.exception) {
    const want = body.exceptionPayment === true || body.exceptionPayment === 'true';
    const has = Boolean(po.exceptionPayment?.required);
    const why = longText(body.exceptionPaymentReason);
    if (want !== has) exception = { want, why, change: { field: 'exceptionPayment', label: 'Exception payment', from: has ? 'Yes' : 'No', to: want ? 'Yes - Doctor verification required' : 'No' } };
    else if (want && why !== (po.exceptionPayment.reason || '')) exception = { want, why, change: { field: 'exceptionReason', label: 'Exception reason', from: clean(po.exceptionPayment.reason, 200) || 'none', to: clean(why, 200) || 'none' } };
  }

  changes.push(...valueChange);
  if (phaseChanged) changes.push({ field: 'phase', label: 'Phase', from: `Phase ${po.phase}`, to: `Phase ${wantPhase}` });
  if (exception) changes.push(exception.change);
  changes.push(...ownBoxes, ...paperChanges);
  if (!changes.length) fail('Nothing was changed');

  // 2. Write. The phase first, so everything after it lands on the phase the PO is in now.
  if (phaseChanged) {
    const from = stage;
    stage = stageOf(patient, wantPhase);
    also.push(...fullEdit.movePhase({ po, from, to: stage, otherOldPos: phasePos.filter((o) => String(o._id) !== String(po._id) && o.status !== 'cancelled'), user: req.user, now }));
    if (after.patientAge) setPhaseAge(patient, stage, after.patientAge);
  }
  const follow = [
    ...valueChange, ...ownBoxes,
    ...(changed.has('orderedTreatment') && step.packageName ? [{ field: 'packageName', value: clean(after.orderedTreatment, 200) }] : []),
    ...(changed.has('paymentNotes') && step.notes ? [{ field: 'notes', value: longText(after.paymentNotes) }] : []),
  ];
  also.push(...adminEdit.applyAdminChanges(po, stage, follow));
  if (changed.has('paperImages')) po.paperImages = after.paperImages;

  if (supply) Object.assign(po, { supplyPlan: supply.plan, supplyPart: supply.part });
  if (changed.has('patientAge')) { po.ageBand = ageBandFor(after.patientAge); setPhaseAge(patient, stage, after.patientAge); }
  if (dateChanged) { po.medicineReadyDate = readyBy; if (readyBy) stage.transit.expectedReadyDate = readyBy; }
  const planChanged = Boolean(supply) || changed.has('patientAge') || dateChanged;
  if (planChanged && request && request.status !== 'cancelled') {
    Object.assign(request, {
      ...(dateChanged && readyBy ? { readyByDate: readyBy, readyBySetByName: req.user.name, readyBySetAt: now } : {}),
      ...(changed.has('patientAge') ? { ageBand: po.ageBand } : {}),
      ...(supply ? { supplyPlan: supply.plan, supplyPart: supply.part } : {}),
    });
  }

  const paperTotals = purchase.totals(after, fee);
  if (paymentChanged) {
    const payment = fullEdit.paperPaymentOf(po, stage);
    if (!payment) fail('The payment entered with this PO was not found. Correct it on the payment itself, in Patient Details', 409);
    const was = `Rs ${payment.amount} via ${modeLabelOf(payment)}${chargeText(payment.cardCharge)}`;
    fullEdit.rewritePayment(payment, paymentFromPaper({ ...after, payToBankName: bankAfter, poNo: po.poNumber }, { cardCharge: paperTotals.cardCharge, user: req.user }), req.user, now);
    also.push(`payment entered with the PO: ${was} -> Rs ${payment.amount} via ${modeLabelOf(payment)}${chargeText(payment.cardCharge)} (still waiting for verification)`);
  }
  // Only the boxes that changed are written on the saved paper (with what is worked out from them), so a box nobody
  // touched keeps what was filled on the day. An old PO without a saved paper gets one only when a box was filled now.
  const written = new Set(changed);
  if (changed.has('supplyOrder')) ['supplyMonths', 'supplyDays'].forEach((key) => written.add(key));
  if (changed.has('patientAge')) written.add('ageGroup');
  if (valueChange.length || ['part1Amount', 'part2Amount', 'part3Amount'].some((key) => changed.has(key))) ['part1Due', 'part2Due', 'part3Due'].forEach((key) => written.add(key));
  const patch = { ...Object.fromEntries([...written].map((key) => [key, after[key]])), ...(changed.has('payToBank') ? { payToBankName: bankAfter } : {}) };
  if (po.paperValues || paperChanges.length) {
    po.paperValues = { ...(po.paperValues || {}), ...patch, poNo: po.poNumber, totals: { ...(po.paperValues?.totals || {}), ...paperTotals } };
    po.markModified('paperValues');
  }
  if (stage.poPaper?.values && stage.purchaseOrder === po.poNumber) {
    stage.poPaper = { ...stage.poPaper, values: { ...stage.poPaper.values, ...patch }, totals: { ...(stage.poPaper.totals || {}), ...paperTotals } };
  }
  if (exception) {
    if (!exception.want) po.exceptionPayment.required = false;
    else if (po.exceptionPayment?.required) po.exceptionPayment.reason = exception.why;
    // A Known person (patient tag): the exception comes approved, as on a new PO.
    else po.exceptionPayment = { required: true, reason: exception.why, requestedAt: now, requestedByName: req.user.name, ...(require('../constants/patientTags').paymentWaived(patient) ? { approvedAt: now, approvedByName: 'Known person (patient tag)', approvalNotes: 'Known person: payment waived' } : {}) };
  }

  patient.markModified('stages');
  const kept = adminEdit.editRecord(changes, { byName: req.user.name, byRole: accountRole(req.user), reason, at: now });
  po.adminEdits.push(kept);
  const details = [...adminEdit.changeLines(changes), ...also, `reason: ${reason}`].join(' | ');
  event(po, req.user, 'PO changed by the Admin', details);
  logActivity(patient, req.user, `Purchase order ${po.poNumber} changed by the Admin (Phase ${po.phase})`, details);
  await patient.save();
  await po.save();
  // The post-counselling record this PO was made from says the same again (Post Counseling Done, reception columns).
  await syncEntryFromPo(po, kept, req.app);
  // The Medicine Department's job carries the plan too. Before it is accepted its sheet follows the supply and the
  // age group; after that only the ready date moves.
  if (job && planChanged) {
    if ((job.currentStage || 0) > 0) {
      if (dateChanged && readyBy) {
        job.readyByDate = readyBy;
        job.events.push({ at: now, action: 'Ready date changed by the Admin', details: `${fullEdit.istDay(readyBy)} | reason: ${reason}`, byName: req.user.name, byRole: req.user.role });
        await job.save();
      }
    } else {
      const { applyPlanToJob } = require('./medicineJobController');
      await applyPlanToJob(job, { readyBy: po.medicineReadyDate, plan: po.supplyPlan, part: po.supplyPart, ageBand: po.ageBand }, req.user, details, 'Plan changed by the Admin');
    }
    emitMedicineJobChanged(req.app, job._id);
  }
  await respond(res, po, patient);
};

// @route PATCH /api/purchase-orders/:id/admin-edit   (multipart: paper[])   body: { amount, packageName, notes, reason }
//        or, for the whole PO form: JSON { reason, amount, phase, exceptionPayment, exceptionPaymentReason, purchase }
// The Admin (the Super Admin works as one) changes a PO at any step, also after it was verified and the medicine went
// on. No step is undone; the change is kept on the PO with who, when and why (utils/poAdminEdit.js).
const adminEditPurchaseOrder = asyncHandler(async (req, res) => {
  if (req.user.role !== ROLES.ADMIN) fail('Only the Admin can change a purchase order at any step', 403);
  const po = await loadPo(req.params.id);
  adminEdit.assertEditable(po);
  const body = req.body || {};
  const reason = clean(body.reason, 500);
  if (reason.length < 3) fail('Write why the purchase order is changed');
  // The whole PO form (the card's "Edit"): the paper is sent with it.
  if (body.purchase && typeof body.purchase === 'object') return editWholePurchaseOrder(req, res, po, body, reason);
  const changes = adminEdit.adminChanges(po, body, fileItems(filesOf(req, 'paper')));
  if (!changes.length) fail('Nothing was changed');
  const patient = await loadPatient(po.patient);
  const stage = stageOf(patient, po.phase);
  const also = adminEdit.applyAdminChanges(po, stage, changes);
  patient.markModified('stages');
  const kept = adminEdit.editRecord(changes, { byName: req.user.name, byRole: accountRole(req.user), reason });
  po.adminEdits.push(kept);
  const details = [...adminEdit.changeLines(changes), ...also, `reason: ${reason}`].join(' | ');
  event(po, req.user, 'PO changed by the Admin', details);
  logActivity(patient, req.user, `Purchase order ${po.poNumber} changed by the Admin (Phase ${po.phase})`, details);
  await patient.save();
  await po.save();
  await syncEntryFromPo(po, kept, req.app);
  await respond(res, po, patient);
});

// @route POST /api/purchase-orders/:id/payments   (multipart: screenshot[])
const addPurchaseOrderPayment = asyncHandler(async (req, res) => {
  const po = await loadPo(req.params.id);
  if (['rejected', 'cancelled'].includes(po.status)) fail('Correct the purchase order first');
  const patient = await loadPatient(po.patient);
  const payment = await paymentFromBody(req.body || {}, filesOf(req, 'screenshot'), req.user, po.poNumber);
  if (!payment) fail('Enter the payment amount');
  stageOf(patient, po.phase).payments.push(payment);
  po.paymentIds.push(payment._id);
  event(po, req.user, 'Payment added', `Rs ${payment.amount} via ${payment.paidByCard ? 'card' : payment.paymentMode}${chargeText(payment.cardCharge)} - pending verification`);
  logActivity(patient, req.user, `Payment added for Phase ${po.phase}`, `${payment.amount} via ${modeLabelOf(payment)}${chargeText(payment.cardCharge)} — PO ${po.poNumber}, pending accounts approval`);
  await patient.save();
  await po.save();
  await respond(res, po, patient, 201);
});

// @route POST /api/purchase-orders/:id/verify-details
// Step 1 of In Transit's check: the PO paper and the patient details are correct. A patient still waiting for
// accounts approval is approved with it (same as "Approve patient" on Patient Details).
const verifyDetails = asyncHandler(async (req, res) => {
  const po = await loadPo(req.params.id);
  assertExceptionApproved(po);
  if (po.status !== 'pending') fail(po.status === 'verified' ? 'This purchase order is already verified' : 'Only a purchase order waiting for verification can be verified', 409);
  if (po.detailsVerifiedAt) fail('The PO details are already verified. Verify the payment next', 409);
  const patient = await loadPatient(po.patient);
  const now = new Date();
  if ((patient.approvalStatus || 'approved') === 'pending') {
    Object.assign(patient, { approvalStatus: 'approved', approvedByName: req.user.name, approvedAt: now });
    logActivity(patient, req.user, 'Patient approved', `Cleared with purchase order ${po.poNumber}`);
  }
  Object.assign(po, { detailsVerifiedAt: now, detailsVerifiedByName: req.user.name, detailsChecks: checksOf(req.body) });
  event(po, req.user, 'PO details verify', clean(req.body?.note, 300));
  logActivity(patient, req.user, `Purchase order details verified for Phase ${po.phase}`, po.poNumber);
  await patient.save();
  await po.save();
  await respond(res, po, patient);
});

// @route POST /api/purchase-orders/:id/verify-payment
// Step 2: the payment proof matches. The PO's pending payments are approved; they are already in the PO phase's
// payments (an extra payment in that phase), so the phase balance and the ledgers count them from now on.
const verifyPayment = asyncHandler(async (req, res) => {
  const po = await loadPo(req.params.id);
  assertExceptionApproved(po);
  if (po.status !== 'pending') fail(po.status === 'verified' ? 'This purchase order is already verified' : 'Only a purchase order waiting for verification can be verified', 409);
  if (!po.detailsVerifiedAt) fail('Verify the PO details first');
  const patient = await loadPatient(po.patient);
  const stage = stageOf(patient, po.phase);
  const ids = new Set(po.paymentIds.map(String));
  const now = new Date();
  let approved = 0;
  let amount = 0;
  for (const payment of stage.payments) {
    if (ids.has(String(payment._id)) && payment.approvalStatus === 'pending') {
      Object.assign(payment, { approvalStatus: 'approved', approvedByName: req.user.name, approvedAt: now });
      logActivity(patient, req.user, `Payment approved for Phase ${po.phase}`, `${payment.amount} via ${modeLabelOf(payment)} — PO ${po.poNumber}`);
      approved += 1;
      amount += Number(payment.amount || 0);
    }
  }
  Object.assign(po, { status: 'verified', paymentVerifiedAt: now, paymentVerifiedByName: req.user.name, paymentChecks: checksOf(req.body), verifiedAt: now, verifiedByName: req.user.name, rejectedAt: null, rejectedByName: '', rejectReason: '' });
  event(po, req.user, 'Payment verified', [approved ? `${approved} payment(s), Rs ${amount} added to Phase ${po.phase} payments` : 'No payment on this PO', clean(req.body?.note, 300)].filter(Boolean).join(' | '));
  logActivity(patient, req.user, `Purchase order verified for Phase ${po.phase}`, `${po.poNumber}${approved ? ` | Rs ${amount} verified` : ''}`);
  await patient.save();
  await po.save();
  await respond(res, po, patient);
});

// @route POST /api/purchase-orders/:id/reject   body: { reason }
const rejectPurchaseOrder = asyncHandler(async (req, res) => {
  const po = await loadPo(req.params.id);
  if (po.status !== 'pending') fail('Only a purchase order waiting for verification can be rejected', 409);
  const reason = clean(req.body?.reason, 500);
  if (!reason) fail('Write what has to be corrected');
  Object.assign(po, { status: 'rejected', rejectedAt: new Date(), rejectedByName: req.user.name, rejectReason: reason });
  event(po, req.user, 'PO rejected', reason);
  await po.save();
  const patient = await Patient.findById(po.patient).populate('assignedDoctor', 'name').lean();
  await respond(res, po, patient);
});

// @route PATCH /api/purchase-orders/:id/plan   { medicineReadyDate, supplyKey, ageBand }
// The ready date, supply and age group are decided in post counselling. Only the Post Counselor (or the admin) changes
// them again, and only until the Medicine Department accepts the medicine request. Everything that carries them follows:
// the PO, its PO paper, the phase's expected date, a waiting medicine request and its job.
const updatePlan = asyncHandler(async (req, res) => {
  if (!isAdminLike(req.user) && req.user.role !== ROLES.POST_COUNSELOR) fail('Only the Post Counselor can change the ready date, supply and age group', 403);
  const po = await loadPo(req.params.id);
  if (po.status === 'cancelled') fail('This purchase order is cancelled');
  const patient = await loadPatient(po.patient);
  const stage = stageOf(patient, po.phase);
  const request = po.medicineRequestId ? findRequest(stage, po.medicineRequestId) : null;
  const MedicineJob = require('../models/MedicineJob');
  const job = request ? await MedicineJob.findOne({ patient: patient._id, phase: po.phase, requestId: po.medicineRequestId }) : null;
  const accepted = (request && !['requested', 'cancelled'].includes(request.status)) || (job && (job.currentStage || 0) > 0);
  if (accepted) fail('The Medicine Department has already accepted this request, so the ready date, supply and age group cannot change now', 409);

  const body = req.body || {};
  const readyBy = body.medicineReadyDate !== undefined ? parseDay(body.medicineReadyDate, 'medicine ready date', { required: true }) : po.medicineReadyDate;
  const supply = body.supplyKey ? parseSupply(body) : supplyOption(po.supplyPlan, po.supplyPart);
  const newAge = body.patientAge !== undefined ? clean(body.patientAge, 30) : '';
  if (body.patientAge !== undefined && !ageBandFor(newAge)) fail('Enter the patient age (from 3 years)');
  const ageBand = body.patientAge !== undefined ? ageBandFor(newAge) : po.ageBand;
  const dayOf = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
  const changes = [];
  if (dayOf(readyBy) !== dayOf(po.medicineReadyDate)) changes.push(`ready date ${dayOf(po.medicineReadyDate) || '-'} -> ${dayOf(readyBy)}`);
  if (supply && (supply.plan !== po.supplyPlan || supply.part !== po.supplyPart)) changes.push(`supply -> ${supply.label}`);
  if ((ageBand || '') !== (po.ageBand || '')) changes.push(`age group -> ${AGE_BANDS[ageBand] || '-'}`);
  if (!changes.length) return respond(res, po, patient);

  Object.assign(po, { medicineReadyDate: readyBy, ageBand: ageBand || '', ...(supply ? { supplyPlan: supply.plan, supplyPart: supply.part } : {}) });
  // The paper keeps the date as yyyy-mm-dd (India day) and the supply / age group by their labels.
  const paperDay = readyBy ? new Date(new Date(readyBy).getTime() + 330 * 60000).toISOString().slice(0, 10) : '';
  const paperPatch = { medicineReadyDate: paperDay, ...(supply ? { supplyOrder: supply.label } : {}), ageGroup: AGE_BANDS[ageBand] || '', ...(newAge ? { patientAge: newAge } : {}) };
  if (newAge && setPhaseAge(patient, stage, newAge)) changes.push(`age -> ${newAge}`);
  po.paperValues = { ...(po.paperValues || {}), ...paperPatch };
  po.markModified('paperValues');
  if (stage.poPaper?.values && stage.purchaseOrder === po.poNumber) {
    stage.poPaper = { ...stage.poPaper, values: { ...stage.poPaper.values, ...paperPatch } };
    patient.markModified('stages');
  }
  if (readyBy) stage.transit.expectedReadyDate = readyBy;
  if (request && request.status === 'requested') {
    Object.assign(request, { readyByDate: readyBy, readyBySetByName: req.user.name, readyBySetAt: new Date(), ageBand: ageBand || request.ageBand, ...(supply ? { supplyPlan: supply.plan, supplyPart: supply.part } : {}) });
  }
  const details = changes.join(' | ');
  event(po, req.user, 'Plan changed by post counselling', details);
  logActivity(patient, req.user, `Phase ${po.phase} plan changed (PO ${po.poNumber})`, details);
  await patient.save();
  await po.save();
  if (job && supply) {
    const { applyPlanToJob } = require('./medicineJobController');
    await applyPlanToJob(job, { readyBy, plan: supply.plan, part: supply.part, ageBand }, req.user, details);
    emitMedicineJobChanged(req.app, job._id);
  }
  await respond(res, po, patient);
});

// @route POST /api/purchase-orders/:id/medicine-request   (multipart: prescription[])
// One medicine request per purchase order, sent to Medicine Department with the supply category and age band.
const requestMedicine = asyncHandler(async (req, res) => {
  const po = await loadPo(req.params.id);
  assertExceptionApproved(po);
  if (po.status !== 'verified') fail(po.detailsVerifiedAt ? 'Verify the payment of this PO first' : 'Verify the PO details and the payment first');
  const patient = await loadPatient(po.patient);
  if (patient.isActive === false) fail('This patient is closed');
  if ((patient.approvalStatus || 'approved') !== 'approved') fail('Approve the patient first');
  const stage = stageOf(patient, po.phase);
  if (stage.transit.holdActive || stage.transit.removedAt) fail('This phase is on hold or removed in In Transit', 409);
  const existing = findRequest(stage, po.medicineRequestId);
  if (existing && existing.status !== 'cancelled') fail('Medicine is already requested for this purchase order', 409);
  const ids = new Set(po.paymentIds.map(String));
  if (stage.payments.some((p) => ids.has(String(p._id)) && p.approvalStatus === 'pending')) fail('Verify the pending payment of this PO first');

  const body = req.body || {};
  // The supply and the ready date were fixed in post counselling (PO paper); In Transit only passes them on.
  const fixedSupply = po.supplyPlan && po.supplyPart ? supplyOption(po.supplyPlan, po.supplyPart) : null;
  const supply = fixedSupply && !canOverrideFixed(req.user) ? fixedSupply : parseSupply(body, { required: !fixedSupply }) || fixedSupply;
  const ageBand = po.ageBand && AGE_BANDS[po.ageBand] && !canOverrideFixed(req.user) ? po.ageBand : clean(body.ageBand, 10);
  if (!AGE_BANDS[ageBand]) fail('Select the age group');
  // No medicine list typed here any more: the Medicine Department works from the master sheet and the patient file.
  const medicines = longText(body.medicines);
  // The case category, picked on the form (it comes pre-selected from the patient's Sales case category).
  if (body.caseCategory && !cleanCaseCategory(body.caseCategory)) fail('Select Autism, ADHD, Autism + ADHD, Mental Health or Other');
  const caseCategory = cleanCaseCategory(body.caseCategory) || await patientCaseCategory(patient);
  const fixedDate = fixedReadyDate({ po });
  const readyBy = fixedDate && !canOverrideFixed(req.user) ? new Date(fixedDate) : (parseDay(body.readyByDate, 'medicine ready-by date', { required: !fixedDate }) || new Date(fixedDate));
  // No prescription upload any more: the Medicine Department reads the patient's Records Room PDF.
  const files = fileItems(filesOf(req, 'prescription'), 'prescriptions');
  const now = new Date();
  const requestId = crypto.randomUUID();
  stage.medicineRequests.push({
    requestId, status: 'requested', medicines, notes: longText(body.notes),
    purchaseOrderId: po._id, poNumber: po.poNumber, supplyPlan: supply.plan, supplyPart: supply.part, ageBand, caseCategory,
    prescriptionUrl: files[0]?.url || null, prescriptionFileName: files[0]?.fileName || '', prescriptionFiles: files,
    requestedAt: now, requestedByName: req.user.name, readyByDate: readyBy, readyBySetAt: now, readyBySetByName: req.user.name,
  });
  // The next supply of a phase (the "5" of 1 + 5): In Transit works it as a new round; the first one is kept.
  const nextSupply = beginSupplyRound(stage, stage.medicineRequests[stage.medicineRequests.length - 1], req.user, now);
  stage.transit.expectedReadyDate = readyBy;
  if (!stage.transit.enteredAt) stage.transit.enteredAt = now;
  if (!String(stage.purchaseOrder || '').trim()) stage.purchaseOrder = po.poNumber;
  const detail = [`PO ${po.poNumber}`, caseCategory, supply.label, AGE_BANDS[ageBand], medicines].filter(Boolean).join(' | ');
  logActivity(patient, req.user, `Medicine requested for Phase ${po.phase}`, `${detail} | Request: ${requestId}${nextSupply ? ` | next supply of the phase (round ${stage.transit.supplyRound})` : ''}`);
  Object.assign(po, { supplyPlan: supply.plan, supplyPart: supply.part, ageBand, medicineRequestId: requestId, medicineRequestedAt: now, medicineRequestedByName: req.user.name });
  if (!po.medicineReadyDate || !readyDateFromPostCounselling(po)) po.medicineReadyDate = readyBy;
  event(po, req.user, existing ? 'Medicine requested again' : 'Medicine requested', [caseCategory, supply.label, AGE_BANDS[ageBand], `ready by ${readyBy.toISOString().slice(0, 10)}`].filter(Boolean).join(' | '));
  await patient.save();
  await po.save();
  // The Medicine Department job (12 fulfilment stages) opens with the request; never let it block the request itself.
  try {
    const { findOrCreateJob } = require('./medicineJobController');
    const job = await findOrCreateJob({ patient, stage, request: stage.medicineRequests[stage.medicineRequests.length - 1], po, user: req.user });
    emitMedicineJobChanged(req.app, job._id);
  } catch (error) { console.error(`Medicine job could not be opened for ${po.poNumber}: ${error.message}`); }
  await respond(res, po, patient);
});

// @route PATCH /api/purchase-orders/:id/medicine-request   body: same fields as the request
// In Transit corrects its medicine request until Medicine Department accepts it (the job is still at "Order accepted").
// What post counselling fixed (supply, age group, ready date) stays as it is, as when the request was sent.
const updateMedicineRequest = asyncHandler(async (req, res) => {
  const po = await loadPo(req.params.id);
  assertExceptionApproved(po);
  const patient = await loadPatient(po.patient);
  const stage = stageOf(patient, po.phase);
  const request = findRequest(stage, po.medicineRequestId);
  if (!request || request.status === 'cancelled') fail('There is no medicine request on this PO to edit', 404);
  if (request.status !== 'requested') fail('Medicine Department has already accepted this request; it cannot be edited now', 409);
  const MedicineJob = require('../models/MedicineJob');
  const job = await MedicineJob.findOne({ patient: po.patient, phase: po.phase, requestId: request.requestId || 'legacy' });
  if (job && (job.currentStage || 0) > 0) fail('Medicine Department has already accepted this request; it cannot be edited now', 409);
  const body = req.body || {};
  // Fixed by post counselling = written on the PO paper (the PO itself also gets the supply In Transit picked).
  const fixedSupply = readyDateFromPostCounselling(po) ? supplyOptionByLabel(po.paperValues?.supplyOrder) : null;
  const supply = fixedSupply && !canOverrideFixed(req.user) ? fixedSupply : parseSupply(body, { required: false }) || supplyOption(request.supplyPlan, request.supplyPart);
  if (!supply) fail('Select the medicine supply');
  const paperAge = readyDateFromPostCounselling(po) ? ageBandByLabel(po.paperValues?.ageGroup) : '';
  const ageBand = paperAge && !canOverrideFixed(req.user) ? paperAge : clean(body.ageBand, 10) || request.ageBand;
  if (!AGE_BANDS[ageBand]) fail('Select the age group');
  if (body.caseCategory && !cleanCaseCategory(body.caseCategory)) fail('Select Autism, ADHD, Autism + ADHD, Mental Health or Other');
  const caseCategory = cleanCaseCategory(body.caseCategory) || request.caseCategory;
  const fixedDate = fixedReadyDate({ po });
  const readyBy = fixedDate && !canOverrideFixed(req.user) ? new Date(fixedDate) : (parseDay(body.readyByDate, 'medicine ready-by date', { required: false }) || request.readyByDate);
  const notes = body.notes !== undefined ? longText(body.notes) : request.notes;
  const medicines = body.medicines !== undefined ? longText(body.medicines) : request.medicines;
  // What changed, for the PO activity and the job.
  const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '-');
  const short = (t) => { const v = String(t || '').trim(); return v ? (v.length > 80 ? `${v.slice(0, 80)}...` : v) : '-'; };
  const changes = [
    supply.plan !== request.supplyPlan || supply.part !== request.supplyPart ? `supply ${supplyLabel(request.supplyPlan, request.supplyPart) || '-'} -> ${supply.label}` : '',
    ageBand !== request.ageBand ? `age group ${AGE_BANDS[request.ageBand] || '-'} -> ${AGE_BANDS[ageBand]}` : '',
    caseCategory !== request.caseCategory ? `category ${request.caseCategory || '-'} -> ${caseCategory}` : '',
    day(readyBy) !== day(request.readyByDate) ? `ready by ${day(request.readyByDate)} -> ${day(readyBy)}` : '',
    (notes || '') !== (request.notes || '') ? `notes "${short(request.notes)}" -> "${short(notes)}"` : '',
    (medicines || '') !== (request.medicines || '') ? `medicines "${short(request.medicines)}" -> "${short(medicines)}"` : '',
  ].filter(Boolean);
  // A request sent back by the Medicine Department may be sent again with only a reply in the notes.
  const answering = Boolean(job?.returned?.at);
  if (!changes.length && !answering) fail('Nothing was changed');
  if (answering) changes.push(`answering: ${job.returned.reason}`);
  const now = new Date();
  const dateChanged = day(readyBy) !== day(request.readyByDate);
  Object.assign(request, { supplyPlan: supply.plan, supplyPart: supply.part, ageBand, caseCategory, notes, medicines, readyByDate: readyBy, ...(dateChanged ? { readyBySetAt: now, readyBySetByName: req.user.name } : {}), editedAt: now, editedByName: req.user.name });
  if (dateChanged) stage.transit.expectedReadyDate = readyBy;
  Object.assign(po, { supplyPlan: supply.plan, supplyPart: supply.part, ageBand });
  if (dateChanged && (!po.medicineReadyDate || !readyDateFromPostCounselling(po))) po.medicineReadyDate = readyBy;
  logActivity(patient, req.user, `Medicine request edited for Phase ${po.phase}`, `PO ${po.poNumber} | ${changes.join(' | ')}`);
  event(po, req.user, 'Medicine request edited', changes.join(' | '));
  await patient.save();
  await po.save();
  if (job && answering) {
    job.returns = (job.returns || []).map((r) => (r.resentAt ? r : { ...(r.toObject ? r.toObject() : r), resentAt: now, resentByName: req.user.name }));
    job.returned = { reason: '', at: null, byName: '' };
    job.events.push({ at: now, action: 'Corrected by In Transit', details: changes.join(' | '), byName: req.user.name, byRole: req.user.role });
    if ((job.currentStage || 0) > 0) await job.save();
  }
  if (job) {
    const { applyPlanToJob } = require('./medicineJobController');
    await applyPlanToJob(job, { readyBy, plan: supply.plan, part: supply.part, ageBand, extra: { caseCategory, requestNotes: notes || '', medicines: medicines || '' } }, req.user, changes.join(' | '), answering ? 'Request corrected by In Transit' : 'Request edited by In Transit');
    emitMedicineJobChanged(req.app, job._id);
  }
  await respond(res, po, patient);
});

// @route POST /api/purchase-orders/:id/activate-phase
// Makes this PO's phase the patient's current phase (e.g. Phase 2 bought after Phase 1).
// Returns stock drawn by a job's preparation when that stage is reverted (ledger "return" rows, never a silent edit).
const stockReturner = (job, user) => async (line) => {
  const StockItem = require('../models/StockItem');
  const { moveStock } = require('./stockController');
  // Back to the item in use for that code, in any spelling (not to a deleted one of the same code).
  const item = await require('../utils/stockCodes').findStockItem(StockItem, line.code);
  if (!item) return;
  await moveStock(item, { type: 'return', quantity: line.actual, delta: Number(line.actual), user, refType: 'job', job: job._id, ref: `${job.poNumber || job.requestId} ${job.patientName}`, note: `Preparation reverted by admin for ${job.patientName} Phase ${job.phase}`, via: line.formulaOf ? `${line.for} (formula of ${line.formulaOf})` : '' });
};

// Payments attached to the phase's other purchase orders: a revert on this PO never touches them.
const foreignPaymentIds = async (po) => (mongoose.connection.readyState === 1
  ? (await PurchaseOrder.find({ patient: po.patient, phase: po.phase, _id: { $ne: po._id } }).select('paymentIds').lean()).flatMap((other) => (other.paymentIds || []).map(String))
  : []);

// @route POST /api/purchase-orders/:id/revert   body: { step, reason }   (admin)
// Undoes a timeline step - and every later step - when it was done by mistake. The cleared records are kept on the
// PO (`reverts`), drawn stock is returned through the ledger, and the activity shows who reverted what and why.
const revertStep = asyncHandler(async (req, res) => {
  const po = await loadPo(req.params.id);
  const step = clean(req.body?.step, 40);
  const reason = clean(req.body?.reason, 500);
  if (!reason) fail('Write why this step is reverted');
  if (['rejected', 'cancelled'].includes(po.status)) fail('A rejected / cancelled PO has nothing to revert');
  const patient = await loadPatient(po.patient);
  const stage = stageOf(patient, po.phase);
  const request = findRequest(stage, po.medicineRequestId);
  const MedicineJob = require('../models/MedicineJob');
  const job = request ? await MedicineJob.findOne({ patient: po.patient, phase: po.phase, requestId: request.requestId || 'legacy' }) : null;
  const before = buildPoView(po, patient.toObject(), { job: job ? job.toObject() : null });
  const now = new Date();
  const { revertPoFrom } = require('../utils/revertFlow');
  const { reverted, snapshot } = await revertPoFrom(step, { po, patient, stage, request, job, steps: before.steps, foreignPaymentIds: await foreignPaymentIds(po), returnStock: job ? stockReturner(job, req.user) : async () => {}, reason, user: req.user, now });
  const labels = reverted.map((k) => before.steps.find((s) => s.key === k)?.label || k);
  po.reverts.push({ at: now, byName: req.user.name, byRole: req.user.role, step, reason, reverted, snapshot });
  event(po, req.user, 'Reverted by admin', `${labels.join(', ')} - ${reason}`);
  logActivity(patient, req.user, `Phase ${po.phase} steps reverted (PO ${po.poNumber})`, `${labels.join(', ')} - ${reason}`);
  if (job) {
    job.events.push({ at: now, action: 'Reverted by admin', details: `${labels.join(', ')} - ${reason}`, byName: req.user.name, byRole: req.user.role });
    await job.save();
  }
  await patient.save();
  await po.save();
  await respond(res, po, patient);
});

// @route DELETE /api/purchase-orders/:id   body: { reason }   (admin)
// Deletes a purchase order with everything on it: its medicine request, its medicine job (drawn stock goes back to
// Stocks), the In Transit handover of that request, and the payments attached to it. A full copy is kept as a
// DeletedRecord first, so it can be looked up or put back; uploaded files stay on disk.
const deletePurchaseOrder = asyncHandler(async (req, res) => {
  const po = await loadPo(req.params.id);
  const reason = clean(req.body?.reason, 500);
  if (!reason) fail('Write why this purchase order is deleted');
  const patient = await loadPatient(po.patient);
  const stage = stageOf(patient, po.phase);
  const request = findRequest(stage, po.medicineRequestId);
  const MedicineJob = require('../models/MedicineJob');
  const { linkedJobFilter, removeJob } = require('../utils/deletedPoJobs');
  const jobs = await MedicineJob.find(linkedJobFilter(po));
  const job = jobs.find((j) => j.requestId === po.medicineRequestId) || jobs[0] || null;
  const linked = new Set((po.paymentIds || []).map(String));
  const payments = (stage.payments || []).filter((p) => linked.has(String(p._id)));
  if (payments.some((p) => (p.refunds || []).length)) fail('A payment on this PO has refund history; it cannot be deleted. Settle it in Patient Details first.', 409);
  const copy = (value) => JSON.parse(JSON.stringify(value?.toObject ? value.toObject() : value ?? null));
  const now = new Date();
  // Everything as it was, before any change.
  const data = { purchaseOrder: copy(po), medicineRequest: copy(request), medicineJob: copy(job), medicineJobs: jobs.map(copy), payments: payments.map(copy), phaseTransit: copy(stage.transit), medicineExplainDate: stage.medicineExplainDate || null, phasePurchaseOrder: stage.purchaseOrder || '' };
  // Undo the done steps first (stock returned, handover cleared, request and job cancelled), the same way an admin revert does.
  // A PO In Transit has not checked yet ("Verify PO details" not done) has nothing to undo: it is just removed.
  const before = po.status !== 'rejected' && po.status !== 'cancelled' ? buildPoView(po, patient.toObject(), { job: job ? job.toObject() : null }) : null;
  if (before && request && before.steps.find((s) => s.key === 'details')?.state === 'done') {
    const { revertPoFrom } = require('../utils/revertFlow');
    try {
      await revertPoFrom('details', { po, patient, stage, request, job, steps: before.steps, foreignPaymentIds: await foreignPaymentIds(po), returnStock: job ? stockReturner(job, req.user) : async () => {}, reason: `PO deleted: ${reason}`, user: req.user, now });
    } catch (error) { if (!/Nothing to revert/.test(error.message)) throw error; }
  }
  // Then remove the records themselves.
  const removedRequestIds = new Set(jobs.map((j) => j.requestId));
  stage.medicineRequests = (stage.medicineRequests || []).filter((r) => !removedRequestIds.has(r.requestId || 'legacy'));
  if (stage.medicineRequest && removedRequestIds.has(stage.medicineRequest.requestId || 'legacy')) stage.medicineRequest = { status: 'not_requested' };
  if (request) {
    if (stage.medicineRequest && (stage.medicineRequest.requestId || 'legacy') === (request.requestId || 'legacy') && !(stage.medicineRequests || []).includes(request)) stage.medicineRequest = { status: 'not_requested' };
    else stage.medicineRequests = (stage.medicineRequests || []).filter((r) => (r.requestId || 'legacy') !== (request.requestId || 'legacy'));
  }
  stage.payments = (stage.payments || []).filter((p) => !linked.has(String(p._id)));
  // The phase keeps the number of another PO it still has, if any.
  const others = await PurchaseOrder.find({ patient: po.patient, phase: po.phase, _id: { $ne: po._id } }).sort({ createdAt: -1 }).select('poNumber').lean();
  if (stage.purchaseOrder === po.poNumber) stage.purchaseOrder = others[0]?.poNumber || '';
  const total = payments.reduce((sum, p) => sum + Number(p.amount || 0), 0);
  logActivity(patient, req.user, `Purchase order ${po.poNumber} deleted (Phase ${po.phase})`, `${reason}${request ? ' | medicine request removed' : ''}${job ? ' | medicine job removed' : ''}${payments.length ? ` | ${payments.length} payment(s) removed (Rs ${total})` : ''}`);
  const DeletedRecord = require('../models/DeletedRecord');
  await DeletedRecord.create({ kind: 'purchase_order', refId: String(po._id), label: po.poNumber, patient: patient._id, patientName: patient.patientName || '', phase: po.phase, reason, deletedByName: req.user.name, deletedByRole: req.user.role, deletedAt: now, data });
  await patient.save();
  for (const linkedJob of jobs) { await removeJob(linkedJob, req.user); emitMedicineJobChanged(req.app, linkedJob._id); }
  await PurchaseOrder.deleteOne({ _id: po._id });
  deletedPoIds.add(String(po._id));
  res.json({ success: true, deleted: { poNumber: po.poNumber, medicineRequest: Boolean(request), medicineJob: Boolean(job), payments: payments.length, paymentAmount: total } });
});

const activatePhase = asyncHandler(async (req, res) => {
  const po = await loadPo(req.params.id);
  assertExceptionApproved(po);
  if (po.status !== 'verified') fail('Verify the purchase order first');
  const patient = await loadPatient(po.patient);
  if ((patient.currentStage || 1) === po.phase) fail(`Phase ${po.phase} is already the current phase`, 409);
  const from = patient.currentStage || 1;
  patient.currentStage = po.phase;
  logActivity(patient, req.user, `Phase ${po.phase} activated`, `Current phase changed from Phase ${from} to Phase ${po.phase} (PO ${po.poNumber})`);
  event(po, req.user, 'Phase activated', `Phase ${from} -> Phase ${po.phase}`);
  await patient.save();
  await po.save();
  await respond(res, po, patient);
});

const listPaymentExceptions = asyncHandler(async (req, res) => {
  const filter = { 'exceptionPayment.required': true, status: { $nin: ['cancelled', 'rejected'] } };
  if (req.query.view !== 'all') filter['exceptionPayment.approvedAt'] = req.query.view === 'approved' ? { $ne: null } : null;
  res.json({ success: true, items: await loadPoViews(filter) });
});

const approvePaymentException = asyncHandler(async (req, res) => {
  if (![ROLES.DOCTOR, ROLES.ADMIN].includes(req.user.role)) fail('Only the Doctor or the Admin can verify an exception payment', 403);
  const po = await loadPo(req.params.id);
  if (!po.exceptionPayment?.required) fail('This PO does not require exception payment verification');
  const patient = await loadPatient(po.patient);
  if (po.exceptionPayment.approvedAt) return respond(res, po, patient);
  if (po.status !== 'pending') fail('Only a pending PO can receive exception payment approval', 409);
  if (req.body?.confirmed !== true) fail('Confirm that you reviewed this payment exception');
  const now = new Date();
  Object.assign(po.exceptionPayment, { approvedAt: now, approvedBy: req.user._id, approvedByName: req.user.name, approvalNotes: longText(req.body?.notes) });
  if ((patient.approvalStatus || 'approved') === 'pending') {
    Object.assign(patient, { approvalStatus: 'approved', approvedAt: now, approvedByName: req.user.name });
    logActivity(patient, req.user, 'Patient approved', `Doctor verified exception payment for ${po.poNumber}`);
  }
  event(po, req.user, `Exception payment approved by ${req.user.role === ROLES.ADMIN ? 'Admin' : 'Doctor'}`, po.exceptionPayment.approvalNotes);
  logActivity(patient, req.user, 'Exception payment approved', po.poNumber);
  await patient.save(); await po.save();
  await respond(res, po, patient);
});

module.exports = { listPaymentExceptions, approvePaymentException, readyNotDeliveredFrom, readyNotDelivered, listReadyNotDelivered,
  courierHandovers, listCourierHandovers,
  PO_VIEW_ROLES, PO_CREATE_ROLES, PO_VERIFY_ROLES,
  loadPoViews, revertStep, deletePurchaseOrder, listPurchaseOrders, getPurchaseOrder, getPurchaseOrderForm, uploadPaperFiles, createPurchaseOrder, updatePurchaseOrder, adminEditPurchaseOrder, getAdminEditForm, addPurchaseOrderPayment,
  verifyDetails, verifyPayment, rejectPurchaseOrder, requestMedicine, updateMedicineRequest, activatePhase, updatePlan,
};
