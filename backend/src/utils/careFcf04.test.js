const { test, mock, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const C = require('./careSchedule');
const CareSession = require('../models/CareSession');
const Patient = require('../models/Patient');
const { planFcf04, addMissingFcf04 } = require('./careFcf04');

afterEach(() => mock.restoreAll());

// A phase scheduled with the old rule (no nasya / oil: FCF-04 left out, FCF-05 ... took its day). Start Mon 2026-12-21.
const part = { startDate: '2026-12-21', offsetDays: 0, days: 30, requestId: 'req-1' };
const oldWeek = () => C.itemsForPart({ ...part, skip: ['FCF-04'] }).filter((i) => i.kind === 'foundation')
  .map((i) => ({ code: i.code, kind: i.kind, seq: i.seq, targetDate: i.targetDate, status: 'pending', reschedules: [], callAt: null, log: [] }));
const fullDay = (code) => C.itemsForPart(part).find((i) => i.code === code).targetDate;

test('the week still ahead: FCF-04 gets its day 4 and the open later sessions go back to their own day', () => {
  const sessions = oldWeek();
  assert.deepEqual(sessions.map((s) => `${s.code} ${s.targetDate}`), ['FCF-01 2026-12-21', 'FCF-02 2026-12-22', 'FCF-03 2026-12-24', 'FCF-05 2026-12-25', 'FCF-06 2026-12-26', 'FCF-07 2026-12-27']);
  // FCF-06 has a call time with the parent already: it stays.
  sessions.find((s) => s.code === 'FCF-06').callAt = new Date('2026-12-26T06:00:00Z');
  const plan = planFcf04({ part, sessions, today: '2026-12-18' });
  assert.equal(plan.ahead, true);
  assert.equal(plan.item.targetDate, fullDay('FCF-04'));
  assert.equal(plan.item.targetDate, '2026-12-25');
  assert.deepEqual(plan.moves.map((m) => `${m.session.code} ${m.session.targetDate} -> ${m.to}`), ['FCF-05 2026-12-25 -> 2026-12-26', 'FCF-07 2026-12-27 -> 2026-12-28']);
});

test('the week gone: FCF-04 is due today (Thursday when today is a Wednesday); nothing else moves', () => {
  const sessions = oldWeek();
  sessions.forEach((s) => { s.status = 'completed'; });
  const plan = planFcf04({ part, sessions, today: '2027-01-08' });
  assert.deepEqual([plan.ahead, plan.item.targetDate, plan.moves.length], [false, '2027-01-08', 0]);
  assert.equal(planFcf04({ part, sessions, today: '2027-01-06' }).item.targetDate, '2027-01-07', 'Wednesday -> Thursday');
});

test('nothing to do: FCF-04 already there (in any state), no foundation week, or a later supply', () => {
  const sessions = oldWeek();
  assert.equal(planFcf04({ part, sessions: [...sessions, { code: 'FCF-04', kind: 'foundation', status: 'cancelled' }], today: '2026-12-18' }), null);
  assert.equal(planFcf04({ part, sessions: sessions.filter((s) => s.kind !== 'foundation'), today: '2026-12-18' }), null);
  assert.equal(planFcf04({ part: { ...part, offsetDays: 30 }, sessions, today: '2026-12-18' }), null);
});

test('the run: report only writes nothing; --apply adds FCF-04 with the PCC of the phase and moves the later sessions', async () => {
  const patient = new mongoose.Types.ObjectId();
  const owner = new mongoose.Types.ObjectId();
  const make = () => oldWeek().map((s) => { const d = new CareSession({ ...s, patient, phase: 1, day: s.seq, owner, ownerName: 'Sakshi', assignee: owner, assigneeName: 'Sakshi' }); d.save = async () => d; return d; });
  let sessions = make();
  const created = [];
  mock.method(CareSession, 'find', (filter) => (filter.kind === 'foundation' ? { select: () => ({ lean: async () => sessions.map((s) => ({ patient: s.patient, phase: s.phase })) }) } : Promise.resolve(sessions)));
  mock.method(CareSession, 'create', async (doc) => { created.push(doc); return doc; });
  mock.method(Patient, 'find', () => ({ select: () => ({ lean: async () => [{ _id: patient, patientName: 'Test child', patientCode: 'MV-1', isActive: true, stages: [{ number: 1, carePlan: { parts: [part] } }] }] }) }));
  const now = new Date('2026-12-18T06:00:00Z');
  const report = await addMissingFcf04({ now });
  assert.deepEqual([report.added, report.moved, created.length], [1, 3, 0]);
  assert.equal(sessions.find((s) => s.code === 'FCF-05').targetDate, '2026-12-25', 'report only: nothing moved');
  const done = await addMissingFcf04({ apply: true, now });
  assert.equal(done.added, 1);
  assert.deepEqual([created[0].code, created[0].targetDate, created[0].ownerName, created[0].supplyKey], ['FCF-04', '2026-12-25', 'Sakshi', 'req-1']);
  assert.deepEqual(sessions.filter((s) => s.seq > 4).map((s) => `${s.code} ${s.targetDate}`), ['FCF-05 2026-12-26', 'FCF-06 2026-12-27', 'FCF-07 2026-12-28']);
  // An inactive patient is left out.
  sessions = make();
  mock.restoreAll();
  mock.method(CareSession, 'find', (filter) => (filter.kind === 'foundation' ? { select: () => ({ lean: async () => [{ patient, phase: 1 }] }) } : Promise.resolve(sessions)));
  mock.method(Patient, 'find', () => ({ select: () => ({ lean: async () => [{ _id: patient, patientName: 'Test child', isActive: false, stages: [{ number: 1, carePlan: { parts: [part] } }] }] }) }));
  const inactive = await addMissingFcf04({ apply: true, now });
  assert.deepEqual([inactive.added, inactive.skippedInactive], [0, 1]);
  // --ahead-only: a phase whose week has gone is left out.
  mock.restoreAll();
  mock.method(CareSession, 'find', (filter) => (filter.kind === 'foundation' ? { select: () => ({ lean: async () => [{ patient, phase: 1 }] }) } : Promise.resolve(sessions)));
  mock.method(Patient, 'find', () => ({ select: () => ({ lean: async () => [{ _id: patient, patientName: 'Test child', isActive: true, stages: [{ number: 1, carePlan: { parts: [part] } }] }] }) }));
  const gone = await addMissingFcf04({ aheadOnly: true, now: new Date('2027-01-08T06:00:00Z') });
  assert.deepEqual([gone.added, gone.skippedGone], [0, 1]);
  const ahead = await addMissingFcf04({ aheadOnly: true, now });
  assert.deepEqual([ahead.added, ahead.skippedGone], [1, 0]);
});
