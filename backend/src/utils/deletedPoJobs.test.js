const { test, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const MedicineJob = require('../models/MedicineJob');
const PurchaseOrder = require('../models/PurchaseOrder');
const DeletedRecord = require('../models/DeletedRecord');
const { linkedJobFilter, cleanupDeletedPoJobs, removeJob } = require('./deletedPoJobs');
const { cached, resetReadCache } = require('./readCache');
afterEach(() => { mock.restoreAll(); resetReadCache(); });

test('direct PO link survives a removed request pointer; fallback cannot match another PO', () => {
  assert.deepEqual(linkedJobFilter({ _id: 'po', patient: 'patient', phase: 1 }), { patient: 'patient', phase: 1, $or: [{ purchaseOrder: 'po' }] });
  assert.deepEqual(linkedJobFilter({ _id: 'po', patient: 'patient', phase: 1, medicineRequestId: 'req' }).$or[1], { requestId: 'req', purchaseOrder: null });
});

test('cleanup archives and removes all leftover jobs only for explicitly deleted, absent POs', async () => {
  const archived = [], deleted = [], searched = [];
  mock.method(DeletedRecord, 'find', () => ({ lean: async () => [
    { data: { purchaseOrder: { _id: 'gone', patient: 'p', phase: 1 } } },
    { data: { purchaseOrder: { _id: 'restored', patient: 'p', phase: 1 } } },
    { data: {} },
  ] }));
  mock.method(PurchaseOrder, 'exists', async ({ _id }) => _id === 'restored');
  mock.method(MedicineJob, 'find', async filter => { searched.push(filter); return ['one', 'two'].map(_id => ({ _id, consumption: [], toObject() { return { _id }; } })); });
  mock.method(DeletedRecord, 'create', async data => archived.push(data));
  mock.method(MedicineJob, 'deleteOne', async ({ _id }) => deleted.push(_id));
  await cached('medicine-jobs-list|open|admin', async () => 'stale');
  assert.equal(await cleanupDeletedPoJobs(), 2);
  assert.deepEqual(deleted, ['one', 'two']);
  assert.equal(archived.length, 2);
  assert.equal(searched.length, 1);
  assert.equal(await cached('medicine-jobs-list|open|admin', async () => 'fresh'), 'fresh');
});

test('unreturned stock is restored before deletion; cleared consumption is not returned twice', async () => {
  const stock = require('../controllers/stockController');
  const StockItem = require('../models/StockItem');
  const actions = [];
  mock.method(StockItem, 'findOne', async () => ({ code: 'HERB' }));
  mock.method(stock, 'moveStock', async (item, data) => { actions.push('return'); assert.equal(data.delta, 12); });
  mock.method(MedicineJob, 'deleteOne', async () => actions.push('delete'));
  const job = { _id: 'job', consumption: [{ code: 'HERB', actual: 12, txId: 'tx' }], markModified() {}, async save() { actions.push('save'); } };
  await removeJob(job, { name: 'Admin', role: 'admin' });
  assert.deepEqual(actions, ['return', 'save', 'delete']);
  actions.length = 0;
  await removeJob(job, { name: 'Admin', role: 'admin' });
  assert.deepEqual(actions, ['delete']);
});
