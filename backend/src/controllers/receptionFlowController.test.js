const { test } = require('node:test');
const assert = require('node:assert/strict');
const controller = require('./receptionFlowController');
const Management = require('../models/AppointmentManagementEntry');
const PatientIdCounter = require('../models/PatientIdCounter');
const Counter = require('../models/Counter');
// The reception token counter of the day (stubbed): 1, 2, 3 ... so the tokens are 11, 12, 13 ...
let tokenSeq = 0;
const Patient = require('../models/Patient');
const User = require('../models/User');
const SalesSheetAudit = require('../models/SalesSheetAudit');
const { SALES_IDS, RECEPTION_IDS, patientIdFor, istDate, categoryFromCase, missingForSend, CHILD_IMAGE_ID, childImageColumnId } = require('../utils/receptionFlow');

const OID = 'a'.repeat(24);
const COUNSELOR = 'b'.repeat(24);
const makeRes = () => ({ statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; } });
const call = async (handler, req) => {
  const res = makeRes();
  let error = null;
  await handler({ params: { id: OID }, body: {}, user: { _id: 'u1', name: 'Prachi', role: 'receptionist' }, app: { get: () => null }, ...req }, res, (e) => { error = e; });
  return { res, error };
};
const entry = (values = {}, extra = {}) => ({
  _id: OID, appointmentCode: 'APT-1', appointmentDate: '2026-10-17',
  values: new Map(Object.entries(values)),
  salesValues: new Map(Object.entries({ [SALES_IDS.patientName]: 'vyom', [SALES_IDS.age]: '3', [SALES_IDS.guardianName]: 'rashmi', [SALES_IDS.relationship]: 'mother', [SALES_IDS.gender]: 'Male', [SALES_IDS.city]: 'ghaziabad', [SALES_IDS.state]: 'delhi', [SALES_IDS.fatherOccupation]: 'job', [SALES_IDS.fatherNumber]: '85870 38851', [SALES_IDS.caseCategory]: 'Autism' })),
  ...extra,
});
const withStubs = async (stubs, fn) => {
  const saved = stubs.map(([target, name, value]) => { const old = target[name]; target[name] = value; return [target, name, old]; });
  const audit = SalesSheetAudit.create; SalesSheetAudit.create = async () => ({});
  try { return await fn(); } finally { saved.forEach(([target, name, old]) => { target[name] = old; }); SalesSheetAudit.create = audit; }
};

test('patient id: first letter + ddmmyy + serial starting at 11', () => {
  assert.equal(patientIdFor('vyom', '2026-10-17', 11), 'V-171026-11');
  assert.equal(patientIdFor('  ayaan', '2026-01-05', 12), 'A-050126-12');
  assert.equal(patientIdFor('123', '2026-01-05', 11), 'X-050126-11');
  assert.match(istDate(new Date('2026-10-17T20:00:00Z')), /^2026-10-18$/);
});

test('category and required fields', () => {
  assert.equal(categoryFromCase('Autism + ADHD'), 'autism_adhd');
  assert.equal(categoryFromCase('Mental Health'), 'mental_health');
  // Appointment Management's "Other" case category comes into the registration as Other.
  assert.equal(categoryFromCase('Other'), 'other');
  assert.equal(categoryFromCase(''), '');
  assert.deepEqual(missingForSend({ phase: '1', patientName: 'a', nameMatchesAadhaar: 'Yes', age: '', category: 'autism_adhd', patientHistoryBy: '' }), ['Age']);
  assert.deepEqual(missingForSend({ phase: '1', patientName: 'a', nameMatchesAadhaar: 'Yes', age: '3', category: 'autism_adhd', patientHistoryBy: '' }), []);
  assert.deepEqual(missingForSend({ patientName: 'a', nameMatchesAadhaar: 'Yes', age: '3', category: 'autism_adhd' }), ['Phase (this visit is for)']);
  // The Aadhaar name check is a required tick.
  assert.deepEqual(missingForSend({ phase: '1', patientName: 'a', age: '3', category: 'autism_adhd' }), ['Patient name matched with Aadhaar card']);
});

test('arrival: needs a time when Arrived', async () => {
  await withStubs([[Management, 'findById', async () => entry()]], async () => {
    const { error } = await call(controller.markArrival, { body: { status: 'Arrived', time: '' } });
    assert.equal(error.statusCode, 400);
    const bad = await call(controller.markArrival, { body: { status: 'Gone' } });
    assert.equal(bad.error.statusCode, 400);
  });
});

test('arrival: Arrived + time generates the Patient ID once', async () => {
  const state = { writes: [], seq: 0, stored: '' };
  const stubs = [
    [Counter, 'next', async () => ++tokenSeq],
    [Management, 'findById', async () => entry({ ...(state.stored ? { [RECEPTION_IDS.patientId]: state.stored } : {}) })],
    [Management, 'updateOne', async (filter, update) => {
      state.writes.push(update.$set);
      const key = `values.${RECEPTION_IDS.patientId}`;
      if (update.$set[key]) { if (state.stored) return { modifiedCount: 0 }; state.stored = update.$set[key]; }
      return { modifiedCount: 1 };
    }],
    [Management, 'exists', async () => null], [Patient, 'exists', async () => null],
    [PatientIdCounter, 'findOneAndUpdate', async () => ({ seq: ++state.seq })],
  ];
  await withStubs(stubs, async () => {
    const first = await call(controller.markArrival, { body: { status: 'Arrived', time: '10:30' } });
    assert.equal(first.error, null);
    assert.equal(first.res.body.generated, true);
    assert.match(first.res.body.patientId, /^V-\d{6}-11$/);
    assert.ok(first.res.body.tokenNumber >= 11, 'the token of the day starts at 11');
    const second = await call(controller.markArrival, { body: { status: 'Arrived', time: '10:45' } });
    assert.equal(second.res.body.generated, false);
    assert.equal(second.res.body.patientId, first.res.body.patientId);
    assert.equal(state.seq, 1, 'the counter is not used again for the same appointment');
  });
});

test('arrival: Online (online consultation) needs a time and generates the Patient ID like Arrived', async () => {
  const state = { writes: [], seq: 0, stored: '' };
  const stubs = [
    [Counter, 'next', async () => ++tokenSeq],
    [Management, 'findById', async () => entry({ ...(state.stored ? { [RECEPTION_IDS.patientId]: state.stored } : {}) })],
    [Management, 'updateOne', async (filter, update) => {
      state.writes.push(update.$set);
      const key = `values.${RECEPTION_IDS.patientId}`;
      if (update.$set[key]) { if (state.stored) return { modifiedCount: 0 }; state.stored = update.$set[key]; }
      return { modifiedCount: 1 };
    }],
    [Management, 'exists', async () => null], [Patient, 'exists', async () => null],
    [PatientIdCounter, 'findOneAndUpdate', async () => ({ seq: ++state.seq })],
  ];
  await withStubs(stubs, async () => {
    const noTime = await call(controller.markArrival, { body: { status: 'Online', time: '' } });
    assert.equal(noTime.error.statusCode, 400);
    assert.match(noTime.error.message, /online consultation time/);
    const online = await call(controller.markArrival, { body: { status: 'Online', time: '11:00' } });
    assert.equal(online.error, null);
    assert.equal(online.res.body.arrivalStatus, 'Online');
    assert.equal(online.res.body.generated, true);
    assert.match(online.res.body.patientId, /^V-\d{6}-11$/);
    assert.equal(state.writes[0][`values.${RECEPTION_IDS.arrivalStatus}`], 'Online');
    // Switching to Arrived later keeps the same Patient ID.
    const arrived = await call(controller.markArrival, { body: { status: 'Arrived', time: '11:30' } });
    assert.equal(arrived.res.body.generated, false);
    assert.equal(arrived.res.body.patientId, online.res.body.patientId);
    assert.equal(state.seq, 1);
  });
});

test('arrival: Arriving does not create a Patient ID', async () => {
  let counterUsed = false;
  await withStubs([
    [Management, 'findById', async () => entry()],
    [Management, 'updateOne', async () => ({ modifiedCount: 1 })],
    [PatientIdCounter, 'findOneAndUpdate', async () => { counterUsed = true; return { seq: 1 }; }],
  ], async () => {
    const { res } = await call(controller.markArrival, { body: { status: 'Arriving' } });
    assert.equal(res.body.patientId, '');
    assert.equal(counterUsed, false);
  });
});

test('registration: sales details come in pre-filled, saved edits win', async () => {
  await withStubs([[Management, 'findById', async () => entry({ [RECEPTION_IDS.patientId]: 'V-171026-11' })]], async () => {
    const { res } = await call(controller.getRegistration, {});
    const fields = res.body.registration.fields;
    assert.equal(res.body.registration.patientId, 'V-171026-11');
    assert.equal(fields.patientName, 'vyom');
    assert.equal(fields.motherName, 'rashmi');
    assert.equal(fields.fatherName, '');
    assert.equal(fields.primaryCaregiver, 'rashmi - mother');
    assert.equal(fields.gender, 'Male');
    assert.equal(fields.city, 'ghaziabad');
    assert.equal(fields.fatherOccupation, 'job');
    assert.ok(res.body.registration.fieldDefs.some((definition) => definition.key === 'pinCode'));
    assert.equal(fields.fatherNumber, '8587038851');
    assert.equal(fields.category, 'autism_adhd');
  });
  const saved = entry({ [RECEPTION_IDS.patientId]: 'V-171026-11' }, { registration: { status: 'draft', fields: new Map([['patientName', 'Vyom Sharma']]) } });
  await withStubs([[Management, 'findById', async () => saved]], async () => {
    const { res } = await call(controller.getRegistration, {});
    assert.equal(res.body.registration.fields.patientName, 'Vyom Sharma');
    assert.equal(res.body.registration.fields.age, '3');
  });
});

test('send: needs arrival, required fields, an active Post Counselor, and only works once', async () => {
  const fields = { patientName: 'vyom', nameMatchesAadhaar: 'Yes', age: '3', category: 'autism_adhd', patientHistoryBy: 'Mother' };
  await withStubs([[Management, 'findById', async () => entry()]], async () => {
    assert.equal((await call(controller.sendRegistration, { body: { fields, postCounselorId: COUNSELOR } })).error.statusCode, 400);
  });
  // The child image (reception details) is required too.
  const noPhoto = entry({ [RECEPTION_IDS.patientId]: 'V-171026-11' });
  await withStubs([[Management, 'findById', async () => noPhoto]], async () => {
    const { error } = await call(controller.sendRegistration, { body: { fields, postCounselorId: COUNSELOR } });
    assert.equal(error.statusCode, 400);
    assert.match(error.message, /child image/);
  });
  const arrived = entry({ [RECEPTION_IDS.patientId]: 'V-171026-11', [CHILD_IMAGE_ID]: '/uploads/records/child.jpg' });
  await withStubs([[Management, 'findById', async () => arrived]], async () => {
    const noAge = await call(controller.sendRegistration, { body: { fields: { ...fields, age: '' }, postCounselorId: COUNSELOR } });
    assert.match(noAge.error.message, /Age/);
    assert.equal((await call(controller.sendRegistration, { body: { fields, postCounselorId: 'nope' } })).error.statusCode, 400);
  });
  let sentDoc = null;
  const sentOnce = { first: true };
  await withStubs([
    [Management, 'findById', async () => arrived],
    [User, 'findOne', () => ({ select: () => ({ lean: async () => ({ _id: COUNSELOR, name: 'Abhishek' }) }) })],
    [Management, 'findOneAndUpdate', async (filter, update) => {
      assert.deepEqual(filter['registration.status'], { $ne: 'sent' });
      if (!sentOnce.first) return null;
      sentOnce.first = false;
      sentDoc = update.$set.registration;
      return entry({ [RECEPTION_IDS.patientId]: 'V-171026-11' }, { registration: { ...sentDoc, fields: new Map(Object.entries(sentDoc.fields)) } });
    }],
  ], async () => {
    const emitted = [];
    const io = { to(room) { emitted.push(room); return this; }, emit(event) { emitted.push(event); } };
    const ok = await call(controller.sendRegistration, { body: { fields, postCounselorId: COUNSELOR }, app: { get: () => io } });
    assert.equal(ok.error, null);
    assert.ok(emitted.includes(`post-counseling:user:${COUNSELOR}`) && emitted.includes('post-counseling:all') && emitted.includes('post-counseling:changed'), 'the counselor is told live');
    assert.equal(sentDoc.status, 'sent');
    assert.equal(sentDoc.postCounselorName, 'Abhishek');
    assert.equal(sentDoc.consultationDate, istDate());
    const again = await call(controller.sendRegistration, { body: { fields, postCounselorId: COUNSELOR } });
    assert.equal(again.error.statusCode, 409);
  });
});

test('child image column: its id, else an active file column named child image / photo; none means nothing is asked', () => {
  assert.equal(childImageColumnId(null), CHILD_IMAGE_ID);
  assert.equal(childImageColumnId([{ _id: 'x1', label: 'Token Number', type: 'text' }, { _id: CHILD_IMAGE_ID, label: 'Upload Child Image', type: 'file' }]), CHILD_IMAGE_ID);
  assert.equal(childImageColumnId([{ _id: 'x2', label: 'Child Photo', type: 'file' }]), 'x2');
  assert.equal(childImageColumnId([{ _id: CHILD_IMAGE_ID, label: 'Upload Child Image', type: 'file', isActive: false }, { _id: 'x3', label: 'screenshot', type: 'file' }]), '');
  assert.equal(childImageColumnId([{ _id: 'x4', label: 'Child image note', type: 'text' }]), '');
});

test('post counseling list: a counselor only sees their own patients', async () => {
  let seenFilter = null;
  const sentEntry = entry({ [RECEPTION_IDS.patientId]: 'V-171026-11' }, { registration: { status: 'sent', postCounselor: COUNSELOR, postCounselorName: 'Abhishek', sentAt: new Date(), consultationDate: '2026-10-17', fields: new Map(Object.entries({ patientName: 'vyom', age: '3', category: 'autism_adhd', patientHistoryBy: 'Mother' })) } });
  await withStubs([[Management, 'find', (filter) => { seenFilter = filter; return { sort: () => ({ limit: async () => [sentEntry] }) }; }]], async () => {
    const mine = await call(controller.listPostCounselingPatients, { query: {}, user: { _id: COUNSELOR, role: 'post_counselor', name: 'Abhishek' } });
    assert.equal(seenFilter['registration.postCounselor'], COUNSELOR);
    assert.equal(mine.res.body.patients[0].patientId, 'V-171026-11');
    assert.equal(mine.res.body.patients[0].consultationDate, '2026-10-17');
    await call(controller.listPostCounselingPatients, { query: {}, user: { _id: 'admin', role: 'admin', name: 'Admin' } });
    assert.equal(seenFilter['registration.postCounselor'], undefined);
    const search = await call(controller.listPostCounselingPatients, { query: { q: 'zzz' }, user: { _id: 'admin', role: 'admin', name: 'Admin' } });
    assert.equal(search.res.body.patients.length, 0);
  });
});

test('admin moves a sent registration to another Post Counselor; the move is kept in the history', async () => {
  const sent = entry({ [RECEPTION_IDS.patientId]: 'V-171026-11' }, { registration: { status: 'sent', postCounselor: COUNSELOR, postCounselorName: 'Abhishek', fields: new Map() } });
  const OTHER = 'c'.repeat(24);
  let update = null;
  await withStubs([
    [Management, 'findById', async () => sent],
    [User, 'findOne', (filter) => ({ select: () => ({ lean: async () => ({ _id: filter._id, name: filter._id === COUNSELOR ? 'Abhishek' : 'Pragya' }) }) })],
    [Management, 'findOneAndUpdate', async (filter, change) => { update = change; return { ...sent, registration: { ...sent.registration, postCounselor: OTHER, postCounselorName: 'Pragya' } }; }],
  ], async () => {
    const admin = { _id: 'adm', name: 'Admin', role: 'admin' };
    const { res, error } = await call(controller.reassignPostCounselor, { body: { postCounselorId: OTHER, reason: 'Sent by mistake' }, user: admin });
    assert.equal(error, null);
    assert.equal(update.$set['registration.postCounselorName'], 'Pragya');
    assert.equal(update.$push['registration.reassignments'].fromName, 'Abhishek');
    assert.equal(update.$push['registration.reassignments'].reason, 'Sent by mistake');
    assert.equal(res.body.registration.postCounselorName, 'Pragya');
    const same = await call(controller.reassignPostCounselor, { body: { postCounselorId: COUNSELOR }, user: admin });
    assert.match(same.error.message, /already has this patient/);
  });
});

test('the Post Counselor sends a wrong registration back to reception with a note; sending it again answers the note', async () => {
  const sent = entry({ [RECEPTION_IDS.patientId]: 'V-171026-11' }, { registration: { status: 'sent', postCounselor: COUNSELOR, postCounselorName: 'Abhishek', fields: new Map() } });
  let update = null;
  await withStubs([
    [Management, 'findById', async () => sent],
    [Management, 'findOneAndUpdate', async (filter, change) => { update = change; return { ...sent, registration: { ...sent.registration, status: 'draft', returned: change.$set['registration.returned'] } }; }],
  ], async () => {
    const other = await call(controller.returnToReception, { body: { reason: 'Wrong date of birth' }, user: { _id: 'x'.repeat(24), name: 'Pragya', role: 'post_counselor' } });
    assert.equal(other.error.statusCode, 403, 'another Post Counselor cannot send it back');
    const short = await call(controller.returnToReception, { body: { reason: '' }, user: { _id: COUNSELOR, name: 'Abhishek', role: 'post_counselor' } });
    assert.match(short.error.message, /what reception has to correct/);
    const { res, error } = await call(controller.returnToReception, { body: { reason: 'Wrong date of birth' }, user: { _id: COUNSELOR, name: 'Abhishek', role: 'post_counselor' } });
    assert.equal(error, null);
    assert.equal(update.$set['registration.status'], 'draft');
    assert.equal(update.$push['registration.returns'].reason, 'Wrong date of birth');
    assert.equal(res.body.registration.returned.reason, 'Wrong date of birth');
    assert.equal(res.body.registration.status, 'draft');
  });
  // Reception corrects it and sends it again: the note is cleared and kept in the history as answered.
  const fields = { phase: '1', patientName: 'Vyom Sharma', nameMatchesAadhaar: 'Yes', age: '3', category: 'autism_adhd', patientHistoryBy: 'Mother', dateOfBirth: '2023-05-12', fatherName: 'Raj', fatherNumber: '9999999999' };
  const returned = entry({ [RECEPTION_IDS.patientId]: 'V-171026-11', [CHILD_IMAGE_ID]: '/uploads/records/child.jpg' }, { registration: { status: 'draft', postCounselor: COUNSELOR, postCounselorName: 'Abhishek', fields: new Map(), consultationDate: '2026-10-17', returned: { reason: 'Wrong date of birth', at: new Date(), byName: 'Abhishek' }, returns: [{ reason: 'Wrong date of birth', at: new Date(), byName: 'Abhishek' }] } });
  let resend = null;
  await withStubs([
    [Management, 'findById', async () => returned],
    [User, 'findOne', () => ({ select: () => ({ lean: async () => ({ _id: COUNSELOR, name: 'Abhishek' }) }) })],
    [Management, 'findOneAndUpdate', async (filter, change) => { resend = change.$set.registration; return { ...returned, registration: { ...resend, fields: new Map(Object.entries(resend.fields)) } }; }],
  ], async () => {
    const ok = await call(controller.sendRegistration, { body: { fields, postCounselorId: COUNSELOR } });
    assert.equal(ok.error, null);
    assert.equal(resend.status, 'sent');
    assert.equal(resend.returned, null);
    assert.equal(resend.returns[0].resentByName, 'Prachi');
    assert.equal(resend.consultationDate, '2026-10-17', 'the consultation date stays the original one');
  });
});

test('a sent registration can be corrected until the Post Counselor saves the record', async () => {
  const fields = { phase: '1', patientName: 'Vyom Sharma', nameMatchesAadhaar: 'Yes', age: '4', category: 'autism_adhd' };
  const sent = (savedAt) => entry({ [RECEPTION_IDS.patientId]: 'V-171026-11' }, { registration: { status: 'sent', postCounselor: COUNSELOR, postCounselorName: 'Abhishek', fields: new Map(Object.entries({ ...fields, age: '3' })) }, postCounseling: savedAt ? { savedAt } : undefined });
  let current = sent(null);
  let filterSeen = null; let setSeen = null;
  await withStubs([
    [Management, 'findById', async () => current],
    [Management, 'updateOne', async (filter, change) => { filterSeen = filter; setSeen = change.$set; return { modifiedCount: 1 }; }],
  ], async () => {
    const ok = await call(controller.saveRegistration, { body: { fields } });
    assert.equal(ok.error, null);
    assert.equal(filterSeen['postCounseling.savedAt'], null, 'only while the record is not saved');
    assert.equal(setSeen['registration.fields'].age, '4');
    const missingTick = await call(controller.saveRegistration, { body: { fields: { ...fields, nameMatchesAadhaar: '' } } });
    assert.match(missingTick.error.message, /Aadhaar/);
    current = sent(new Date());
    const locked = await call(controller.saveRegistration, { body: { fields } });
    assert.equal(locked.error.statusCode, 409);
  });
});

test('after the Post Counselor saved the record only the Admin changes the registration (the phase stays); it follows elsewhere', async () => {
  const fields = { phase: '1', patientName: 'Vyom Sharma', nameMatchesAadhaar: 'Yes', age: '4', category: 'autism_adhd' };
  const current = entry({ [RECEPTION_IDS.patientId]: 'V-171026-11' }, {
    registration: { status: 'sent', postCounselor: COUNSELOR, postCounselorName: 'Abhishek', fields: new Map(Object.entries({ ...fields, phase: '2', age: '3' })) },
    postCounseling: { savedAt: new Date() },
  });
  const updates = [];
  await withStubs([
    [Management, 'findById', async () => current],
    [Management, 'updateOne', async (filter, change) => { updates.push([filter, change.$set]); return { modifiedCount: 1 }; }],
  ], async () => {
    const reception = await call(controller.saveRegistration, { body: { fields } });
    assert.match(reception.error.message, /Only the Admin/);
    assert.equal(reception.error.statusCode, 409);
    const ok = await call(controller.saveRegistration, { body: { fields }, user: { _id: 'a1', name: 'Admin Asha', role: 'admin' } });
    assert.equal(ok.error, null);
    const [filter, set] = updates[0];
    assert.equal(filter['postCounseling.savedAt'], undefined, 'allowed after the record was saved');
    assert.deepEqual([set['registration.fields'].age, set['registration.fields'].phase, set['registration.editedByName']], ['4', '2', 'Admin Asha'], 'the phase of the purchase stays');
    assert.deepEqual(ok.res.body.synced, { updated: [], failed: [] }, 'nothing else had the old age (not converted yet)');
  });
});
