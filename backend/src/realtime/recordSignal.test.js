const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { recordSignal, RECORDS_ROOM, EVENT } = require('./recordSignal');
const { watchChanges, resetRecordCache } = require('../utils/recordCache');

// A stand-in for socket.io and for the timer: what was sent, to which room, and the wait that was asked.
const setup = () => {
  const sent = [];
  const timers = [];
  const io = { to: (room) => ({ emit: (event, payload) => sent.push({ room, event, payload }) }) };
  const signal = recordSignal(() => io, { waitMs: 400, setTimer: (fn, ms) => { timers.push({ fn, ms }); return {}; } });
  const fire = () => timers.splice(0).forEach((t) => t.fn());
  return { sent, timers, signal, fire };
};

test('changes are gathered for a moment and told together: the kind and the id, never the record', () => {
  const { sent, timers, signal, fire } = setup();
  signal('Patient', 'p1');
  signal('Patient', 'p1');
  signal('PurchaseOrder', 'po1');
  signal('CareSession', 's1');
  assert.equal(sent.length, 0, 'nothing is sent before the wait is over');
  assert.deepEqual(timers.map((t) => t.ms), [400], 'one wait for the whole run');
  fire();
  assert.deepEqual(sent, [{ room: RECORDS_ROOM, event: EVENT, payload: { items: [['patient', 'p1'], ['purchase-order', 'po1'], ['care-session', 's1']] } }]);
  // The next change starts a new wait and a new message.
  signal('AppointmentManagementEntry', 'a1');
  fire();
  assert.deepEqual(sent[1].payload, { items: [['appointment', 'a1']] });
});

test('a change that cannot be tied to one record, a model the pages do not know, and "changes may have been missed"', () => {
  const { sent, timers, signal, fire } = setup();
  signal('MedicineJob', null);
  signal('StockItem', 's9');
  signal('SomethingElse', 'x');
  fire();
  assert.deepEqual(sent[0].payload, { items: [['medicine-job'], ['stock-item', 's9']] });
  signal('SomethingElse', 'x');
  assert.equal(timers.length, 0, 'a model no page listens for sends nothing');
  signal('Patient', 'p1');
  signal(null, null);
  fire();
  assert.deepEqual(sent[1].payload, { all: true });
});

test('a bulk change is told as "anything may have changed", and a signal that cannot be sent breaks nothing', () => {
  const { sent, signal, fire } = setup();
  for (let n = 0; n < 201; n += 1) signal('Patient', `p${n}`);
  fire();
  assert.deepEqual(sent[0].payload, { all: true });
  const broken = recordSignal(() => { throw new Error('no io yet'); }, { setTimer: (fn) => { fn(); return {}; } });
  assert.doesNotThrow(() => broken('Patient', 'p1'));
  const none = recordSignal(() => null, { setTimer: (fn) => { fn(); return {}; } });
  assert.doesNotThrow(() => none('Patient', 'p1'));
});

test('the database\'s report of a change reaches the signal with the model and the id', async () => {
  resetRecordCache();
  const CareSession = require('../models/CareSession');
  const stream = new EventEmitter();
  stream.close = async () => {};
  let pipeline = null;
  const connection = { modelNames: () => ['CareSession'], model: () => CareSession, watch: (stages) => { pipeline = stages; return stream; } };
  const told = [];
  const logs = [];
  const stop = watchChanges(connection, { log: (line) => logs.push(line), onChange: (name, id) => told.push([name, id == null ? null : String(id)]) });
  assert.deepEqual(pipeline[1], { $project: { operationType: 1, ns: 1, documentKey: 1 } }, 'only which record changed is asked of the database, not the record');
  const coll = CareSession.collection.name;
  stream.emit('change', { operationType: 'update', ns: { coll }, documentKey: { _id: 'abc' } });
  stream.emit('change', { operationType: 'drop', ns: { coll } });
  stream.emit('change', { operationType: 'update', ns: { coll: 'not-a-cached-collection' }, documentKey: { _id: 'zzz' } });
  assert.deepEqual(told, [['CareSession', 'abc'], ['CareSession', null]]);
  // A page signal that throws never disturbs the cache's own listening.
  const stop2 = watchChanges(connection, { log: () => {}, onChange: () => { throw new Error('page signal failed'); } });
  assert.doesNotThrow(() => stream.emit('change', { operationType: 'update', ns: { coll }, documentKey: { _id: 'def' } }));
  stop(); stop2();
  await new Promise((resolve) => setImmediate(resolve));
});
