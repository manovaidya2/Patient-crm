const MedicineJob = require('../models/MedicineJob');
const PurchaseOrder = require('../models/PurchaseOrder');
const DeletedRecord = require('../models/DeletedRecord');

// Match the PO itself even when a revert has cleared its request pointer.
const linkedJobFilter = (po) => ({ patient: po.patient, phase: po.phase, $or: [
  { purchaseOrder: po._id },
  ...(po.medicineRequestId ? [{ requestId: po.medicineRequestId, purchaseOrder: null }] : []),
] });

async function removeJob(job, user) {
  const { moveStock } = require('../controllers/stockController');
  const StockItem = require('../models/StockItem');
  for (const line of job.consumption || []) {
    if (!line.txId || !(Number(line.actual) > 0)) continue;
    // Back to the item in use for that code, in any spelling (not to a deleted one of the same code).
    const item = await require('./stockCodes').findStockItem(StockItem, line.code);
    if (!item) throw new Error(`Cannot return stock ${line.code} for deleted PO`);
    await moveStock(item, { type: 'return', quantity: line.actual, delta: Number(line.actual), user, refType: 'job', job: job._id, ref: job.poNumber || job.requestId, note: 'Purchase order deleted: return drawn stock', via: line.formulaOf ? `${line.for} (formula of ${line.formulaOf})` : '' });
    line.actual = null; line.txId = null;
    job.markModified('consumption');
    await job.save();
  }
  await MedicineJob.deleteOne({ _id: job._id });
  require('./readCache').evictReadCache('medicine-jobs-list|');
}

// Repair only jobs whose PO has an explicit deletion archive and no longer exists.
// Never infer deletion from a missing PO on a legacy request.
async function cleanupDeletedPoJobs() {
  const records = await DeletedRecord.find({ kind: 'purchase_order' }).lean();
  let removed = 0;
  for (const record of records) {
    const po = record.data?.purchaseOrder;
    if (!po?._id || await PurchaseOrder.exists({ _id: po._id })) continue;
    const jobs = await MedicineJob.find(linkedJobFilter(po));
    for (const job of jobs) {
      await DeletedRecord.create({ kind: 'medicine_job', refId: String(job._id), patient: job.patient, phase: job.phase, label: job.poNumber, reason: 'Cleanup of job left behind by deleted purchase order', deletedByName: record.deletedByName, deletedByRole: 'admin', data: { medicineJob: job.toObject(), purchaseOrderId: String(po._id) } });
      await removeJob(job, { name: record.deletedByName || 'Admin', role: 'admin' });
      removed += 1;
    }
  }
  return removed;
}

module.exports = { linkedJobFilter, removeJob, cleanupDeletedPoJobs };
