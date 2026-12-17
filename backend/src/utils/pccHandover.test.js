const { test, mock, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const Patient = require('../models/Patient');
const CareSession = require('../models/CareSession');
const User = require('../models/User');
const { handOverPatient } = require('./pccHandover');
const { updatePatient } = require('../controllers/patientController');

afterEach(() => mock.restoreAll());

const id = () => new mongoose.Types.ObjectId();
const oldPcc = { _id: id(), name: 'Sakshi' };
const newPcc = { _id: id(), name: 'Ram' };
const third = { _id: id(), name: 'Aditi' };

// A patient of Sakshi: phase 1 explained already, phase 2 not yet; and Care Schedule sessions in every state.
const setup = () => {
  const patient = new Patient({
    patientName: 'Test child', patientCode: 'MV-1', category: 'autism_adhd', number: '9810000001', assignedDoctor: oldPcc._id, currentStage: 2,
    stages: [
      { number: 1, transit: { explanationDoctor: oldPcc._id, explanationCompletedAt: new Date('2026-11-01') } },
      { number: 2, transit: { explanationDoctor: oldPcc._id, explanationAckAt: new Date('2026-12-10'), explanationAckByName: 'Sakshi' } },
    ],
  });
  patient.save = async () => patient;
  const session = (fields) => { const s = new CareSession({ patient: patient._id, patientName: 'Test child', phase: 2, kind: 'followup', seq: 1, code: 'FU-01', day: 20, targetDate: '2026-12-20', owner: oldPcc._id, ownerName: 'Sakshi', assignee: oldPcc._id, assigneeName: 'Sakshi', ...fields }); s.save = async () => s; return s; };
  const sessions = {
    open: session({ code: 'FU-01' }),
    scheduled: session({ code: 'FU-02', status: 'scheduled' }),
    coverByThird: session({ code: 'FU-03', assignee: third._id, assigneeName: 'Aditi', cover: { reason: 'Leave', fromName: 'Sakshi' } }),
    coverByNew: session({ code: 'FU-04', assignee: newPcc._id, assigneeName: 'Ram', cover: { reason: 'Leave', fromName: 'Sakshi' } }),
    done: session({ code: 'FCF-01', status: 'completed', completedByName: 'Sakshi' }),
    missed: session({ code: 'FCF-02', status: 'missed' }),
  };
  mock.method(CareSession, 'find', async () => Object.values(sessions));
  return { patient, sessions };
};

test('a new PCC gets the open sessions and the explanation not given yet; what was done keeps its PCC', async () => {
  const { patient, sessions } = setup();
  patient.assignedDoctor = newPcc._id;
  const moved = await handOverPatient({ patient, from: oldPcc, to: newPcc, user: { name: 'Admin' } });
  assert.deepEqual(moved, { sessions: 4, explanations: 1 });
  const who = (s) => [String(s.owner), String(s.assignee)];
  assert.deepEqual(who(sessions.open), [String(newPcc._id), String(newPcc._id)]);
  assert.deepEqual(who(sessions.scheduled), [String(newPcc._id), String(newPcc._id)]);
  // A cover by a third PCC stays with them (only the case owner changes); a cover by the new PCC ends.
  assert.deepEqual(who(sessions.coverByThird), [String(newPcc._id), String(third._id)]);
  assert.ok(sessions.coverByThird.cover);
  assert.deepEqual(who(sessions.coverByNew), [String(newPcc._id), String(newPcc._id)]);
  assert.equal(sessions.coverByNew.cover, undefined);
  assert.equal(sessions.open.ownerName, 'Ram');
  assert.equal(sessions.open.log.at(-1).text, 'PCC changed from Sakshi to Ram by Admin');
  // Done and missed sessions keep Sakshi.
  assert.deepEqual(who(sessions.done), [String(oldPcc._id), String(oldPcc._id)]);
  assert.deepEqual(who(sessions.missed), [String(oldPcc._id), String(oldPcc._id)]);
  assert.equal(sessions.done.log.length, 0);
  // Phase 1 was explained by Sakshi: it stays hers. Phase 2 goes to Ram, who acknowledges it again.
  assert.equal(String(patient.stages[0].transit.explanationDoctor), String(oldPcc._id));
  assert.equal(String(patient.stages[1].transit.explanationDoctor), String(newPcc._id));
  assert.equal(patient.stages[1].transit.explanationAckAt, null);
});

const call = async (user, patient, body) => {
  mock.method(Patient, 'findById', async () => patient);
  mock.method(User, 'findOne', async (filter) => [oldPcc, newPcc, third].find((u) => String(u._id) === String(filter._id)) || null);
  mock.method(User, 'findById', () => ({ select: () => ({ lean: async () => oldPcc }) }));
  patient.populate = async () => patient;
  let status = 200; let out;
  await updatePatient({ user, params: { id: String(patient._id) }, body }, { status(code) { status = code; return this; }, json(value) { out = value; } }, (error) => { throw error; });
  return { status, out };
};

test('from the patient page: a PCC gives any approved patient to another PCC, and the open work goes with them', async () => {
  const { patient, sessions } = setup();
  // Aditi (a PCC) is not this patient's PCC, and still gives the patient to Ram.
  const done = await call({ _id: third._id, name: 'Aditi', role: 'assistant_doctor' }, patient, { assignedDoctor: String(newPcc._id) });
  assert.equal(done.status, 200);
  assert.equal(String(patient.assignedDoctor), String(newPcc._id));
  assert.equal(String(sessions.open.owner), String(newPcc._id));
  const log = patient.activityLog.at(-1);
  assert.equal(log.action, 'PCC assigned');
  assert.equal(log.details, 'From Sakshi to Ram · moved to them: 4 open Care Schedule sessions, 1 medicine explanation');
  // A PCC cannot leave the patient without one, nor change anything else of a patient not theirs.
  const empty = await call({ _id: third._id, name: 'Aditi', role: 'assistant_doctor' }, patient, { assignedDoctor: '' });
  assert.equal(empty.status, 400);
  const other = await call({ _id: third._id, name: 'Aditi', role: 'assistant_doctor' }, patient, { assignedDoctor: String(third._id), patientName: 'X' });
  assert.equal(other.status, 403);
  // A pending patient (not approved yet) stays closed to a PCC.
  const pending = setup().patient;
  pending.approvalStatus = 'pending';
  const closed = await call({ _id: third._id, name: 'Aditi', role: 'assistant_doctor' }, pending, { assignedDoctor: String(newPcc._id) });
  assert.equal(closed.status, 403);
  // Roles outside the list still cannot.
  const counselor = await call({ _id: id(), name: 'PC', role: 'post_counselor' }, setup().patient, { assignedDoctor: String(newPcc._id) });
  assert.equal(counselor.status, 403);
});
