const { test, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const Patient = require('../models/Patient');
const PurchaseOrder = require('../models/PurchaseOrder');
const controller = require('./purchaseOrderController');
const { nextPoNumber, createWithPoNumber } = require('../utils/poNumber');
const { buildPoView } = require('../utils/purchaseOrderFlow');
const { migrateLegacyPurchaseOrders } = require('../utils/purchaseOrderMigration');
const { ageBandFor, supplyOption, SUPPLY_OPTIONS } = require('../constants/supplyPlans');
const { STAGE_INDEX: MEDICINE_STAGE_INDEX } = require('../utils/medicineJobFlow');

afterEach(() => mock.restoreAll());
const transit = { _id: new mongoose.Types.ObjectId(), name: 'Transit', role: 'in_transit' };
const counselor = { _id: new mongoose.Types.ObjectId(), name: 'Counselor', role: 'post_counselor' };
const file = { filename: 'proof.png', originalname: 'proof.png' };

const makePatient = (extra = {}) => {
  const patient = new Patient({ patientName: 'Aarav', patientCode: 'A-221026-11', guardianName: 'Parent', category: 'autism_adhd', number: '9999999999', age: '7', approvalStatus: 'pending', ...extra });
  patient.save = async () => { await patient.validate(); return patient; };
  mock.method(Patient, 'findById', (id) => {
    const result = Promise.resolve(String(id) === String(patient._id) ? patient : null);
    result.lean = async () => (String(id) === String(patient._id) ? patient.toObject() : null);
    result.populate = () => result;
    return result;
  });
  return patient;
};
// An in-memory PurchaseOrder collection: create/findById/exists/deleteOne work on real documents.
const memoryPos = () => {
  const docs = [];
  mock.method(PurchaseOrder, 'exists', async (filter) => docs.find((d) => Object.entries(filter).every(([k, v]) => String(d[k]) === String(v))) || null);
  mock.method(PurchaseOrder, 'create', async (data) => {
    if (data.generated && docs.some((d) => d.generated && d.poNumber === data.poNumber)) throw Object.assign(new Error('dup'), { code: 11000, keyPattern: { poNumber: 1 } });
    const doc = new PurchaseOrder(data);
    doc.save = async () => { await doc.validate(); return doc; };
    docs.push(doc);
    return doc;
  });
  mock.method(PurchaseOrder, 'findById', async (id) => docs.find((d) => String(d._id) === String(id)) || null);
  mock.method(PurchaseOrder, 'deleteOne', async ({ _id }) => { const i = docs.findIndex((d) => String(d._id) === String(_id)); if (i >= 0) docs.splice(i, 1); });
  return docs;
};
const call = async (handler, { params = {}, body = {}, files, user = transit } = {}) => {
  let payload; let status = 200; let failure;
  await handler({ params, body, files, user, query: {} }, { status(c) { status = c; return this; }, json(v) { payload = v; } }, (e) => { failure = e; });
  if (failure) throw failure;
  return { status, ...payload };
};

test('PO numbers are PO- plus 4 digits, never repeat, and move to 5 digits only when 4 digits are used up', async () => {
  const taken = new Set();
  const Model = { exists: async ({ poNumber }) => taken.has(poNumber) };
  for (let i = 0; i < 200; i += 1) {
    const n = await nextPoNumber(Model);
    assert.match(n, /^PO-[1-9]\d{3}$/);
    assert.ok(!taken.has(n), 'a used number is never handed out again');
    taken.add(n);
  }
  const full = { exists: async ({ poNumber }) => /^PO-\d{4}$/.test(poNumber) };
  assert.match(await nextPoNumber(full), /^PO-\d{5}$/);
  // Two people racing for the same number: the unique index refuses one and it simply takes another number.
  let attempts = 0;
  const racing = { exists: async () => false, create: async (d) => { attempts += 1; if (attempts === 1) throw Object.assign(new Error('dup'), { code: 11000, keyPattern: { poNumber: 1 } }); return d; } };
  const created = await createWithPoNumber(racing, { phase: 1 });
  assert.equal(attempts, 2);
  assert.equal(created.generated, true);
});

test('supply categories and age bands follow the Formulation Master', () => {
  assert.deepEqual(SUPPLY_OPTIONS.map((o) => `${o.key}=${o.months}`), ['6M:full=6', '1+5:first=1', '1+5:rest=5', '2+4:first=2', '2+4:rest=4']);
  assert.equal(supplyOption('1+5', 'full'), null, 'a part must belong to its plan');
  assert.deepEqual(['3', '4', '4.5', '12', '13 years', '70', '71', '2', '8 months', '2 y 4 m', ''].map(ageBandFor), ['3-4', '3-4', '4-12', '4-12', '12-70', '12-70', '70+', '0-3', '0-3', '0-3', '']);
});

const shot = { url: '/uploads/payments/1-2.png', fileName: 'proof.png' };
// A new PO is filled on the same PO paper as at conversion.
const paperBody = (patient, { phase = '1', fee = '42000', supplyKey = '6M:full', ...values } = {}) => ({
  patientId: String(patient._id), phase, fee,
  purchase: { mode: 'Cash', supplyOrder: SUPPLY_OPTIONS.find((o) => o.key === supplyKey)?.label || '', patientAge: '7', poDate: '2026-10-22', orderedTreatment: `Autism / Phase ${phase}`, ...values },
});

test('exception payment waits for Doctor approval before normal PO verification, without approving payments', async () => {
  const patient = makePatient();
  const docs = memoryPos();
  const doctor = { _id: new mongoose.Types.ObjectId(), name: 'Dr Garg', role: 'doctor' };
  const created = await call(controller.createPurchaseOrder, { user: counselor, body: { ...paperBody(patient, { amountReceivedNow: '5000', cashReceiver: 'Prachi' }), exceptionPayment: true, exceptionPaymentReason: 'Doctor approval for payment exception' } });
  const po = created.purchaseOrder;
  assert.equal(po.exceptionPayment.pending, true);
  assert.equal(po.exceptionPayment.requestedByName, counselor.name);
  assert.equal(po.steps.find((s) => s.key === 'exception').state, 'current');
  assert.equal(po.steps.find((s) => s.key === 'details').state, 'todo');
  assert.deepEqual(po.actionBy, ['doctor']);
  assert.equal(patient.approvalStatus, 'pending');
  for (const handler of [controller.verifyDetails, controller.verifyPayment, controller.requestMedicine, controller.activatePhase]) {
    await assert.rejects(call(handler, { params: { id: po.id } }), /Doctor must verify the exception payment/);
  }
  // The Doctor or the Admin (Super Admin) approves; nobody else.
  for (const user of [transit, counselor]) {
    await assert.rejects(call(controller.approvePaymentException, { params: { id: po.id }, body: { confirmed: true }, user }), /Only the Doctor or the Admin/);
  }
  await assert.rejects(call(controller.approvePaymentException, { params: { id: po.id }, body: { confirmed: false }, user: doctor }), /Confirm that you reviewed/);
  const approved = (await call(controller.approvePaymentException, { params: { id: po.id }, body: { confirmed: true, notes: 'Exception reviewed and approved' }, user: doctor })).purchaseOrder;
  assert.equal(approved.exceptionPayment.pending, false);
  assert.equal(approved.exceptionPayment.approvedByName, doctor.name);
  assert.ok(approved.exceptionPayment.approvedAt);
  assert.equal(patient.approvalStatus, 'approved');
  assert.equal(patient.approvedByName, doctor.name);
  assert.equal(docs[0].status, 'pending', 'Doctor exception approval does not skip the existing PO verification');
  assert.equal(docs[0].detailsVerifiedAt, null);
  assert.equal(patient.stages[0].payments[0].approvalStatus, 'pending', 'existing payment verification is still required');
  assert.equal(approved.steps.find((s) => s.key === 'details').state, 'current');
  const repeated = (await call(controller.approvePaymentException, { params: { id: po.id }, body: { confirmed: true }, user: doctor })).purchaseOrder;
  assert.equal(repeated.exceptionPayment.approvedAt, approved.exceptionPayment.approvedAt);
  await call(controller.verifyDetails, { params: { id: po.id } });
  const verified = (await call(controller.verifyPayment, { params: { id: po.id } })).purchaseOrder;
  assert.equal(verified.status, 'verified');
  assert.equal(verified.canRequestMedicine, true);
});

test('an unticked exception checkbox keeps the normal PO verification flow unchanged', async () => {
  const patient = makePatient();
  memoryPos();
  const po = (await call(controller.createPurchaseOrder, { user: counselor, body: { ...paperBody(patient), exceptionPayment: false } })).purchaseOrder;
  assert.equal(po.exceptionPayment, null);
  assert.ok(!po.steps.some((s) => s.key === 'exception'));
  assert.equal(po.steps.find((s) => s.key === 'details').state, 'current');
  await call(controller.verifyDetails, { params: { id: po.id } });
  const verified = (await call(controller.verifyPayment, { params: { id: po.id } })).purchaseOrder;
  assert.equal(verified.status, 'verified');
});

test('creating a PO from the PO paper generates the number, saves the payment as pending and links it', async () => {
  const patient = makePatient();
  const docs = memoryPos();
  const res = await call(controller.createPurchaseOrder, {
    user: counselor,
    body: paperBody(patient, { phase: '2', fee: '12000', supplyKey: '1+5:first', mode: 'Online', amountReceivedNow: '5000', utrReference: 'UTR-77', transactionId: 'T-1', screenshots: [shot], paperImages: [shot], medicineReadyDate: '2026-11-02', poNo: 'PO-typed' }),
  });
  assert.equal(res.status, 201);
  const po = res.purchaseOrder;
  assert.match(po.poNumber, /^PO-\d{4}$/, 'a typed PO number is ignored: it is generated');
  assert.equal(po.status, 'pending');
  assert.equal(po.supplyLabel, '1+5: First 1 month');
  assert.equal(po.paperImages.length, 1);
  assert.equal(po.amount, 12000);
  const stage = patient.stages.find((s) => s.number === 2);
  assert.equal(stage.payments.length, 1);
  assert.equal(stage.payments[0].approvalStatus, 'pending');
  assert.equal(stage.payments[0].utr, 'UTR-77');
  assert.deepEqual(stage.payments[0].screenshotFiles.map((f) => f.url), [shot.url]);
  assert.match(stage.payments[0].notes, new RegExp(po.poNumber));
  assert.equal(String(docs[0].paymentIds[0]), String(stage.payments[0]._id));
  assert.equal(docs[0].paperValues.poNo, po.poNumber, 'the whole PO paper is kept with the PO');
  assert.equal(stage.purchaseOrder, po.poNumber, 'the phase points at its first PO so the older screens keep working');
  assert.equal(stage.poPaper.values.poNo, po.poNumber, 'Patient Details shows the PO paper of the phase');
  assert.equal(stage.totalAmount, 12000);
  assert.equal(po.steps.find((s) => s.key === 'details').state, 'current', 'In Transit checks the PO details first');
});

test('a cash payment needs who received it; online needs UTR and screenshot; nothing is created otherwise', async () => {
  const patient = makePatient();
  const docs = memoryPos();
  await assert.rejects(call(controller.createPurchaseOrder, { body: paperBody(patient, { mode: 'Online', amountReceivedNow: '5000' }) }), /UTR/);
  await assert.rejects(call(controller.createPurchaseOrder, { body: paperBody(patient, { mode: 'Online', amountReceivedNow: '5000', utrReference: 'U-1' }) }), /screenshot/);
  await assert.rejects(call(controller.createPurchaseOrder, { body: paperBody(patient, { mode: 'Cash', amountReceivedNow: '5000' }) }), /cash/);
  await assert.rejects(call(controller.createPurchaseOrder, { body: paperBody(patient, { supplyKey: '' }) }), /medicine supply/);
  // The mode is needed only with an amount received now (a PO without a first payment needs none).
  await assert.rejects(call(controller.createPurchaseOrder, { body: paperBody(patient, { mode: '', amountReceivedNow: '5000' }) }), /payment mode/);
  await assert.rejects(call(controller.createPurchaseOrder, { body: paperBody(patient, { amountReceivedNow: '50000' }) }), /cannot be more/);
  assert.equal(docs.length, 0, 'no PO number is used up');
  assert.equal(patient.stages[0].payments.length, 0);
  const cash = (await call(controller.createPurchaseOrder, { body: paperBody(patient, { amountReceivedNow: '5000', cashReceiver: 'Prachi' }) })).purchaseOrder;
  assert.equal(cash.payments[0].mode, 'cash');
  assert.equal(cash.payments[0].receivedBy, 'Prachi');
});

test('In Transit verifies the PO details first, then the payment; the payment counts in the PO phase', async () => {
  const patient = makePatient();
  memoryPos();
  // Phase 1 already has an older verified payment; the new PO's payment is added next to it.
  patient.stages[0].payments.push({ amount: 2000, approvalStatus: 'approved' });
  const created = (await call(controller.createPurchaseOrder, { body: paperBody(patient, { amountReceivedNow: '10000', cashReceiver: 'Prachi' }) })).purchaseOrder;
  await assert.rejects(call(controller.verifyPayment, { params: { id: created.id } }), /details first/);
  const details = (await call(controller.verifyDetails, { params: { id: created.id }, body: { checks: ['PO paper checked', 'Patient name correct', ''] } })).purchaseOrder;
  assert.deepEqual(details.detailsChecks, ['PO paper checked', 'Patient name correct'], 'the ticked lines are kept with the step');
  assert.equal(details.status, 'pending');
  assert.equal(details.detailsVerified, true);
  assert.equal(patient.approvalStatus, 'approved', 'the patient is approved with the PO details');
  assert.equal(patient.stages[0].payments[1].approvalStatus, 'pending', 'the payment waits for its own check');
  assert.equal(details.steps.find((s) => s.key === 'payment').state, 'current');
  assert.match(details.requestBlockedReason, /payment/);
  await assert.rejects(call(controller.verifyDetails, { params: { id: created.id } }), /already verified/);
  const verified = (await call(controller.verifyPayment, { params: { id: created.id }, body: { checks: ['Payment proof matched'] } })).purchaseOrder;
  assert.deepEqual(verified.paymentChecks, ['Payment proof matched']);
  assert.equal(verified.status, 'verified');
  assert.equal(verified.paymentVerifiedByName, 'Transit');
  assert.equal(patient.stages[0].payments.length, 2, 'an additional payment in the same phase');
  assert.equal(patient.stages[0].payments[1].approvalStatus, 'approved');
  assert.equal(verified.phasePayment.amountPaid, 12000, 'both payments count for the phase');
  assert.equal(verified.steps.find((s) => s.key === 'requested').state, 'current');
  assert.equal(verified.canRequestMedicine, true);
  await assert.rejects(call(controller.verifyPayment, { params: { id: created.id } }), /already verified/);
});

const verifyBoth = async (id) => { await call(controller.verifyDetails, { params: { id } }); await call(controller.verifyPayment, { params: { id } }); };

test('a rejected PO needs a reason and goes back to verification once corrected', async () => {
  const patient = makePatient();
  memoryPos();
  const created = (await call(controller.createPurchaseOrder, { body: paperBody(patient) })).purchaseOrder;
  await assert.rejects(call(controller.rejectPurchaseOrder, { params: { id: created.id }, body: {} }), /what has to be corrected/);
  const rejected = (await call(controller.rejectPurchaseOrder, { params: { id: created.id }, body: { reason: 'Wrong amount' } })).purchaseOrder;
  assert.equal(rejected.stageKey, 'rejected');
  await assert.rejects(call(controller.requestMedicine, { params: { id: created.id } }), /Verify the PO details/);
  const fixed = (await call(controller.updatePurchaseOrder, { params: { id: created.id }, body: { amount: '40000' }, user: counselor })).purchaseOrder;
  assert.equal(fixed.status, 'pending');
  assert.equal(fixed.amount, 40000);
});

test('medicine request: one per PO, with supply category, age band and ready date (no prescription upload)', async () => {
  const patient = makePatient({ approvalStatus: 'approved' });
  memoryPos();
  const created = (await call(controller.createPurchaseOrder, { body: paperBody(patient, { supplyKey: '1+5:first' }) })).purchaseOrder;
  await verifyBoth(created.id);
  const body = { supplyKey: '1+5:first', ageBand: '4-12', medicines: 'Medhya ghrit, Shiva-leh', readyByDate: '2026-11-02' };
  // The age group is fixed on the PO now (the patient age is required on the PO paper): no age band needs sending.
  const res = (await call(controller.requestMedicine, { params: { id: created.id }, body: { ...body, ageBand: '' }, files: [] })).purchaseOrder;
  const request = patient.stages[0].medicineRequests[0];
  assert.equal(request.status, 'requested');
  assert.equal(request.poNumber, created.poNumber);
  assert.equal(request.supplyPlan, '1+5');
  assert.equal(request.supplyPart, 'first');
  assert.equal(request.ageBand, '4-12');
  assert.equal(String(request.purchaseOrderId), created.id);
  assert.equal(res.medicine.requestId, request.requestId);
  assert.equal(res.stageKey, 'medicine');
  assert.equal(res.steps.find((s) => s.key === 'accepted').state, 'current');
  assert.ok(patient.activityLog.some((e) => e.action === 'Medicine requested for Phase 1'), 'shows in the phase activity used by In Transit');
  await assert.rejects(call(controller.requestMedicine, { params: { id: created.id }, body, files: [file] }), /already requested/);
});

test('the admin deletes a PO with its medicine request and payments; a full copy is kept', async () => {
  const patient = makePatient({ approvalStatus: 'approved' });
  memoryPos();
  const admin = { _id: new mongoose.Types.ObjectId(), name: 'Admin', role: 'admin' };
  patient.stages[0].payments.push({ amount: 2000, approvalStatus: 'approved' });
  const created = (await call(controller.createPurchaseOrder, { body: paperBody(patient, { supplyKey: '1+5:first', amountReceivedNow: '10000', cashReceiver: 'Prachi' }) })).purchaseOrder;
  await verifyBoth(created.id);
  await call(controller.requestMedicine, { params: { id: created.id }, body: { supplyKey: '1+5:first', ageBand: '4-12', readyByDate: '2026-11-02' }, files: [] });
  const MedicineJob = require('../models/MedicineJob');
  const DeletedRecord = require('../models/DeletedRecord');
  mock.method(MedicineJob, 'findOne', async () => null);
  mock.method(MedicineJob, 'find', async () => []);
  mock.method(PurchaseOrder, 'find', () => ({ sort: () => ({ select: () => ({ lean: async () => [] }) }) }));
  const archived = [];
  mock.method(DeletedRecord, 'create', async (doc) => { archived.push(doc); return doc; });
  await assert.rejects(call(controller.deletePurchaseOrder, { params: { id: created.id }, body: {}, user: admin }), /why/);
  const res = await call(controller.deletePurchaseOrder, { params: { id: created.id }, body: { reason: 'Created twice' }, user: admin });
  assert.deepEqual({ ...res.deleted, poNumber: undefined }, { poNumber: undefined, medicineRequest: true, medicineJob: false, payments: 1, paymentAmount: 10000 });
  assert.equal(await PurchaseOrder.findById(created.id), null, 'the PO is gone');
  assert.equal(patient.stages[0].medicineRequests.length, 0, 'its medicine request is gone');
  assert.deepEqual(patient.stages[0].payments.map((p) => p.amount), [2000], "only the PO's own payment is removed; the older phase payment stays");
  assert.equal(archived.length, 1);
  assert.equal(archived[0].reason, 'Created twice');
  assert.equal(archived[0].data.payments[0].amount, 10000, 'the copy keeps the payment as it was');
  assert.equal(archived[0].data.medicineRequest.status, 'requested', 'and the request before it was cancelled');
  assert.ok(patient.activityLog.some((e) => /deleted/.test(e.action)));
});

test('a PO can be made with no first payment: no payment mode needed then; with an amount the mode is asked', async () => {
  const patient = makePatient();
  memoryPos();
  const res = await call(controller.createPurchaseOrder, { body: paperBody(patient, { mode: '', amountReceivedNow: '' }) });
  assert.equal(res.purchaseOrder.status, 'pending');
  assert.equal(patient.stages[0].payments.length, 0, 'no payment is made');
  await assert.rejects(call(controller.createPurchaseOrder, { body: paperBody(patient, { phase: '2', mode: '', amountReceivedNow: '5000' }) }), /payment mode/);
});

test('the admin also deletes a PO In Transit has not checked yet (nothing done to undo)', async () => {
  mock.method(require('../models/MedicineJob'), 'find', async () => []);
  const patient = makePatient({ approvalStatus: 'approved' });
  memoryPos();
  const admin = { _id: new mongoose.Types.ObjectId(), name: 'Admin', role: 'admin' };
  const created = (await call(controller.createPurchaseOrder, { body: paperBody(patient, { supplyKey: '1+5:first', amountReceivedNow: '5000', cashReceiver: 'Prachi' }) })).purchaseOrder;
  assert.equal(created.status, 'pending');
  const DeletedRecord = require('../models/DeletedRecord');
  mock.method(PurchaseOrder, 'find', () => ({ sort: () => ({ select: () => ({ lean: async () => [] }) }) }));
  mock.method(DeletedRecord, 'create', async (doc) => doc);
  const res = await call(controller.deletePurchaseOrder, { params: { id: created.id }, body: { reason: 'Made by mistake' }, user: admin });
  assert.equal(res.deleted.payments, 1);
  assert.equal(await PurchaseOrder.findById(created.id), null, 'the PO is gone');
  assert.equal(patient.stages[0].payments.length, 0, 'with the payment it brought');
});

test('deleting a PO removes its fulfilment jobs even after its request pointer was cleared', async () => {
  const patient = makePatient({ approvalStatus: 'approved' });
  memoryPos();
  const admin = { _id: new mongoose.Types.ObjectId(), name: 'Admin', role: 'admin' };
  const created = (await call(controller.createPurchaseOrder, { body: paperBody(patient) })).purchaseOrder;
  const MedicineJob = require('../models/MedicineJob');
  const DeletedRecord = require('../models/DeletedRecord');
  const jobs = ['old-request', 'new-request'].map(requestId => ({ _id: new mongoose.Types.ObjectId(), requestId, consumption: [], toObject() { return { _id: this._id, requestId }; } }));
  mock.method(MedicineJob, 'find', async filter => { assert.equal(String(filter.$or[0].purchaseOrder), created.id); return jobs; });
  const removed = [];
  mock.method(MedicineJob, 'deleteOne', async ({ _id }) => removed.push(String(_id)));
  mock.method(PurchaseOrder, 'find', () => ({ sort: () => ({ select: () => ({ lean: async () => [] }) }) }));
  let archive;
  mock.method(DeletedRecord, 'create', async data => { archive = data; });
  await call(controller.deletePurchaseOrder, { params: { id: created.id }, body: { reason: 'Duplicate PO' }, user: admin });
  assert.deepEqual(removed, jobs.map(j => String(j._id)));
  assert.equal(archive.data.medicineJobs.length, 2);
  assert.equal(await PurchaseOrder.findById(created.id), null);
});

test('In Transit can make the PO phase the current phase', async () => {
  const patient = makePatient({ approvalStatus: 'approved' });
  memoryPos();
  const created = (await call(controller.createPurchaseOrder, { body: paperBody(patient, { phase: '2' }) })).purchaseOrder;
  await assert.rejects(call(controller.activatePhase, { params: { id: created.id } }), /Verify/);
  await verifyBoth(created.id);
  await call(controller.activatePhase, { params: { id: created.id } });
  assert.equal(patient.currentStage, 2);
});

test('the pipeline follows the medicine request and courier records', () => {
  const patient = new Patient({ patientName: 'B', guardianName: 'P', category: 'autism_adhd', number: '1', age: '5' }).toObject();
  const stage = patient.stages[0];
  stage.medicineRequests = [{ requestId: 'r1', status: 'sent_to_courier', requestedAt: new Date(), inProcessAt: new Date(), madeAt: new Date(), sentToCourierAt: new Date(), courier: { status: 'delivered', deliveryMode: 'courier', dispatchedAt: new Date(), deliveredAt: new Date() } }];
  const view = buildPoView({ _id: new mongoose.Types.ObjectId(), poNumber: 'PO-1234', phase: 1, status: 'verified', medicineRequestId: 'r1', paymentIds: [], createdAt: new Date() }, patient);
  assert.deepEqual(view.steps.filter((s) => s.state === 'done').map((s) => s.key), ['created', 'details', 'payment', 'requested', 'accepted', 'ready', 'released', 'calls', 'scheduled', 'fullpay', 'release_request', 'handover', 'received']);
  assert.equal(view.stageKey, 'treatment');
  assert.equal(view.suggestedAgeBand, '4-12');
});

test('after the medicine is accepted the timeline runs in two tracks, each with its own "now" step', () => {
  const patient = new Patient({ patientName: 'B', guardianName: 'P', category: 'autism_adhd', number: '1', age: '5' }).toObject();
  const stage = patient.stages[0];
  stage.purchaseOrder = 'PO-1';
  stage.totalAmount = 10000;
  stage.medicineRequests = [{ requestId: 'r1', status: 'in_process', requestedAt: new Date(), inProcessAt: new Date(), courier: { status: 'pending' } }];
  const po = { _id: new mongoose.Types.ObjectId(), poNumber: 'PO-1', phase: 1, status: 'verified', medicineRequestId: 'r1', paymentIds: [], createdAt: new Date() };
  let view = buildPoView(po, patient);
  const now = () => view.steps.filter((s) => s.state === 'current').map((s) => s.key);
  assert.deepEqual(now(), ['ready', 'calls'], 'Medicine Dept prepares while In Transit calls the patient');
  assert.deepEqual(view.steps.filter((s) => s.branch).map((s) => `${s.branch}:${s.key}`), ['medicine:ready', 'medicine:released', 'transit:calls', 'transit:scheduled', 'transit:fullpay', 'transit:release_request', 'transit:handover', 'transit:pcc', 'transit:received', 'transit:explained', 'transit:started']);
  assert.ok(view.actionBy.includes('medicine_department') && view.actionBy.includes('in_transit'), 'both teams have work');
  assert.equal(view.openSteps.find((s) => s.actionBy.includes('in_transit')).key, 'calls');
  // A connected call marked done moves In Transit to "Delivery scheduled".
  stage.transit = { calls: [{ at: new Date(), outcome: 'connected', notes: 'ok' }], callsDoneAt: new Date() };
  view = buildPoView(po, patient);
  assert.deepEqual(now(), ['ready', 'scheduled']);
  // After "Verify payment" In Transit requests the medicine release; it waits for the medicine to be ready (the doctor's
  // final verification), so nobody is asked to act on it yet. The handover waits for the release.
  stage.transit = { callsDoneAt: new Date(), fulfilmentMode: 'courier', dispatchScheduledAt: new Date(), assignedAt: new Date(), poPaperSignedAt: new Date() };
  stage.medicineExplainDate = new Date();
  stage.payments = [{ amount: 10000, approvalStatus: 'approved' }];
  view = buildPoView(po, patient);
  assert.deepEqual(now(), ['ready', 'release_request']);
  assert.match(view.steps.find((s) => s.key === 'handover').waitText, /release/);
  assert.ok(!view.actionBy.includes('in_transit'));
  // Parcel packed: the final verification check (fulfilment step 11) is for the final-check PCC.
  view = buildPoView(po, patient, { job: { status: 'open', currentStage: MEDICINE_STAGE_INDEX.final } });
  assert.deepEqual(now(), ['ready', 'release_request']);
  assert.match(view.steps.find((s) => s.key === 'release_request').waitText, /final verification/);
  // Final verification done (job ready): now it is In Transit's work to request the release.
  view = buildPoView(po, patient, { job: { status: 'ready', currentStage: MEDICINE_STAGE_INDEX.final, stages: [{ key: 'final', doneAt: new Date() }] } });
  assert.deepEqual(view.openSteps.find((s) => s.key === 'release_request').actionBy, ['admin', 'in_transit']);
  // Requested: the step is done and the handover waits for the Medicine Department.
  view = buildPoView(po, patient, { job: { status: 'ready', stages: [{ key: 'final', doneAt: new Date() }], releaseRequest: { requestedAt: new Date(), requestedByName: 'Transit' } } });
  assert.equal(view.steps.find((s) => s.key === 'release_request').state, 'done');
  assert.match(view.steps.find((s) => s.key === 'handover').waitText, /Release requested/);
  view = buildPoView(po, patient, { job: { status: 'open', currentStage: MEDICINE_STAGE_INDEX.final } });
  assert.ok(view.actionBy.includes('assistant_doctor') && !view.actionBy.includes('medicine_department'));
  // Before the medicine is accepted there is one "now" step.
  stage.medicineRequests[0].status = 'requested';
  view = buildPoView(po, patient);
  assert.deepEqual(now(), ['accepted']);
});

test('migration imports old phase POs once, without touching the patient', async () => {
  const patientId = new mongoose.Types.ObjectId();
  const paymentId = new mongoose.Types.ObjectId();
  const patients = [{ _id: patientId, patientName: 'Old', approvalStatus: 'approved', stages: [
    { number: 1, purchaseOrder: '123', totalAmount: 42000, packageName: 'Autism', payments: [{ _id: paymentId, amount: 42000, approvalStatus: 'approved' }], transit: {}, poPaper: { values: { paperImages: [{ url: '/uploads/payments/a.png', fileName: 'a' }] } }, medicineRequests: [{ requestId: 'r9', status: 'made', requestedAt: new Date() }] },
    { number: 2, purchaseOrder: '', payments: [] },
  ] }];
  const created = [];
  const Model = { exists: async (f) => created.some((d) => String(d.patient) === String(f.patient) && d.phase === f.phase), create: async (d) => { created.push(d); return d; } };
  const PatientModel = { find: () => ({ select: () => ({ lean: async () => patients }) }) };
  assert.equal((await migrateLegacyPurchaseOrders({ Patient: PatientModel, PurchaseOrder: Model })).created, 1);
  assert.equal((await migrateLegacyPurchaseOrders({ Patient: PatientModel, PurchaseOrder: Model })).created, 0, 'running again creates nothing');
  const po = created[0];
  assert.equal(po.poNumber, '123', 'the old number is kept as it was');
  assert.equal(po.generated, false);
  assert.equal(po.source, 'legacy');
  assert.equal(po.status, 'verified');
  assert.equal(po.medicineRequestId, 'r9');
  assert.deepEqual(po.paymentIds, [paymentId]);
  assert.equal(po.paperImages.length, 1);
});

test('actionBy names the role whose turn it is, and empties once the step is done', () => {
  const { actionByOf } = require('../utils/purchaseOrderFlow');
  const { jobActionBy } = require('./medicineJobController');
  assert.deepEqual(actionByOf({ status: 'pending' }, 'details', false), ['admin', 'doctor', 'in_transit']);
  assert.ok(actionByOf({ status: 'verified' }, 'requested', false).includes('in_transit'), 'a blocked request is still for In Transit to clear');
  assert.ok(actionByOf({ status: 'verified' }, 'ready', false).includes('medicine_department'), 'preparing and packing');
  assert.deepEqual(actionByOf({ status: 'verified' }, 'ready', false, { jobRoles: ['assistant_doctor', 'admin'] }), ['assistant_doctor', 'admin'], 'the open fulfilment step names its owner (e.g. the final-check PCC)');
  assert.ok(actionByOf({ status: 'verified' }, 'scheduled', false).includes('in_transit'));
  assert.deepEqual(actionByOf({ status: 'verified' }, 'explained', false), ['admin', 'assistant_doctor']);
  assert.deepEqual(actionByOf({ status: 'verified' }, undefined, false), [], 'treatment started: nobody');
  assert.ok(actionByOf({ status: 'rejected' }, 'details', false).includes('post_counselor'));
  assert.ok(jobActionBy({ status: 'open', currentStage: 0 }).includes('medicine_department'));
  assert.deepEqual(jobActionBy({ status: 'released', currentStage: 12 }), []);
});

const admin = { _id: new mongoose.Types.ObjectId(), name: 'Super Admin', role: 'admin' };

test('ready date and supply come from post counselling: In Transit cannot change them and passes them on', async () => {
  const patient = makePatient({ approvalStatus: 'approved' });
  memoryPos();
  const created = (await call(controller.createPurchaseOrder, { body: paperBody(patient, { supplyKey: '1+5:first', medicineReadyDate: '2026-11-05' }), user: counselor })).purchaseOrder;
  assert.ok(created.fixedPlan.readyDate, 'the Post Counselor fixed the ready date');
  await assert.rejects(call(controller.updatePurchaseOrder, { params: { id: created.id }, body: { supplyKey: '6M:full' } }), /supply is set by post counselling/);
  // Before In Transit checks it, the Post Counselor may still change the supply; once checked, only the admin.
  const own = (await call(controller.updatePurchaseOrder, { params: { id: created.id }, body: { supplyKey: '2+4:first' }, user: counselor })).purchaseOrder;
  assert.equal(own.supplyLabel, '2+4: First 2 months');
  await call(controller.updatePurchaseOrder, { params: { id: created.id }, body: { supplyKey: '1+5:first' }, user: counselor });
  await assert.rejects(call(controller.updatePurchaseOrder, { params: { id: created.id }, body: { medicineReadyDate: '2026-11-20' } }), /ready date is set by post counselling/);
  // Sending the same values is not a change.
  await call(controller.updatePurchaseOrder, { params: { id: created.id }, body: { supplyKey: '1+5:first', medicineReadyDate: '2026-11-05' } });
  await verifyBoth(created.id);
  // In Transit sends a different supply and date: the request still carries the ones from the PO paper.
  await call(controller.requestMedicine, { params: { id: created.id }, body: { supplyKey: '6M:full', ageBand: '4-12', medicines: 'As per master', readyByDate: '2026-12-01' }, files: [file] });
  const request = patient.stages[0].medicineRequests[0];
  assert.equal(`${request.supplyPlan}:${request.supplyPart}`, '1+5:first');
  assert.equal(request.readyByDate.toISOString(), new Date('2026-11-05T00:00:00.000+05:30').toISOString());
});

test('a PO In Transit added itself: In Transit fills and changes the ready date, and the request carries it', async () => {
  const patient = makePatient({ approvalStatus: 'approved' });
  // The phase's post-counselling paper has its own date; it does not lock a PO In Transit added.
  patient.stages[0].poPaper = { values: { medicineReadyDate: '2026-10-30' } };
  memoryPos();
  const created = (await call(controller.createPurchaseOrder, { body: paperBody(patient, { supplyKey: '1+5:first', medicineReadyDate: '' }) })).purchaseOrder;
  assert.equal(created.fixedPlan.readyDate, null, 'nothing fixed by post counselling');
  await call(controller.updatePurchaseOrder, { params: { id: created.id }, body: { medicineReadyDate: '2026-11-10' } });
  const changed = (await call(controller.updatePurchaseOrder, { params: { id: created.id }, body: { medicineReadyDate: '2026-11-12' } })).purchaseOrder;
  assert.match(changed.medicineReadyDate, /^2026-11-1[12]/);
  await verifyBoth(created.id);
  await assert.rejects(call(controller.requestMedicine, { params: { id: created.id }, body: { ageBand: '4-12', caseCategory: 'Fever', readyByDate: '2026-11-15' } }), /Select Autism/);
  await call(controller.requestMedicine, { params: { id: created.id }, body: { ageBand: '4-12', caseCategory: 'autism + adhd', readyByDate: '2026-11-15' } });
  const request = patient.stages[0].medicineRequests[0];
  assert.equal(request.caseCategory, 'Autism + ADHD', 'the category goes with the request');
  assert.equal(request.medicines, '', 'no medicine list is needed');
  assert.equal(request.readyByDate.toISOString(), new Date('2026-11-15T00:00:00.000+05:30').toISOString());
});

test('the admin can still correct the ready date and supply', async () => {
  const patient = makePatient({ approvalStatus: 'approved' });
  memoryPos();
  const created = (await call(controller.createPurchaseOrder, { body: paperBody(patient, { supplyKey: '1+5:first', medicineReadyDate: '2026-11-05' }) })).purchaseOrder;
  const fixed = (await call(controller.updatePurchaseOrder, { params: { id: created.id }, body: { supplyKey: '6M:full', medicineReadyDate: '2026-11-08' }, user: admin })).purchaseOrder;
  assert.equal(fixed.supplyPlan, '6M');
  assert.match(fixed.medicineReadyDate, /^2026-11-0[78]/);
});

const postCounselor = { _id: new mongoose.Types.ObjectId(), name: 'Abhishek', role: 'post_counselor' };

test('only the Post Counselor changes the ready date, supply and age group, and only until the request is accepted', async () => {
  const MedicineJob = require('../models/MedicineJob');
  const oldFindOne = MedicineJob.findOne;
  MedicineJob.findOne = (...args) => { const q = Promise.resolve(null); q.lean = async () => null; return q; };
  try {
    const patient = makePatient({ approvalStatus: 'approved' });
    memoryPos();
    const created = (await call(controller.createPurchaseOrder, { body: paperBody(patient, { supplyKey: '1+5:first', medicineReadyDate: '2026-11-05', patientAge: '6' }), user: counselor })).purchaseOrder;
    assert.equal(created.ageBand, '4-12', 'the age group comes from the PO paper');
    await assert.rejects(call(controller.updatePlan, { params: { id: created.id }, body: { medicineReadyDate: '2026-11-09' } }), /Only the Post Counselor/);
    await verifyBoth(created.id);
    // In Transit cannot pick another age group either.
    await call(controller.requestMedicine, { params: { id: created.id }, body: { ageBand: '12-70', medicines: 'As per master' }, files: [file] });
    const request = patient.stages[0].medicineRequests[0];
    assert.equal(request.ageBand, '4-12');
    // Before the Medicine Department accepts: the Post Counselor changes them, and the waiting request follows.
    const changed = (await call(controller.updatePlan, { params: { id: created.id }, body: { medicineReadyDate: '2026-11-09', supplyKey: '6M:full', patientAge: '20' }, user: postCounselor })).purchaseOrder;
    assert.equal(changed.supplyPlan, '6M');
    assert.equal(changed.ageBand, '12-70');
    assert.equal(request.readyByDate.toISOString(), new Date('2026-11-09T00:00:00.000+05:30').toISOString());
    assert.equal(request.supplyPlan, '6M');
    assert.equal(request.ageBand, '12-70');
    assert.ok(patient.activityLog.some((e) => /plan changed/.test(e.action)));
    // Once the Medicine Department accepts, the plan is fixed for the Post Counselor too.
    request.status = 'in_process';
    await assert.rejects(call(controller.updatePlan, { params: { id: created.id }, body: { medicineReadyDate: '2026-11-20' }, user: postCounselor }), /already accepted/);
  } finally {
    MedicineJob.findOne = oldFindOne;
  }
});

test('medicine ready but the delivery not scheduled yet: "Delivery schedule pending", then "Handover"', () => {
  const patient = new Patient({ patientName: 'B', guardianName: 'P', category: 'autism_adhd', number: '1', age: '5' }).toObject();
  const stage = patient.stages[0];
  Object.assign(stage, { purchaseOrder: 'PO-1', totalAmount: 1000, payments: [{ amount: 1000, approvalStatus: 'approved' }] });
  stage.medicineRequests = [{ requestId: 'r1', status: 'made', requestedAt: new Date(), inProcessAt: new Date(), madeAt: new Date(), courier: { status: 'pending' } }];
  const po = { _id: new mongoose.Types.ObjectId(), poNumber: 'PO-1', phase: 1, status: 'verified', medicineRequestId: 'r1', paymentIds: [], createdAt: new Date() };
  assert.equal(buildPoView(po, patient).stageKey, 'schedule');
  stage.transit = { fulfilmentMode: 'pickup', pickupScheduledAt: new Date() };
  stage.medicineExplainDate = new Date();
  assert.equal(buildPoView(po, patient).stageKey, 'handover');
});

test('In Transit edits its medicine request until Medicine Department accepts it', async () => {
  const patient = makePatient({ approvalStatus: 'approved' });
  memoryPos();
  const MedicineJob = require('../models/MedicineJob');
  mock.method(MedicineJob, 'findOne', async () => null);
  const created = (await call(controller.createPurchaseOrder, { body: paperBody(patient, { supplyKey: '1+5:first' }) })).purchaseOrder;
  await verifyBoth(created.id);
  await assert.rejects(call(controller.updateMedicineRequest, { params: { id: created.id }, body: { notes: 'x' } }), /no medicine request/);
  await call(controller.requestMedicine, { params: { id: created.id }, body: { supplyKey: '1+5:first', ageBand: '4-12', readyByDate: '2026-11-02', notes: 'First note' }, files: [] });
  await assert.rejects(call(controller.updateMedicineRequest, { params: { id: created.id }, body: {} }), /Nothing was changed/);
  const res = (await call(controller.updateMedicineRequest, { params: { id: created.id }, body: { notes: 'Corrected note', caseCategory: 'ADHD' } })).purchaseOrder;
  const request = patient.stages[0].medicineRequests[0];
  assert.equal(request.notes, 'Corrected note');
  assert.equal(request.caseCategory, 'ADHD');
  assert.equal(request.editedByName, 'Transit');
  assert.ok(res.events.some((e) => e.action === 'Medicine request edited'));
  // Accepted by Medicine Department: no more edits.
  request.status = 'in_process';
  await assert.rejects(call(controller.updateMedicineRequest, { params: { id: created.id }, body: { notes: 'Too late' } }), /already accepted/);
});

test('a new PO needs the medicine supply and the patient age (age group) on its paper', async () => {
  const patient = makePatient({ approvalStatus: 'approved' });
  memoryPos();
  const body = paperBody(patient, { supplyKey: '6M:full' });
  await assert.rejects(call(controller.createPurchaseOrder, { body: { ...body, purchase: { ...body.purchase, supplyOrder: '' } } }), /Select the medicine supply on this PO/);
  await assert.rejects(call(controller.createPurchaseOrder, { body: { ...body, purchase: { ...body.purchase, patientAge: '' } } }), /Enter the patient age on this PO/);
  const created = (await call(controller.createPurchaseOrder, { body })).purchaseOrder;
  assert.ok(created.poNumber);
});

test('Known person (patient tag): the Admin approves an exception too; a Known person\'s exception comes approved; their payment is waived', async () => {
  const admin = { _id: new mongoose.Types.ObjectId(), name: 'Super Admin', role: 'admin' };
  const patient = makePatient();
  memoryPos();
  const po = (await call(controller.createPurchaseOrder, { user: counselor, body: { ...paperBody(patient), exceptionPayment: true } })).purchaseOrder;
  assert.equal(po.exceptionPayment.pending, true);
  const approved = (await call(controller.approvePaymentException, { params: { id: po.id }, body: { confirmed: true }, user: admin })).purchaseOrder;
  assert.deepEqual([approved.exceptionPayment.pending, approved.exceptionPayment.approvedByName], [false, 'Super Admin']);

  const known = makePatient({ tags: ['known'] });
  memoryPos();
  const knownPo = (await call(controller.createPurchaseOrder, { user: counselor, body: { ...paperBody(known), exceptionPayment: true } })).purchaseOrder;
  assert.equal(knownPo.exceptionPayment.pending, false, 'no Doctor step for a Known person');
  assert.equal(knownPo.knownPerson, true);

  const { paymentCleared, withWaiver } = require('../utils/poPayment');
  const unpaid = { totalAmount: 4000, amountPaid: 0, remaining: 4000, pendingCount: 0 };
  assert.equal(paymentCleared(unpaid), false, 'a payment is needed as usual');
  assert.equal(paymentCleared(withWaiver(unpaid, { tags: ['known'] })), true, 'a Known person goes on without one');
  assert.equal(paymentCleared(withWaiver(unpaid, { tags: ['actor'] })), false);
  const { canEditTag } = require('../constants/patientTags');
  assert.deepEqual(['admin', 'doctor', 'manager', 'post_counselor'].map((role) => canEditTag('known', role)), [true, true, false, false], 'only the Doctor / Admin tag a Known person');
  assert.equal(canEditTag('actor', 'post_counselor'), true);
});

// ---- The Admin edits the whole PO form (the card's "Edit"): utils/poFullEdit.js ----
const editForm = async (id, user = admin) => (await call(controller.getAdminEditForm, { params: { id }, user })).form;
const editPo = (id, form, { purchase = {}, ...rest } = {}, user = admin) => call(controller.adminEditPurchaseOrder, { params: { id }, user, body: { reason: 'Corrected by the Admin', amount: String(form.amount), phase: String(form.phase), purchase: { ...form.values, ...purchase }, ...rest } });
const shot2 = { url: '/uploads/payments/3-4.png', fileName: 'signed.png' };

test('the Admin edits the whole PO form of a PO waiting for verification, with the payment entered on it', async () => {
  const patient = makePatient();
  const docs = memoryPos();
  const created = (await call(controller.createPurchaseOrder, { user: counselor, body: paperBody(patient, { supplyKey: '1+5:first', mode: 'Online', amountReceivedNow: '5000', utrReference: 'UTR-77', screenshots: [shot], paperImages: [shot], medicineReadyDate: '2026-11-02', guardianName: 'Parent' }) })).purchaseOrder;
  const stage = patient.stages.find((s) => s.number === 1);
  const paymentId = String(stage.payments[0]._id);

  await assert.rejects(editForm(created.id, counselor), /Only the Admin/);
  const form = await editForm(created.id);
  assert.deepEqual([form.poNumber, form.amount, form.phase, form.values.supplyOrder, form.values.patientAge, form.values.amountReceivedNow, form.values.medicineReadyDate], [created.poNumber, 42000, 1, '1+5: First 1 month', '7', 5000, '2026-11-02']);
  assert.deepEqual(form.locks, { payment: '', plan: '', phase: '', exception: '' }, 'nothing is closed on a new PO');
  assert.deepEqual(form.lockedKeys, []);
  assert.deepEqual([form.packageName, form.notes], [null, null], 'the treatment name and the notes follow the paper');

  // Sent back as it is: nothing to save. A reason is always needed; only the Admin saves.
  await assert.rejects(editPo(created.id, form), /Nothing was changed/);
  await assert.rejects(editPo(created.id, form, { reason: ' ', purchase: { guardianName: 'Father' } }), /Write why/);
  await assert.rejects(editPo(created.id, form, { purchase: { guardianName: 'Father' } }, counselor), /Only the Admin/);
  // The payment is checked as on a new PO.
  await assert.rejects(editPo(created.id, form, { purchase: { utrReference: '' } }), /UTR/);
  await assert.rejects(editPo(created.id, form, { purchase: { amountReceivedNow: '' } }), /cannot be emptied here/);
  await assert.rejects(editPo(created.id, form, { purchase: { supplyOrder: '' } }), /Select the medicine supply/);
  assert.equal(stage.payments[0].amount, 5000, 'a refused save changes nothing');

  const saved = (await editPo(created.id, form, { amount: '40,000', purchase: {
    amountReceivedNow: '6000', utrReference: 'UTR-88', supplyOrder: 'Full 6 months', patientAge: '14', medicineReadyDate: '2026-11-10',
    guardianName: 'Father', consentTaken: true, orderedTreatment: 'Autism / Phase 1 (6 months)', paymentNotes: 'Rest next month', paperImages: [shot, shot2],
  } })).purchaseOrder;
  const po = docs[0];
  assert.deepEqual([saved.amount, saved.supplyPlan, saved.supplyPart, saved.ageBand, saved.packageName, saved.notes], [40000, '6M', 'full', '12-70', 'Autism / Phase 1 (6 months)', 'Rest next month']);
  assert.equal(new Date(saved.medicineReadyDate).toISOString(), new Date('2026-11-10T00:00:00.000+05:30').toISOString());
  assert.deepEqual(saved.paperImages.map((f) => f.url), [shot.url, shot2.url]);
  assert.deepEqual([saved.status, saved.detailsVerified], ['pending', false], 'no step is done or undone by the edit');
  // The payment entered with the PO is the same payment, corrected and still waiting for verification.
  const payment = stage.payments[0];
  assert.equal(stage.payments.length, 1);
  assert.deepEqual([String(payment._id), payment.amount, payment.utr, payment.approvalStatus, payment.recordedByName, payment.editedByName], [paymentId, 6000, 'UTR-88', 'pending', counselor.name, admin.name]);
  assert.equal(saved.poPayment.pendingCount, 1);
  // The saved paper, the phase's copy of it and the phase itself follow.
  assert.deepEqual([po.paperValues.guardianName, po.paperValues.consentTaken, po.paperValues.amountReceivedNow, po.paperValues.supplyOrder, po.paperValues.ageGroup, po.paperValues.totals.outstandingBalance], ['Father', true, 6000, 'Full 6 months', 'Above 12 - 70 years', 34000]);
  assert.deepEqual([stage.poPaper.values.guardianName, stage.poPaper.values.utrReference, stage.totalAmount, stage.packageName, stage.age], ['Father', 'UTR-88', 40000, 'Autism / Phase 1 (6 months)', '14']);
  assert.equal(stage.transit.expectedReadyDate.toISOString(), new Date('2026-11-10T00:00:00.000+05:30').toISOString());
  // Kept with who, when and why.
  assert.equal(saved.adminEdits.length, 1);
  assert.equal(saved.adminEdits[0].reason, 'Corrected by the Admin');
  const lines = Object.fromEntries(saved.adminEdits[0].changes.map((c) => [c.label, `${c.from} -> ${c.to}`]));
  assert.equal(lines['PO value'], 'Rs 42,000 -> Rs 40,000');
  assert.equal(lines['Amount received now (Rs)'], 'Rs 5,000 -> Rs 6,000');
  assert.equal(lines['Medicine supply on this PO'], '1+5: First 1 month -> Full 6 months');
  assert.equal(lines['Patient / guardian name'], 'Parent -> Father');
  assert.equal(lines['Consent and signature taken'], 'No -> Yes');
  assert.equal(lines['PO paper (image)'], '1 file (proof.png) -> 2 files (proof.png, signed.png)');
  assert.ok(saved.events.some((e) => e.action === 'PO changed by the Admin' && /payment entered with the PO/.test(e.details)));
  assert.ok(patient.activityLog.some((e) => /changed by the Admin/.test(e.action)));
  // Opened again: the form shows what was saved, and saving it as it is changes nothing.
  const again = await editForm(created.id);
  assert.deepEqual([again.amount, again.values.guardianName, again.values.amountReceivedNow, again.values.supplyOrder], [40000, 'Father', 6000, 'Full 6 months']);
  await assert.rejects(editPo(created.id, again), /Nothing was changed/);
});

test('a verified payment stays as it is whatever is sent; the rest of the PO form is still changed', async () => {
  const patient = makePatient();
  const docs = memoryPos();
  const created = (await call(controller.createPurchaseOrder, { body: paperBody(patient, { amountReceivedNow: '10000', cashReceiver: 'Prachi' }) })).purchaseOrder;
  await verifyBoth(created.id);
  const stage = patient.stages.find((s) => s.number === 1);
  const form = await editForm(created.id);
  assert.match(form.locks.payment, /is verified/);
  assert.ok(['mode', 'amountReceivedNow', 'cashReceiver', 'paymentDate'].every((key) => form.lockedKeys.includes(key)));
  assert.match(form.locks.exception, /while the PO waits for verification/);
  // Only the closed boxes were touched: nothing to save.
  await assert.rejects(editPo(created.id, form, { purchase: { mode: 'Online', amountReceivedNow: '1', utrReference: 'X' } }), /Nothing was changed/);
  // The PO value can come below what is paid (a refund is made on the payment itself).
  const saved = (await editPo(created.id, form, { amount: '8000', exceptionPayment: true, purchase: { amountReceivedNow: '1', relationship: 'Father', part1Amount: '8000' } })).purchaseOrder;
  assert.deepEqual([saved.amount, saved.status, saved.exceptionPayment], [8000, 'verified', null]);
  assert.deepEqual([stage.payments[0].amount, stage.payments[0].approvalStatus, stage.payments[0].editedByName || ''], [10000, 'approved', '']);
  assert.deepEqual([docs[0].paperValues.amountReceivedNow, docs[0].paperValues.relationship, docs[0].paperValues.part1Amount, docs[0].paperValues.part1Due], [10000, 'Father', 8000, 0]);
  assert.deepEqual(saved.adminEdits[0].changes.map((c) => c.label), ['PO value', 'Part 1 (Rs)', 'Relationship']);
});

test('once the Medicine Department accepts, the supply and the age stay; the ready date still moves; the phase is fixed', async () => {
  const MedicineJob = require('../models/MedicineJob');
  const oldFindOne = MedicineJob.findOne;
  MedicineJob.findOne = () => { const q = Promise.resolve(null); q.lean = async () => null; return q; };
  try {
    const patient = makePatient({ approvalStatus: 'approved' });
    memoryPos();
    const created = (await call(controller.createPurchaseOrder, { body: paperBody(patient, { supplyKey: '1+5:first', medicineReadyDate: '2026-11-05' }), user: counselor })).purchaseOrder;
    await verifyBoth(created.id);
    await call(controller.requestMedicine, { params: { id: created.id }, body: { medicines: 'As per master' }, files: [file] });
    const stage = patient.stages.find((s) => s.number === 1);
    const request = stage.medicineRequests[0];
    // Still waiting for the Medicine Department: the supply and the age change, and the waiting request follows.
    let form = await editForm(created.id);
    assert.equal(form.locks.plan, '');
    assert.match(form.locks.phase, /Medicine is already requested/);
    await assert.rejects(editPo(created.id, form, { phase: '2' }), /Medicine is already requested/);
    const early = (await editPo(created.id, form, { purchase: { supplyOrder: 'Full 6 months', patientAge: '20' } })).purchaseOrder;
    assert.deepEqual([early.supplyPlan, early.ageBand, request.supplyPlan, request.ageBand], ['6M', '12-70', '6M', '12-70']);
    // Accepted: its sheet is made from them, so they stay; the ready date is still corrected, on the request too.
    request.status = 'in_process';
    form = await editForm(created.id);
    assert.match(form.locks.plan, /has accepted the medicine request/);
    assert.deepEqual(form.lockedKeys.filter((key) => ['supplyOrder', 'patientAge', 'medicineReadyDate'].includes(key)), ['supplyOrder', 'patientAge']);
    const late = (await editPo(created.id, form, { purchase: { supplyOrder: '2+4: First 2 months', patientAge: '5', medicineReadyDate: '2026-11-20' } })).purchaseOrder;
    assert.deepEqual([late.supplyPlan, late.ageBand, request.supplyPlan, request.ageBand], ['6M', '12-70', '6M', '12-70']);
    const day = new Date('2026-11-20T00:00:00.000+05:30').toISOString();
    assert.deepEqual([new Date(late.medicineReadyDate).toISOString(), request.readyByDate.toISOString(), stage.transit.expectedReadyDate.toISOString()], [day, day, day]);
    assert.deepEqual(late.adminEdits[0].changes.map((c) => c.label), ['Medicine ready expected date']);
    await assert.rejects(editPo(created.id, form, { purchase: { medicineReadyDate: '' } }), /Enter the medicine ready expected date/);
  } finally { MedicineJob.findOne = oldFindOne; }
});

test('a PO with no medicine request moves to another phase with its payment; the old phase gives back what it took', async () => {
  const patient = makePatient();
  const docs = memoryPos();
  const created = (await call(controller.createPurchaseOrder, { body: paperBody(patient, { amountReceivedNow: '5000', cashReceiver: 'Prachi' }) })).purchaseOrder;
  const one = patient.stages.find((s) => s.number === 1);
  const paymentId = String(one.payments[0]._id);
  const form = await editForm(created.id);
  await assert.rejects(editPo(created.id, form, { phase: '9' }), /Select the phase/);
  const moved = (await editPo(created.id, form, { phase: '2', purchase: { orderedTreatment: 'Autism / Phase 2' } })).purchaseOrder;
  const two = patient.stages.find((s) => s.number === 2);
  assert.deepEqual([moved.phase, docs[0].phase, moved.packageName], [2, 2, 'Autism / Phase 2']);
  assert.deepEqual([one.payments.length, one.purchaseOrder, one.totalAmount, one.packageName, one.poPaper], [0, '', 0, '', null]);
  assert.deepEqual([two.payments.length, String(two.payments[0]._id), two.payments[0].amount, two.payments[0].approvalStatus], [1, paymentId, 5000, 'pending']);
  assert.deepEqual([two.purchaseOrder, two.totalAmount, two.packageName, two.poPaper.values.poNo, two.age], [created.poNumber, 42000, 'Autism / Phase 2', created.poNumber, '7']);
  assert.ok(two.transit.enteredAt);
  assert.deepEqual([moved.poPayment.pendingCount, moved.poPayment.totalAmount], [1, 42000], 'the payment still counts on the PO');
  assert.deepEqual(moved.adminEdits[0].changes.slice(0, 1), [{ field: 'phase', label: 'Phase', from: 'Phase 1', to: 'Phase 2' }]);
  assert.ok(moved.events.some((e) => /1 payment \(Rs 5,000\) moved to Phase 2/.test(e.details)));
  // It is verified in its new phase as usual.
  await verifyBoth(created.id);
  assert.equal(two.payments[0].approvalStatus, 'approved');
});

test('the Admin turns the exception payment on and off while the PO waits; a PO with no payment keeps its payment boxes closed', async () => {
  const patient = makePatient();
  const docs = memoryPos();
  const created = (await call(controller.createPurchaseOrder, { body: paperBody(patient, { mode: '', amountReceivedNow: '' }) })).purchaseOrder;
  let form = await editForm(created.id);
  assert.match(form.locks.payment, /No payment was entered with this PO/);
  await assert.rejects(editPo(created.id, form, { purchase: { mode: 'Cash', amountReceivedNow: '5000', cashReceiver: 'Prachi' } }), /Nothing was changed/);
  assert.equal(patient.stages.find((s) => s.number === 1).payments.length, 0, 'a payment is added with "Add payment", never by the edit');

  const on = (await editPo(created.id, form, { exceptionPayment: true, exceptionPaymentReason: 'Pays after delivery' })).purchaseOrder;
  assert.deepEqual([on.exceptionPayment.pending, on.exceptionPayment.reason, on.exceptionPayment.requestedByName], [true, 'Pays after delivery', admin.name]);
  assert.equal(on.steps.find((s) => s.key === 'exception').state, 'current');
  form = await editForm(created.id);
  assert.deepEqual(form.exceptionPayment, { required: true, reason: 'Pays after delivery' });
  const reworded = (await editPo(created.id, form, { exceptionPayment: true, exceptionPaymentReason: 'Pays on delivery' })).purchaseOrder;
  assert.equal(reworded.exceptionPayment.reason, 'Pays on delivery');
  const off = (await editPo(created.id, form, { exceptionPayment: false })).purchaseOrder;
  assert.equal(off.exceptionPayment, null);
  assert.ok(!off.steps.some((s) => s.key === 'exception'));
  assert.equal(docs[0].adminEdits.length, 3);
});

test('an old PO without a saved paper: its value is changed without making a paper; a filled box starts one', async () => {
  const patient = makePatient();
  const docs = memoryPos();
  const old = await PurchaseOrder.create({ poNumber: 'OLD-7', patient: patient._id, patientName: 'Aarav', phase: 1, amount: 30000, packageName: 'Six months', notes: 'typed', status: 'verified', source: 'legacy' });
  const id = String(old._id);
  const form = await editForm(id);
  assert.deepEqual([form.packageName, form.notes, form.values.orderedTreatment], ['Six months', 'typed', ''], 'with no paper they have their own boxes');
  assert.match(form.locks.phase, /older PO/);
  await editPo(id, form, { amount: '28000', packageName: 'Five months', notes: 'typed' });
  assert.deepEqual([docs[0].amount, docs[0].packageName, docs[0].paperValues], [28000, 'Five months', null]);
  const next = await editForm(id);
  await editPo(id, next, { purchase: { guardianName: 'Father', relationship: 'Father' } });
  assert.deepEqual([docs[0].paperValues.guardianName, docs[0].paperValues.relationship, docs[0].paperValues.poNo, docs[0].packageName], ['Father', 'Father', 'OLD-7', 'Five months']);
});
