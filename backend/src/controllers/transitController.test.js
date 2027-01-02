const { test, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const Patient = require('../models/Patient');
const User = require('../models/User');
const { runAction, getTransitCase, getTransitReminders, completeExplanation, setMedicineStart, rescheduleExplanation, listExplanations, removeFromTransit, restoreToTransit } = require('./transitController');
const { buildTransitCase, isInTransit } = require('../utils/transitFlow');
afterEach(() => mock.restoreAll());
const user = { _id: new mongoose.Types.ObjectId(), name: 'Transit', role: 'in_transit' };
const now = () => new Date();
const future = () => new Date(Date.now() + 86400000);
// A time the PCCs take bookings (off on Wednesday; Saturday, Sunday and Tuesday only from 2 pm).
const workDay = (start = Date.now() + 86400000) => { let d = new Date(start); while (require('../utils/pccCalendar').slotProblem(d)) d = new Date(d.getTime() + 3600000); return d; };
const file = { filename: 'test.png', originalname: 'proof.png' };
test('patient saves detect concurrent changes rather than overwriting payment/release state', () => {
  assert.equal(Patient.schema.options.optimisticConcurrency, true);
});
const makePatient = (paid = 1000) => {
  const patient = new Patient({ patientName: 'Test', guardianName: 'Parent', category: 'autism_adhd', number: '9999999999', age: 10, approvalStatus: 'approved' });
  const stage = patient.stages[0];
  Object.assign(stage, { purchaseOrder: 'PO-1', totalAmount: 1000 });
  stage.transit.expectedReadyDate = future();
  if (paid) stage.payments.push({ amount: paid, approvalStatus: 'approved' });
  patient.save = async () => { await patient.validate(); return patient; };
  patient.populate = async () => patient;
  mock.method(Patient, 'findById', async () => patient);
  return { patient, stage };
};
const invoke = async (handler, patient, body = {}, who = user, files = []) => {
  let result, failure;
  await handler({ params: { patientId: String(patient._id), number: '1' }, body, files, user: who, query: {} },
    { json(v) { result = v; } }, e => { failure = e; });
  if (failure) throw failure;
  return result;
};
const act = async (patient, body, files = []) => (await invoke(runAction, patient, body, user, files)).item;
const request = patient => act(patient, { action: 'raise_request', medicines: 'Medicine A' }, [file]);
const made = stage => Object.assign(stage.medicineRequests[0], { status: 'made', madeAt: now(), madeByName: 'Medicine', medicineImages: [{ url: '/test.png' }] });
const release = stage => {
  made(stage);
  Object.assign(stage.medicineRequests[0], { status: 'sent_to_courier', sentToCourierAt: now(), sentToCourierByName: 'Medicine' });
  stage.transit.financialReleasedAt = now();
};
const confirmMode = async (patient, mode) => {
  await act(patient, { action: 'log_call', outcome: 'connected', notes: 'Delivery confirmed' });
  return act(patient, { action: 'confirm_mode', mode });
};

test('handover detail API reads the matching job release without changing saved patient or confirmation details', async () => {
  const MedicineJob = require('../models/MedicineJob');
  const PurchaseOrder = require('../models/PurchaseOrder');
  const { patient, stage } = makePatient();
  stage.medicineRequests.push({ requestId: 'released-old-request', status: 'made', requestedAt: now() });
  Object.assign(stage.transit, { roundRequestId: 'released-old-request', fulfilmentMode: 'pickup', pickupScheduledAt: future(), callsDoneAt: now(), assignedAt: now(), poPaperSignedAt: now() });
  stage.medicineExplainDate = future();
  const snapshot = patient.toObject();
  const before = JSON.stringify(snapshot);
  mock.method(Patient, 'findById', () => ({ select: () => ({ populate: () => ({ lean: async () => snapshot }) }) }));
  mock.method(PurchaseOrder, 'find', () => ({ select: () => ({ lean: async () => [] }) }));
  mock.method(MedicineJob, 'findOne', (filter) => {
    assert.equal(String(filter.patient), String(patient._id));
    assert.equal(filter.phase, 1);
    assert.equal(filter.requestId, 'released-old-request');
    return { select: () => ({ lean: async () => ({ requestId: filter.requestId, status: 'ready', stages: [{ key: 'release', doneAt: now(), doneByName: 'Medicine Dept' }] }) }) };
  });
  const previousState = mongoose.connection._readyState;
  try {
    mongoose.connection._readyState = 1;
    const result = await invoke(getTransitCase, patient);
    assert.equal(result.item.medicine.status, 'sent_to_courier');
    assert.equal(result.item.nextAction, 'confirm_received');
    assert.equal(result.item.steps.find((step) => step.key === 'handover').state, 'current');
    assert.equal(result.item.courier.status === 'delivered', false);
    assert.equal(JSON.stringify(snapshot), before);
  } finally { mongoose.connection._readyState = previousState; }
});
test('PO without a payment enters In Transit; request requires patient and submitted payment approval', async () => {
  const { patient, stage } = makePatient(0);
  assert.equal(isInTransit(stage), true);
  patient.approvalStatus = 'pending';
  await assert.rejects(() => request(patient), /Approve the patient/);
  patient.approvalStatus = 'approved';
  stage.payments.push({ amount: 100, approvalStatus: 'pending' });
  await assert.rejects(() => request(patient), /Verify submitted/);
  stage.payments[0].approvalStatus = 'approved';
  const item = await request(patient);
  assert.equal(item.step.key, 'accepted');
  assert.ok(item.medicine.readyByDate);
});
test('In Transit cannot accept or change Medicine Department preparation updates', async () => {
  const { patient } = makePatient();
  await request(patient);
  for (const action of ['accept_request', 'set_ready_by']) {
    await assert.rejects(() => act(patient, { action, readyByDate: future() }), e => e.statusCode === 403);
  }
});
test('dispatch can be scheduled during preparation, but requires release, a verified payment (no pending) and the PO paper signed', async () => {
  const { patient, stage } = makePatient(500);
  await request(patient);
  await confirmMode(patient, 'porter');
  await act(patient, { action: 'schedule_dispatch', dispatchAt: future(), courierPartner: 'Porter', address: 'Delhi' });
  assert.ok(stage.transit.dispatchScheduledAt);
  const body = { action: 'dispatch', porterName: 'Ravi', receiverName: 'Parent', receiverPhone: '999', address: 'Delhi' };
  await assert.rejects(() => act(patient, body), /release/);
  release(stage);
  await assert.rejects(() => act(patient, { action: 'add_payment', amount: 500, paymentMode: 'online', utr: 'UTR1' }), /proof/);
  await act(patient, { action: 'add_payment', amount: 500, paymentMode: 'online', utr: 'UTR1' }, [file]);
  await assert.rejects(() => act(patient, body), /Verify the pending payment/);
  stage.payments[1].approvalStatus = 'approved';
  // "Verify full payment" also needs the PO paper signed by the patient.
  await assert.rejects(() => act(patient, body), /PO paper signed by patient/);
  let signed = await act(patient, { action: 'po_paper_signed', signed: 'true' });
  assert.ok(signed.poPaperSigned.done && stage.transit.poPaperSignedAt);
  assert.equal(signed.steps.find((s) => s.key === 'payment').state, 'done');
  signed = await act(patient, { action: 'po_paper_signed', signed: 'false' });
  assert.equal(signed.steps.find((s) => s.key === 'payment').state === 'done', false, 'without the tick the step is not done');
  await act(patient, { action: 'po_paper_signed', signed: 'true' });
  assert.equal((await act(patient, body)).courier.status, 'dispatched');
  await assert.rejects(() => act(patient, { action: 'po_paper_signed', signed: 'false' }), /already been handed over/);
  await assert.rejects(() => act(patient, body), /already been dispatched/);
});

test('after "ready": calls until connected, then the delivery schedule, then the explanation & PCC; handover after release; the PCC completes it', async () => {
  const { patient, stage } = makePatient(500);
  await request(patient);
  made(stage);
  const doctor = { _id: new mongoose.Types.ObjectId(), name: 'Dr Asha', role: 'assistant_doctor' };
  const other = { _id: new mongoose.Types.ObjectId(), name: 'Dr Neha', role: 'assistant_doctor' };
  mock.method(User, 'findOne', (query) => ({ select: () => ({ lean: async () => ([doctor, other].find((p) => String(p._id) === String(query._id) && p.role === query.role)) }) }));
  // A patient without a PCC gets the one with the fewest patients (Dr Asha here).
  mock.method(require('../utils/pccWorkload'), 'loadPccWorkload', async () => [{ id: String(doctor._id), patients: 1 }, { id: String(other._id), patients: 9 }]);
  const schedule = { action: 'schedule_delivery', deliveryType: 'pickup', visitAt: future() };
  await assert.rejects(() => act(patient, schedule), /connected call/);
  // Step 1: call until it connects, then mark the call done.
  let item = await act(patient, { action: 'log_call', outcome: 'not_reachable', notes: 'No answer', nextCallAt: future() });
  assert.equal(item.step.key, 'calls');
  assert.equal(item.nextAction, 'log_call');
  await assert.rejects(() => act(patient, { action: 'finish_calls' }), /connected call/);
  item = await act(patient, { action: 'log_call', outcome: 'connected', notes: 'Will collect on Friday' });
  assert.equal(item.nextAction, 'finish_calls');
  await assert.rejects(() => act(patient, schedule), /delivery schedule call done/);
  item = await act(patient, { action: 'finish_calls' });
  assert.equal(item.steps.find((s) => s.key === 'calls').state, 'done');
  assert.equal(item.step.key, 'scheduled');
  // Step 2: only the delivery schedule (self pickup or porter / courier with the day).
  await assert.rejects(() => act(patient, { ...schedule, deliveryType: 'shipped' }), /estimated delivery date/);
  item = await act(patient, schedule);
  assert.equal(item.mode, 'pickup');
  assert.ok(stage.transit.pickupScheduledAt);
  assert.ok(!stage.medicineExplainDate, 'the explanation date is not part of the delivery schedule');
  assert.equal(item.pcc.assigned, false);
  assert.equal(item.steps.find((s) => s.key === 'scheduled').state, 'done');
  // Self pickup: the explanation date and the PCC come next, before the payment and the handover.
  assert.equal(item.step.key, 'pcc');
  assert.equal(item.nextAction, 'assign_pcc');
  // The medicine explanation date and the PCC are their own step.
  await assert.rejects(() => act(patient, { action: 'assign_pcc', assistantDoctorId: String(doctor._id) }), /explanation date/);
  // No PCC sent for a patient without one: the fewest-patients PCC is assigned.
  item = await act(patient, { action: 'assign_pcc', explanationAt: workDay(), explanationMode: 'clinic' });
  assert.equal(String(patient.assignedDoctor), String(doctor._id));
  assert.ok(stage.medicineExplainDate && stage.transit.explanationScheduledAt);
  assert.equal(stage.transit.explanationMode, 'clinic');
  assert.equal(item.pcc.assigned, true);
  assert.equal(String(patient.assignedDoctor), String(doctor._id));
  assert.equal(item.steps.find((s) => s.key === 'pcc').state, 'done');
  assert.equal(item.step.key, 'payment', 'the balance comes next');
  // Switching to porter / courier replaces the pickup plan; the PCC can be changed any time before the explanation.
  // Only the estimated date: porter or courier, its name and the address come at dispatch.
  await assert.rejects(() => act(patient, { action: 'schedule_delivery', deliveryType: 'shipped' }), /estimated delivery date/);
  item = await act(patient, { action: 'schedule_delivery', deliveryType: 'shipped', dispatchAt: future() });
  assert.equal(item.mode, 'shipped');
  assert.equal(stage.transit.pickupScheduledAt, null);
  assert.ok(stage.transit.dispatchScheduledAt);
  assert.equal(item.steps.some((s) => s.key === 'received'), true);
  // Only the Admin picks the PCC by hand (user, 2026-12-17); a PCC sent by In Transit or a post counselor is ignored and
  // the patient's own PCC stays.
  item = await act(patient, { action: 'assign_pcc', assistantDoctorId: String(other._id) });
  assert.equal(String(patient.assignedDoctor), String(doctor._id), 'In Transit cannot pick another PCC');
  const counselorUser = { _id: new mongoose.Types.ObjectId(), name: 'Counselor', role: 'post_counselor' };
  item = (await invoke(runAction, patient, { action: 'assign_pcc', assistantDoctorId: String(other._id) }, counselorUser)).item;
  assert.equal(String(patient.assignedDoctor), String(doctor._id), 'a post counselor cannot change the PCC');
  item = (await invoke(runAction, patient, { action: 'assign_pcc', assistantDoctorId: String(other._id) }, { ...user, role: 'admin' })).item;
  assert.equal(String(patient.assignedDoctor), String(other._id), 'the Admin can');
  item = (await invoke(runAction, patient, { action: 'assign_pcc', assistantDoctorId: String(doctor._id) }, { ...user, role: 'admin' })).item;
  assert.equal(String(patient.assignedDoctor), String(doctor._id));
  // Handover only after Medicine Department release (the parcel is packed there).
  stage.payments.push({ amount: 500, approvalStatus: 'approved' });
  await act(patient, { action: 'po_paper_signed', signed: 'true' });
  await assert.rejects(() => act(patient, { action: 'dispatch', sendBy: 'courier', courierPartner: 'DTDC', trackingNumber: 'T1', receiverName: 'Parent', receiverPhone: '999', address: 'Delhi' }, [file]), /release/);
  release(stage);
  item = buildTransitCase(patient, stage);
  assert.equal(item.step.key, 'handover');
  assert.equal(item.nextAction, 'dispatch');
  await assert.rejects(() => act(patient, { action: 'dispatch', courierPartner: 'DTDC', trackingNumber: 'T1', receiverName: 'Parent', receiverPhone: '999', address: 'Delhi' }, [file]), /porter or courier/);
  item = await act(patient, { action: 'dispatch', sendBy: 'courier', courierPartner: 'DTDC', trackingNumber: 'T1', receiverName: 'Parent', receiverPhone: '999', address: 'Delhi' }, [file]);
  assert.equal(item.mode, 'courier');
  // Once dispatched, the date and the mode are final.
  await assert.rejects(() => act(patient, { action: 'schedule_delivery', deliveryType: 'pickup', visitAt: future() }), /cannot change now/);
  assert.equal(item.step.key, 'received');
  // The explanation waits for the receipt.
  await assert.rejects(() => invoke(completeExplanation, patient, { completedAt: now(), notes: 'Too early' }, doctor), /receipt/);
  item = await act(patient, { action: 'confirm_received', receivedByName: 'Parent', receivedAt: now() });
  assert.equal(item.step.key, 'explained');
  assert.equal(item.nextAction, null, 'the PCC completes the explanation, not In Transit');
  // The call was not picked up: the PCC moves the explanation to another of their slots (never a Wednesday); kept in history.
  let wednesday = new Date(Date.now() + 86400000);
  while (wednesday.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'Asia/Kolkata' }) !== 'Wednesday') wednesday = new Date(wednesday.getTime() + 86400000);
  await assert.rejects(() => invoke(rescheduleExplanation, patient, { explanationAt: wednesday.toISOString(), reason: 'not_picked' }, doctor), /off on/);
  await assert.rejects(() => invoke(rescheduleExplanation, patient, { explanationAt: workDay().toISOString() }, other), /another PCC/);
  const newSlot = workDay(Date.now() + 2 * 86400000);
  const moved = await invoke(rescheduleExplanation, patient, { explanationAt: newSlot.toISOString(), reason: 'not_picked', note: 'No answer at 11' }, doctor);
  assert.equal(moved.item.explanation.reschedules.length, 1);
  assert.equal(moved.item.explanation.reschedules[0].reason, 'not_picked');
  assert.equal(new Date(stage.medicineExplainDate).getTime(), newSlot.getTime());
  const result = await invoke(completeExplanation, patient, { completedAt: now(), notes: 'Explained doses and chits' }, doctor);
  // The explanation alone does not start the treatment: the PCC fills the medicine start date next.
  assert.equal(result.item.activated, false);
  assert.equal(result.item.step.key, 'start');
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  await assert.rejects(() => invoke(setMedicineStart, patient, { startDate: today }, other), e => e.statusCode === 403);
  await assert.rejects(() => invoke(setMedicineStart, patient, { startDate: '2020-01-01' }, doctor), /before the medicine was received/);
  const started = await invoke(setMedicineStart, patient, { startDate: today, note: 'Morning dose first' }, doctor);
  assert.equal(started.item.activated, true);
  assert.equal(started.item.steps.at(-1).state, 'done');
  assert.equal(started.item.explanation.medicineStartNote, 'Morning dose first');
  assert.equal(stage.status, 'in_progress');
  assert.equal(new Date(stage.date).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }), today);
});
test('self pickup requires schedule, release and full payment, then assigned doctor completion starts treatment', async () => {
  const { patient, stage } = makePatient();
  await request(patient);
  await confirmMode(patient, 'pickup');
  await act(patient, { action: 'schedule_visit', visitAt: future() });
  made(stage);
  await assert.rejects(() => act(patient, { action: 'confirm_received', receivedByName: 'Parent' }), /release/);
  release(stage);
  await assert.rejects(() => act(patient, { action: 'confirm_received', receivedByName: 'Parent', receivedAt: now() }), /PO paper signed by patient/);
  await act(patient, { action: 'po_paper_signed', signed: 'true' });
  await act(patient, { action: 'confirm_received', receivedByName: 'Parent', receivedAt: now() });
  const doctor = { _id: new mongoose.Types.ObjectId(), name: 'Doctor', role: 'assistant_doctor' };
  const counselor = { _id: new mongoose.Types.ObjectId(), name: 'Counselor', role: 'post_counselor' };
  mock.method(User, 'findOne', query => ({ select: () => ({ lean: async () => [doctor, counselor].find(p => String(p._id) === String(query._id) && p.role === query.role) }) }));
  mock.method(require('../utils/pccWorkload'), 'loadPccWorkload', async () => [{ id: String(doctor._id), patients: 0 }]);
  const item = await act(patient, { action: 'start_treatment', explanationAt: workDay(Date.now()), assistantDoctorId: String(doctor._id), postCounselorId: String(counselor._id) });
  assert.equal(item.activated, false);
  assert.equal(item.step.key, 'explained');
  await assert.rejects(() => invoke(completeExplanation, patient, { completedAt: now(), notes: 'Done' }, { ...doctor, _id: new mongoose.Types.ObjectId() }), e => e.statusCode === 403);
  await assert.rejects(() => invoke(completeExplanation, patient, { completedAt: future(), notes: 'Done' }, doctor), /future/);
  const result = await invoke(completeExplanation, patient, { completedAt: now(), notes: 'Dosage and schedule explained' }, doctor);
  assert.equal(result.item.activated, false, 'the start date comes next');
  await assert.rejects(() => invoke(setMedicineStart, patient, { startDate: '' }, doctor), /start date/);
  const started = await invoke(setMedicineStart, patient, { startDate: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) }, doctor);
  assert.equal(started.item.activated, true);
  assert.equal(stage.status, 'in_progress');
  assert.ok(stage.transit.explanationCompletedAt);
  await assert.rejects(() => invoke(completeExplanation, patient, { completedAt: now(), notes: 'Done' }, doctor), e => e.statusCode === 409);
});
test('hold and admin removal preserve records and block workflow writes', async () => {
  const { patient, stage } = makePatient();
  await request(patient);
  await act(patient, { action: 'hold', reason: 'Travelling' });
  await assert.rejects(() => act(patient, { action: 'log_call', outcome: 'connected', notes: 'x' }), /on hold/);
  await act(patient, { action: 'resume' });
  const admin = { ...user, role: 'admin' };
  await invoke(removeFromTransit, patient, { reason: 'Duplicate' }, admin);
  await assert.rejects(() => act(patient, { action: 'log_call', outcome: 'connected', notes: 'x' }), /removed/);
  await invoke(restoreToTransit, patient, {}, admin);
  assert.equal(stage.payments.length, 1);
  assert.equal(buildTransitCase(patient, stage).removed, null);
});

test('Medicine Department release endpoint rejects unpaid and pending payments, then releases once', async () => {
  const { updateMedicineRequestStatus } = require('./patientController');
  const { patient, stage } = makePatient(500);
  await request(patient); made(stage);
  const medicine = stage.medicineRequests[0];
  Object.assign(medicine, { packagedByName: 'Packing', chitsWrittenByName: 'Chits', lastMedicineCheckedByName: 'Checker' });
  const releaseViaDepartment = async () => {
    let result, status = 200;
    await updateMedicineRequestStatus({ params: { patientId: String(patient._id), number: '1' }, body: { status: 'sent_to_courier', requestId: medicine.requestId }, files: [], user: { ...user, role: 'medicine_department' } },
      { status(code) { status = code; return this; }, json(value) { result = value; } }, e => { throw e; });
    return { status, result };
  };
  assert.equal((await releaseViaDepartment()).status, 400);
  stage.payments.push({ amount: 500, approvalStatus: 'pending' });
  assert.equal((await releaseViaDepartment()).status, 400);
  stage.payments[1].approvalStatus = 'approved';
  assert.equal((await releaseViaDepartment()).status, 200);
  assert.ok(stage.transit.financialReleasedAt);
  assert.equal(medicine.status, 'sent_to_courier');
  assert.equal((await releaseViaDepartment()).status, 409);
});
test('deadline reminders go to In Transit and Medicine; explanation list and reminders are scoped to doctor', async () => {
  const { patient, stage } = makePatient();
  const doctor = { _id: new mongoose.Types.ObjectId(), role: 'assistant_doctor' };
  stage.transit.explanationDoctor = doctor._id;
  stage.transit.explanationScheduledAt = now();
  stage.medicineExplainDate = now();
  const patients = [patient.toObject()];
  mock.method(Patient, 'find', () => ({ select: () => ({ lean: async () => patients }) }));
  const reminders = async who => (await invoke(getTransitReminders, patient, {}, who)).reminders;
  assert.ok((await reminders(user)).some(r => r.type === 'medicine_due'));
  assert.deepEqual((await reminders({ ...user, role: 'medicine_department' })).map(r => r.type), ['medicine_due']);
  assert.deepEqual((await reminders(doctor)).map(r => r.type), ['explanation_today']);
  assert.equal((await reminders({ ...doctor, _id: new mongoose.Types.ObjectId() })).length, 0);
  const listed = (await invoke(listExplanations, patient, {}, doctor)).items;
  assert.equal(listed.length, 1);
  // The card shows the PCC who owns the explanation (not "PCC not assigned").
  assert.equal(listed[0].explanationPcc.id, String(doctor._id));
  assert.equal((await invoke(listExplanations, patient, {}, { ...doctor, _id: new mongoose.Types.ObjectId() })).items.length, 0);
});

test('In Transit writes (and clears) why a ready medicine is not delivered yet, even on hold', async () => {
  const { patient, stage } = makePatient();
  await act(patient, { action: 'stuck_note', note: 'Patient out of town till 15 Nov' });
  assert.equal(stage.transit.stuckNote, 'Patient out of town till 15 Nov');
  assert.equal(stage.transit.stuckNoteByName, 'Transit');
  stage.transit.holdActive = true;
  await act(patient, { action: 'stuck_note', note: '' });
  assert.equal(stage.transit.stuckNote, '');
  assert.equal(stage.transit.stuckNoteAt, null);
});

test('the Admin / Manager give a phase\'s medicine explanation to another PCC; the patient\'s own PCC stays', async () => {
  const { assignExplanation, explanationOwner } = require('./transitController');
  const User = require('../models/User');
  const { patient, stage } = makePatient();
  const sakshi = { _id: new mongoose.Types.ObjectId(), name: 'Sakshi' };
  const ram = { _id: new mongoose.Types.ObjectId(), name: 'Ram' };
  patient.assignedDoctor = sakshi._id;
  Object.assign(stage.transit, { explanationScheduledAt: now(), explanationDoctor: sakshi._id, explanationAckAt: now(), explanationAckByName: 'Sakshi' });
  stage.medicineExplainDate = workDay();
  mock.method(User, 'findOne', (filter) => ({ select: () => ({ lean: async () => [sakshi, ram].find((u) => String(u._id) === String(filter._id)) || null }) }));
  mock.method(User, 'findById', () => ({ select: () => ({ lean: async () => sakshi }) }));
  const manager = { _id: new mongoose.Types.ObjectId(), name: 'Manager', role: 'manager' };
  const give = (body, who = manager) => invoke(assignExplanation, patient, body, who);
  await assert.rejects(() => give({ pccId: String(ram._id), reason: 'Leave' }, { ...user, role: 'assistant_doctor' }), /Only the Admin or Manager/);
  await assert.rejects(() => give({ pccId: String(ram._id), reason: 'Leave' }, user), /Only the Admin or Manager/, 'not In Transit');
  await assert.rejects(() => give({ pccId: String(ram._id), reason: ' ' }), /Write why/);
  await assert.rejects(() => give({ reason: 'Sakshi on leave' }), /Choose the PCC/);
  await assert.rejects(() => give({ pccId: String(sakshi._id), reason: 'Sakshi on leave' }), /already has this explanation/);
  const done = await give({ pccId: String(ram._id), reason: 'Sakshi on leave' });
  assert.ok(done.item);
  assert.equal(explanationOwner(patient, stage), String(ram._id), 'Ram now has the explanation');
  assert.equal(String(patient.assignedDoctor), String(sakshi._id), "the patient's own PCC stays");
  assert.equal(stage.transit.explanationAckAt, null, 'Ram acknowledges it again');
  assert.match(patient.activityLog.at(-1).details, /^Medicine explanation given to Ram \(was Sakshi\): Sakshi on leave$/);
  // The Admin too; an explanation already given cannot move.
  stage.transit.explanationCompletedAt = now();
  await assert.rejects(() => give({ pccId: String(sakshi._id), reason: 'Back' }, { ...user, role: 'admin' }), /already completed/);
});
