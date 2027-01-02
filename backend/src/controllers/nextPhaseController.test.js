// "Ready for Next Phase" with the database mocked: who may act, the call details, readiness and the booking into
// Reception's Appointment Management.
const { test, mock, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const Patient = require('../models/Patient');
const CareSession = require('../models/CareSession');
const NextPhasePlan = require('../models/NextPhasePlan');
const Management = require('../models/AppointmentManagementEntry');
const SalesSheetAudit = require('../models/SalesSheetAudit');
const C = require('../utils/careSchedule');
const N = require('../utils/nextPhase');
const c = require('./nextPhaseController');

afterEach(() => mock.restoreAll());
const id = () => new mongoose.Types.ObjectId();
const chain = (rows) => { const q = { select: () => q, sort: () => q, limit: () => q, lean: async () => rows }; return q; };
const pcc = { _id: id(), name: 'PCC Neha', role: 'assistant_doctor' };
const call = async (handler, req) => {
  let body = null; let status = 200; let error = null;
  const res = { status(code) { status = code; return this; }, json(data) { body = data; return this; } };
  await handler({ app: { get: () => null }, query: {}, body: {}, ...req }, res, (e) => { error = e; });
  return { body, status, error };
};
const setup = () => {
  const patient = { _id: id(), patientName: 'Aarav', patientCode: 'A-1', number: '9999999999', age: '5', category: 'autism_adhd', assignedDoctor: pcc._id, stages: [{ number: 1, carePlan: { parts: [{ startDate: '2026-11-01', days: 30 }] } }] };
  mock.method(Patient, 'findById', () => chain(patient));
  mock.method(CareSession, 'aggregate', async () => []);
  mock.method(NextPhasePlan, 'findOne', async () => null);
  mock.method(NextPhasePlan.prototype, 'save', async function save() { return this; });
  return { patient, params: { patientId: String(patient._id), phase: '1' } };
};

test("only the patient's PCC (or the Manager / Admin) works it; calls and readiness are kept with what was said", async () => {
  const { params } = setup();
  assert.equal((await call(c.addCall, { params, body: { outcome: 'connected', note: 'x' }, user: { _id: id(), name: 'Other', role: 'assistant_doctor' } })).error.statusCode, 403);
  assert.match((await call(c.addCall, { params, body: { outcome: 'x' }, user: pcc })).error.message, /what happened/);
  assert.match((await call(c.addCall, { params, body: { outcome: 'connected' }, user: pcc })).error.message, /what was talked about/);
  const talked = await call(c.addCall, { params, body: { outcome: 'connected', minutes: '6', note: 'Wants to continue' }, user: pcc });
  assert.equal(talked.error, null);
  assert.deepEqual([talked.body.row.calls[0].label, talked.body.row.calls[0].minutes, talked.body.row.end, talked.body.row.canAct], ['Picked up — talked', 6, '2026-12-01', true]);
  assert.equal((await call(c.addCall, { params, body: { outcome: 'busy' }, user: { _id: id(), name: 'Manager', role: 'manager' } })).error, null, 'the Manager too');
  assert.match((await call(c.setReadiness, { params, body: { status: 'later' }, user: pcc })).error.message, /Write the details/);
  const ready = await call(c.setReadiness, { params, body: { status: 'ready', note: '' }, user: pcc });
  assert.deepEqual([ready.body.row.readiness.status, ready.body.row.readiness.label], ['ready', 'Ready for next phase']);
});

test('booking puts an existing-patient appointment on that date in Appointment Management', async () => {
  const { params } = setup();
  const day = (() => { let d = C.addDays(C.dayOf(new Date()), 3); while (C.isOffDay(d)) d = C.addDays(d, 1); return d; })();
  let wed = C.addDays(C.dayOf(new Date()), 1); while (C.weekdayOf(wed) !== 3) wed = C.addDays(wed, 1);
  const made = [];
  const entryId = id();
  mock.method(Management, 'exists', async () => null);
  mock.method(Management, 'findOne', () => chain({ salesValues: { [N.FIELD.City]: 'Delhi' } }));
  mock.method(Management, 'create', async (doc) => { made.push(doc); return { _id: entryId, ...doc }; });
  mock.method(Management, 'find', () => chain([{ _id: entryId, appointmentDate: day, values: {}, registration: {} }]));
  mock.method(SalesSheetAudit, 'create', async () => ({}));
  assert.match((await call(c.bookAppointment, { params, body: { date: wed }, user: pcc })).error.message, /closed on Wednesday/);
  assert.match((await call(c.bookAppointment, { params, body: { date: '2020-01-01' }, user: pcc })).error.message, /past/);
  const booked = await call(c.bookAppointment, { params, body: { date: day, time: '10:30', mode: 'Clinic Visit', note: 'Father comes' }, user: pcc });
  assert.equal(booked.error, null);
  assert.equal(booked.status, 201);
  assert.equal(made[0].appointmentDate, day);
  assert.equal(made[0].salesValues[N.FIELD['Patient Type']], 'Existing');
  assert.equal(made[0].salesValues[N.FIELD['Old Patient ID']], 'A-1');
  assert.equal(made[0].salesValues[N.FIELD.City], 'Delhi');
  assert.equal(made[0].createdByName, pcc.name);
  const row = booked.body.row;
  assert.deepEqual([row.state, row.appointment.date, row.appointment.time, row.readiness.status], ['booked', day, '10:30', 'ready']);
});
