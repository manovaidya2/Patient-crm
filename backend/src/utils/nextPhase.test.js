const { test } = require('node:test');
const assert = require('node:assert/strict');
const N = require('./nextPhase');

test('a phase shows from 10 days before its medicine runs out, or once all its sessions are closed', () => {
  // 1 month from 1 Nov + 5 months from 1 Dec: the medicine runs till 30 Apr.
  const plan = { parts: [{ startDate: '2026-11-01', days: 30 }, { startDate: '2026-12-01', days: 150 }] };
  assert.equal(N.phaseEndOf(plan), '2027-04-30');
  assert.equal(N.dueFromOf('2027-04-30'), '2027-04-20');
  assert.equal(N.isDue({ end: '2027-04-30', today: '2027-04-19', total: 18, open: 3 }), false);
  assert.equal(N.isDue({ end: '2027-04-30', today: '2027-04-20', total: 18, open: 3 }), true);
  assert.equal(N.isDue({ end: '2027-04-30', today: '2027-05-15', total: 18, open: 0 }), true, 'after the end too');
  assert.equal(N.isDue({ end: '2027-04-30', today: '2027-01-10', total: 18, open: 0 }), true, 'every session closed early');
  assert.equal(N.isDue({ end: '', today: '2027-04-25' }), false);
  // Only 1 month given: it ends after 30 days.
  assert.equal(N.phaseEndOf({ parts: [{ startDate: '2026-11-01', days: 30 }] }), '2026-12-01');
});

test('the latest phase on the Care Schedule; a phase whose next one is bought has moved on', () => {
  const patient = { stages: [{ number: 1, carePlan: { parts: [{}] } }, { number: 2, carePlan: { parts: [{}] } }, { number: 3, purchaseOrder: '' }] };
  assert.equal(N.latestPlanPhase(patient).number, 2);
  assert.equal(N.movedOn(patient, 2), false);
  assert.equal(N.movedOn({ stages: [...patient.stages.slice(0, 2), { number: 3, purchaseOrder: 'PO-9' }] }, 2), true);
  assert.equal(N.stateOf({ readiness: { status: 'not_continuing' } }), 'closed');
  assert.equal(N.stateOf({ appointment: { entry: 'x' } }, { date: '2027-05-02' }), 'booked');
  assert.equal(N.stateOf({ appointment: { entry: 'x' } }, { removed: true }), 'due', 'removed at Reception: book again');
});

test('the booked appointment is an existing patient with their Patient ID, filled from the last appointment', () => {
  const { FIELD } = N;
  const previous = { [FIELD.City]: 'Delhi', [FIELD['Case Category']]: 'Autism', [FIELD['Status of confirmation']]: 'Confirmed', [FIELD['Patient Type']]: 'New' };
  const patient = { patientCode: 'A-171026-11', patientName: 'Aarav', age: '5', guardianName: 'Rashmi', number: '9999999999', category: 'autism_adhd', centerName: '' };
  const v = N.salesValuesFor({ patient, previous, time: '10:30', mode: 'Online', note: 'Father comes', byName: 'Neha', phase: 1 });
  assert.equal(v[FIELD['Patient Type']], 'Existing');
  assert.equal(v[FIELD['Old Patient ID']], 'A-171026-11');
  assert.equal(v[FIELD['Patient Name']], 'Aarav');
  assert.equal(v[FIELD.City], 'Delhi', 'kept from the last appointment');
  assert.equal(v[FIELD['Case Category']], 'Autism', 'the last appointment\'s case category is kept');
  assert.equal(v[FIELD['Lead Type']], 'B2C');
  assert.equal(v[FIELD.Mode], 'Online');
  assert.equal(v[FIELD['Appointment Time Told Them']], '10:30');
  assert.match(v[FIELD['Confirmation Notes']], /^Next phase \(after Phase 1\) booked by Neha: Father comes$/);
  assert.equal(v[FIELD['Status of confirmation']], undefined, 'the last call confirmation is not carried over');
  assert.equal(N.salesValuesFor({ patient: { ...patient, category: 'mental_health' }, phase: 2 })[FIELD['Case Category']], 'Mental Health');
});
