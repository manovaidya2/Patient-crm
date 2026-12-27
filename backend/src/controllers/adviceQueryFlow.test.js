const { test } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const AdviceRequest = require('../models/AdviceRequest');
const Patient = require('../models/Patient');
const controller = require('./adviceController');

// A patient query from raising to solving: the PCC raises it, the doctor answers, the PCC sends it to the patient and
// marks it solved. A call after the answer is a Query Follow-up (QF) of the Care Schedule: while one is still to do the
// query stays open. Every step is in the timeline with its time.
const pcc = { _id: new mongoose.Types.ObjectId(), name: 'Aditi', role: 'assistant_doctor' };
const otherPcc = { _id: new mongoose.Types.ObjectId(), name: 'Neha', role: 'assistant_doctor' };
const doctor = { _id: new mongoose.Types.ObjectId(), name: 'Dr Sharma', role: 'doctor' };

const setup = () => {
  const patient = new Patient({ patientName: 'Aarav', patientCode: 'A-1', guardianName: 'P', category: 'autism_adhd', number: '1', age: '7', approvalStatus: 'approved', assignedDoctor: pcc._id });
  patient.stages[0].number = 1;
  patient.save = async () => patient;
  let entry = null;
  const emitted = [];
  const io = { to: (room) => ({ emit: (event, payload) => emitted.push({ room, event, payload }) }) };
  const saved = [[AdviceRequest, 'findById', AdviceRequest.findById], [AdviceRequest, 'create', AdviceRequest.create], [Patient, 'findById', Patient.findById]];
  AdviceRequest.create = async (d) => { entry = new AdviceRequest(d); entry.save = async () => entry; entry.populate = async () => entry; return entry; };
  AdviceRequest.findById = async () => entry;
  Patient.findById = async () => patient;
  // `files`: what multer puts on the request for the photos sent with a question.
  const run = async (handler, user, body = {}, params = { id: 'x' }, files = undefined) => {
    let out = null; let status = 200; let failure = null;
    await handler({ params, body, user, files, query: {}, app: { get: () => io } }, { statusCode: 200, status(c) { status = c; this.statusCode = c; return this; }, json(b) { out = b; } }, (e) => { failure = e; });
    if (failure) throw failure;
    return { status, ...out };
  };
  return { patient, emitted, run, entry: () => entry, undo: () => saved.forEach(([t, n, old]) => { t[n] = old; }) };
};

// The Query Follow-ups (QF) of a query are read from the Care Schedule: here they are the rows given.
const CareSession = require('../models/CareSession');
const withFollowUpsInDb = async (rows, work) => {
  const find = CareSession.find;
  Object.defineProperty(mongoose.connection, 'readyState', { configurable: true, get: () => 1 });
  CareSession.find = () => { const q = { select: () => q, sort: () => q, lean: async () => rows() }; return q; };
  try { return await work(); } finally { CareSession.find = find; delete mongoose.connection.readyState; }
};
const aFollowUp = (adviceId, extra = {}) => ({ _id: new mongoose.Types.ObjectId(), code: 'QF-01', targetDate: '2026-12-29', status: 'pending', query: { advice: adviceId, note: 'Is it being followed?' }, ...extra });

test('a patient query goes raised -> answered -> sent -> solved, every step timestamped', async () => {
  const s = setup();
  try {
    const raised = await s.run(controller.createAdviceRequest, pcc, { query: 'Child not sleeping after the night dose', stage: 1 }, { patientId: 'p' });
    assert.equal(raised.status, 201);
    assert.equal(raised.advice.progress, 'with_doctor');
    assert.ok(s.emitted.some((e) => e.room === 'advice:doctors' && e.event === 'advice:changed'), 'the doctor list refreshes at once');
    // Nothing to send or solve before the doctor answers; the PCC can ring the doctor.
    await assert.rejects(s.run(controller.markSentToPatient, pcc, { via: 'whatsapp' }), /not answered yet/);
    await assert.rejects(s.run(controller.resolveQuery, pcc, {}), /not answered yet/);
    await assert.rejects(s.run(controller.ringDoctorAlarm, otherPcc, {}), /another PCC/);
    const rung = await s.run(controller.ringDoctorAlarm, pcc, { note: 'Parent is calling again' });
    assert.equal(rung.advice.alarms.length, 1);
    assert.ok(s.emitted.some((e) => e.room === 'advice:doctors' && e.event === 'advice:alarm'), "the doctor's alarm rings");
    await assert.rejects(s.run(controller.ringDoctorAlarm, pcc, {}), /less than a minute/);
    // The doctor's alarm list.
    const findSaved = AdviceRequest.find;
    AdviceRequest.find = () => ({ populate: () => ({ sort: () => ({ limit: () => ({ lean: async () => [{ ...s.entry().toObject(), patient: { _id: s.patient._id, patientName: 'Aarav', patientCode: 'A-1' } }] }) }) }) });
    try {
      const alarms = await s.run(controller.doctorAdviceAlarms, doctor);
      assert.deepEqual(alarms.alarms.map((a) => [a.patientName, a.rings, a.lastAlarmBy]), [['Aarav', 1, 'Aditi']]);
    } finally { AdviceRequest.find = findSaved; }

    const answered = await s.run(controller.respondToAdviceRequest, doctor, { advice: 'Give the night dose at 9 pm' });
    assert.equal(answered.advice.progress, 'to_send');
    assert.ok(s.emitted.some((e) => e.room === `enquiry:user:${pcc._id}` && e.event === 'advice:changed'), 'the PCC sees the answer at once');
    await assert.rejects(s.run(controller.ringDoctorAlarm, pcc, {}), /already answered/);
    await assert.rejects(s.run(controller.resolveQuery, pcc, {}), /Send the doctor's answer/);
    await assert.rejects(s.run(controller.markSentToPatient, pcc, { via: 'pigeon' }), /how the answer was sent/);

    // Sending asks for no follow-up time any more (a time sent by an old page is not kept either).
    const sent = await s.run(controller.markSentToPatient, pcc, { via: 'whatsapp', note: 'Sent the voice note too', followUpAt: new Date(Date.now() + 86400000).toISOString() });
    assert.equal(sent.advice.progress, 'sent');
    assert.equal(sent.advice.sentViaLabel, 'WhatsApp');
    assert.equal(s.entry().nextFollowUpAt, null);
    assert.equal(sent.advice.resolvedAt, null);
    assert.equal(controller.addQueryFollowUp, undefined, 'the follow-up written on the query itself is gone');
    await assert.rejects(s.run(controller.markSentToPatient, pcc, { via: 'call' }), /Already marked as sent/);
    await assert.rejects(s.run(controller.resolveQuery, otherPcc, {}), /another PCC/);
    // No follow-up is needed to close it.
    const v = await s.run(controller.resolveQuery, pcc, { note: 'Sleeping well now' });
    assert.equal(v.advice.progress, 'solved');
    assert.deepEqual([v.advice.resolvedByName, v.advice.resolvedNote], ['Aditi', 'Sleeping well now']);
    await assert.rejects(s.run(controller.resolveQuery, pcc, {}), /already solved/);

    const steps = v.advice.timeline.map((t) => t.action);
    assert.deepEqual(steps, ['Query raised', "Rang the doctor's alarm", 'Doctor answered', 'Sent to the patient', 'Query solved']);
    assert.ok(v.advice.timeline.every((t) => t.at instanceof Date && t.byName), 'each step has its time and who did it');
    assert.ok(s.patient.activityLog.some((a) => /Patient query solved/.test(a.action)), "the patient's activity log has it");
  } finally { s.undo(); }
});

test('sent and closed in one step when no follow-up is needed', async () => {
  const s = setup();
  try {
    await s.run(controller.createAdviceRequest, pcc, { query: 'Can the syrup be given with milk?', stage: 1 }, { patientId: 'p' });
    await s.run(controller.respondToAdviceRequest, doctor, { advice: 'Yes, with warm milk' });
    const done = await s.run(controller.markSentToPatient, pcc, { via: 'call', note: 'Told the mother', solve: true });
    assert.equal(done.advice.progress, 'solved');
    assert.deepEqual([done.advice.sentViaLabel, done.advice.sentToPatientByName, done.advice.resolvedByName], ['On call', 'Aditi', 'Aditi']);
    assert.deepEqual(done.advice.timeline.slice(-2).map((t) => [t.action, t.details]), [['Sent to the patient', 'On call - Told the mother'], ['Query solved', 'Closed with the answer: no follow-up needed']]);
    assert.ok(s.patient.activityLog.some((a) => /sent to the patient and the query solved/.test(a.action)));
    // A form sends "false" as text: that is not a close.
    const t = setup();
    try {
      await t.run(controller.createAdviceRequest, pcc, { query: 'Another', stage: 1 }, { patientId: 'p' });
      await t.run(controller.respondToAdviceRequest, doctor, { advice: 'Fine' });
      assert.equal((await t.run(controller.markSentToPatient, pcc, { via: 'call', solve: 'false' })).advice.progress, 'sent');
    } finally { t.undo(); }
  } finally { s.undo(); }
});

test('a Query Follow-up still to do keeps the query under follow-up: it is closed only after that call', async () => {
  const s = setup();
  try {
    await s.run(controller.createAdviceRequest, pcc, { query: 'Rash on the arm', stage: 1 }, { patientId: 'p' });
    await s.run(controller.respondToAdviceRequest, doctor, { advice: 'Apply coconut oil' });
    let rows = [aFollowUp(s.entry()._id)];
    await withFollowUpsInDb(() => rows, async () => {
      // Made before the answer was sent: sending is still the next step, and it cannot be closed with the sending.
      await assert.rejects(s.run(controller.markSentToPatient, pcc, { via: 'call', solve: true }), /query follow-up QF-01 first/);
      assert.equal(s.entry().sentToPatientAt, null, 'nothing was saved by the refused close');
      const sent = await s.run(controller.markSentToPatient, pcc, { via: 'call' });
      assert.equal(sent.advice.progress, 'follow_up');
      assert.deepEqual(sent.advice.queryFollowUps.map((q) => [q.code, q.status]), [['QF-01', 'pending']]);
      await assert.rejects(s.run(controller.resolveQuery, pcc, {}), /Complete or close its query follow-up QF-01 first/);
      // The PCC's open work: this one is in the Care Schedule (its QF), not in the query list.
      const findSaved = AdviceRequest.find;
      AdviceRequest.find = () => { const q = { select: () => q, populate: () => q, lean: async () => [{ ...s.entry().toObject(), patient: { _id: s.patient._id, patientName: 'Aarav', patientCode: 'A-1' } }] }; return q; };
      try {
        assert.deepEqual(await controller.pccQueryWork(pcc), []);
        // The call is done: the query waits to be closed (or for another follow-up).
        const doneAt = new Date();
        rows = [aFollowUp(s.entry()._id, { status: 'completed', completedAt: doneAt, confirmation: { label: 'Yes', note: 'Rash is gone' } })];
        assert.deepEqual((await controller.pccQueryWork(pcc)).map((w) => [w.patientName, w.what]), [['Aarav', 'Sent to the patient - mark it solved or make a query follow-up']]);
      } finally { AdviceRequest.find = findSaved; }
      const solved = await s.run(controller.resolveQuery, pcc, {});
      assert.equal(solved.advice.progress, 'solved');
      assert.deepEqual(solved.advice.queryFollowUps.map((q) => [q.code, q.status, q.result, Boolean(q.doneAt)]), [['QF-01', 'completed', 'Yes', true]]);
    });
  } finally { s.undo(); }
});

test("the PCC's open query work: answers to send and sent queries not closed yet", async () => {
  const sentAt = new Date('2026-12-26T10:00:00Z');
  const answeredAt = new Date('2026-12-27T09:00:00Z');
  const patient = { _id: new mongoose.Types.ObjectId(), patientName: 'Aarav', patientCode: 'A-1' };
  const findSaved = AdviceRequest.find;
  let asked = null;
  AdviceRequest.find = (filter) => { asked = filter; const q = { select: () => q, populate: () => q, lean: async () => [
    { _id: new mongoose.Types.ObjectId(), patient, stage: 1, query: 'To send', adviceGivenAt: answeredAt, sentToPatientAt: null },
    { _id: new mongoose.Types.ObjectId(), patient, stage: 2, query: 'Sent', adviceGivenAt: answeredAt, sentToPatientAt: sentAt },
  ] }; return q; };
  try {
    const work = await controller.pccQueryWork(pcc);
    assert.deepEqual(work.map((w) => [w.query, w.what, w.due]), [['To send', 'Doctor answered - send it to the patient', answeredAt], ['Sent', 'Sent to the patient - mark it solved or make a query follow-up', sentAt]]);
    assert.deepEqual([String(asked.requestedBy), asked.resolvedAt, asked.status], [String(pcc._id), null, 'advice_given']);
    await controller.pccQueryWork({ _id: new mongoose.Types.ObjectId(), name: 'Admin', role: 'admin' });
    assert.equal(asked.requestedBy, undefined, "the admin sees everyone's");
  } finally { AdviceRequest.find = findSaved; }
});

test('a query sent before 2026-12-27 (with a follow-up time): it stands at "sent", without that follow-up', async () => {
  const s = setup();
  try {
    await s.run(controller.createAdviceRequest, pcc, { query: 'Old one', stage: 1 }, { patientId: 'p' });
    await s.run(controller.respondToAdviceRequest, doctor, { advice: 'Old answer' });
    // As the old page saved it: sent, the follow-up time on the query and at the end of the step.
    const e = s.entry();
    Object.assign(e, { sentToPatientAt: new Date(), sentToPatientByName: 'Aditi', sentVia: 'whatsapp', sentNote: 'Voice note', nextFollowUpAt: new Date(Date.now() + 86400000) });
    e.timeline.push({ at: new Date(), action: 'Sent to the patient', details: 'WhatsApp - Voice note · follow-up 28 Dec, 02:31 pm', byName: 'Aditi', byRole: 'assistant_doctor' });
    const stored = e.timeline.at(-1).details;
    const closed = await s.run(controller.resolveQuery, pcc, {});
    assert.equal(closed.advice.progress, 'solved', 'closed straight from "Sent to patient"');
    assert.deepEqual(closed.advice.timeline.slice(-2).map((t) => [t.action, t.details]), [['Sent to the patient', 'WhatsApp - Voice note'], ['Query solved', '']]);
    assert.equal(e.timeline.at(-2).details, stored, 'what is saved is not changed');
    assert.equal(e.nextFollowUpAt, null);
  } finally { s.undo(); }
});

test('asked the doctor again: the earlier answer and its sending stay in the rounds', async () => {
  const s = setup();
  try {
    await s.run(controller.createAdviceRequest, pcc, { query: 'Rash on the arm', stage: 1 }, { patientId: 'p' });
    await s.run(controller.respondToAdviceRequest, doctor, { advice: 'Apply coconut oil' });
    await s.run(controller.markSentToPatient, pcc, { via: 'call' });
    // A follow-up written on the query itself (before 2026-12-27) is history: it is shown, and moves with its answer.
    s.entry().followUps.push({ outcome: 'not_satisfied', note: 'Rash is spreading', byName: 'Aditi', byRole: 'assistant_doctor' });
    s.entry().nextFollowUpAt = new Date(Date.now() + 3600 * 1000);
    const again = await s.run(controller.askDoctorAgain, pcc, { query: 'Rash spreading after oil - what next?', isUrgent: true });
    assert.equal(again.advice.progress, 'with_doctor');
    assert.equal(again.advice.isUrgent, true);
    assert.equal(again.advice.advice, '');
    assert.deepEqual(again.advice.rounds.map((r) => [r.query, r.advice, r.sentViaLabel, r.followUps.map((f) => f.outcomeLabel)]), [['Rash on the arm', 'Apply coconut oil', 'On call', ['Patient not satisfied']]]);
    assert.deepEqual([again.advice.followUps, s.entry().nextFollowUpAt], [[], null]);
    assert.equal(again.advice.timeline.at(-1).action, 'Asked the doctor again (emergency)');
  } finally { s.undo(); }
});

// ---- Photos sent with a question ----
const fs = require('fs');
const os = require('os');
const path = require('path');
// A photo as multer hands it over. `real`: a file that is really on the disk (to see whether it is removed).
const photo = (name, { real = false } = {}) => {
  const filename = `${Date.now()}-${Math.round(Math.random() * 1e9)}-${name}`;
  const filePath = path.join(os.tmpdir(), filename);
  if (real) fs.writeFileSync(filePath, 'x');
  return { filename, path: filePath, originalname: name, mimetype: 'image/jpeg', size: 1234 };
};

test('photos sent with a query reach the doctor with it, and a form\'s "false" is not an emergency', async () => {
  const s = setup();
  try {
    const files = [photo('rash.jpg'), photo('report.jpg')];
    // A form sends every value as text.
    const raised = await s.run(controller.createAdviceRequest, pcc, { query: 'Rash on the arm, photo attached', stage: '1', isUrgent: 'false' }, { patientId: 'p' }, files);
    assert.equal(raised.status, 201);
    assert.equal(raised.advice.isUrgent, false);
    assert.deepEqual(raised.advice.queryImages.map((i) => [i.url, i.fileName, i.byName]), files.map((f) => [`/uploads/advice-images/${f.filename}`, f.originalname, 'Aditi']));
    assert.ok(raised.advice.queryImages.every((i) => i.id), 'each photo has an id (to take it off while editing)');
    assert.match(raised.advice.timeline[0].details, /Rash on the arm, photo attached\n\[2 images attached\]/);
    assert.match(s.patient.activityLog.at(-1).details, /\[2 images attached\]/);
    // What the doctor's list shows is the same record.
    assert.equal(s.entry().queryImages.length, 2);

    const urgent = setup();
    try {
      const again = await urgent.run(controller.createAdviceRequest, pcc, { query: 'High fever', stage: '1', isUrgent: 'true' }, { patientId: 'p' }, [photo('thermometer.jpg')]);
      assert.equal(again.advice.isUrgent, true);
      assert.equal(again.advice.timeline[0].action, 'Query raised (emergency)');
      assert.match(again.advice.timeline[0].details, /\[1 image attached\]/);
    } finally { urgent.undo(); }
  } finally { s.undo(); }
});

test('a query without photos works as before', async () => {
  const s = setup();
  try {
    const raised = await s.run(controller.createAdviceRequest, pcc, { query: 'Plain question', stage: 1, isUrgent: true }, { patientId: 'p' });
    assert.deepEqual(raised.advice.queryImages, []);
    assert.equal(raised.advice.isUrgent, true);
    assert.equal(raised.advice.timeline[0].details, 'Plain question');
  } finally { s.undo(); }
});

test('editing a query: photos can be taken off and added, never more than ten', async () => {
  const s = setup();
  const folder = path.join(__dirname, '../../uploads/advice-images');
  fs.mkdirSync(folder, { recursive: true });
  const stored = `test-${Date.now()}-${Math.round(Math.random() * 1e9)}.jpg`;
  fs.writeFileSync(path.join(folder, stored), 'x');
  try {
    const first = { ...photo('one.jpg'), filename: stored };
    const raised = await s.run(controller.createAdviceRequest, pcc, { query: 'See the photos', stage: 1 }, { patientId: 'p' }, [first, photo('two.jpg')]);
    const [one, two] = raised.advice.queryImages;
    // The first photo is taken off and a new one added, in one save.
    const edited = await s.run(controller.updateAdviceRequest, pcc, { query: 'See the new photo', removeImages: JSON.stringify([one.id]) }, { id: 'x' }, [photo('three.jpg')]);
    assert.deepEqual(edited.advice.queryImages.map((i) => i.fileName), ['two.jpg', 'three.jpg']);
    assert.equal(edited.advice.queryImages[0].id, two.id, 'a kept photo keeps its id');
    assert.equal(fs.existsSync(path.join(folder, stored)), false, 'the photo taken off is deleted from the disk');
    assert.match(edited.advice.timeline.at(-1).details, /See the new photo\n\[1 image added, 1 image removed\]/);
    // Text only: the photos stay.
    const text = await s.run(controller.updateAdviceRequest, pcc, { query: 'Only the words changed', isUrgent: true });
    assert.equal(text.advice.queryImages.length, 2);
    assert.equal(text.advice.isUrgent, true);
    assert.equal(text.advice.timeline.at(-1).details, 'Only the words changed');
    // Two saved + eight new = ten: allowed. Then the eleventh is refused, and it does not stay on the disk.
    const full = await s.run(controller.updateAdviceRequest, pcc, { query: 'Only the words changed' }, { id: 'x' }, [3, 4, 5, 6, 7, 8, 9, 10].map((n) => photo(`p${n}.jpg`)));
    assert.equal(full.advice.queryImages.length, 10);
    const extra = [photo('eleventh.jpg', { real: true })];
    const refused = await s.run(controller.updateAdviceRequest, pcc, { query: 'Too many' }, { id: 'x' }, extra);
    assert.equal(refused.status, 400);
    assert.match(refused.message, /up to 10 images/);
    assert.ok(extra.every((f) => !fs.existsSync(f.path)), 'refused photos are removed');
    assert.equal(s.entry().queryImages.length, 10);
    assert.equal(s.entry().query, 'Only the words changed');
  } finally { s.undo(); fs.rmSync(path.join(folder, stored), { force: true }); }
});

test('asked again: the earlier photos stay with the earlier question, the new ones go with the new question', async () => {
  const s = setup();
  try {
    await s.run(controller.createAdviceRequest, pcc, { query: 'Rash on the arm', stage: 1 }, { patientId: 'p' }, [photo('day1.jpg')]);
    await s.run(controller.respondToAdviceRequest, doctor, { advice: 'Apply coconut oil' });
    const again = await s.run(controller.askDoctorAgain, pcc, { query: 'It spread, see today\'s photos', isUrgent: 'true' }, { id: 'x' }, [photo('day3-a.jpg'), photo('day3-b.jpg')]);
    assert.equal(again.advice.isUrgent, true);
    assert.deepEqual(again.advice.queryImages.map((i) => i.fileName), ['day3-a.jpg', 'day3-b.jpg']);
    assert.deepEqual(again.advice.rounds.map((r) => [r.query, r.queryImages.map((i) => i.fileName)]), [['Rash on the arm', ['day1.jpg']]]);
    assert.match(again.advice.timeline.at(-1).details, /\[2 images attached\]/);
    // Asked once more with no photo: the question has none, the rounds keep theirs.
    await s.run(controller.respondToAdviceRequest, doctor, { advice: 'Bring the child in' });
    const third = await s.run(controller.askDoctorAgain, pcc, { query: 'When can they come?' });
    assert.deepEqual(third.advice.queryImages, []);
    assert.deepEqual(third.advice.rounds.map((r) => r.queryImages.length), [1, 2]);
  } finally { s.undo(); }
});

test('a refused query does not leave its photos on the disk', async () => {
  const s = setup();
  try {
    // No phase: refused.
    const noPhase = [photo('x.jpg', { real: true })];
    const refused = await s.run(controller.createAdviceRequest, pcc, { query: 'No phase' }, { patientId: 'p' }, noPhase);
    assert.equal(refused.status, 400);
    assert.equal(fs.existsSync(noPhase[0].path), false);
    // Another PCC's patient: refused.
    const notMine = [photo('y.jpg', { real: true })];
    const other = await s.run(controller.createAdviceRequest, otherPcc, { query: 'Not my patient', stage: 1 }, { patientId: 'p' }, notMine);
    assert.equal(other.status, 403);
    assert.equal(fs.existsSync(notMine[0].path), false);
    // Asking again before the doctor answered: an error is thrown, the photo still goes.
    await s.run(controller.createAdviceRequest, pcc, { query: 'First', stage: 1 }, { patientId: 'p' });
    const early = [photo('z.jpg', { real: true })];
    await assert.rejects(s.run(controller.askDoctorAgain, pcc, { query: 'Again' }, { id: 'x' }, early), /not answered the current question/);
    assert.equal(fs.existsSync(early[0].path), false);
    // A query that is accepted keeps its photo.
    const good = [photo('ok.jpg', { real: true })];
    try {
      const ok = await s.run(controller.createAdviceRequest, pcc, { query: 'Good one', stage: 1 }, { patientId: 'p' }, good);
      assert.equal(ok.status, 201);
      assert.equal(fs.existsSync(good[0].path), true);
    } finally { fs.rmSync(good[0].path, { force: true }); }
  } finally { s.undo(); }
});
