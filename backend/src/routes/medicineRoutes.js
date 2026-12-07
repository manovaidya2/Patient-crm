const express = require('express');
const { listMedicineRequests, updateMedicineRequestStatus, deleteMedicineRequest } = require('../controllers/patientController');
const {
  listInventory,
  createInventoryItem,
  updateInventoryItem,
  deleteInventoryItem,
  addEntry,
  addCategory,
  addPackSize,
  removePackSize,
  listLedger,
  decideTransaction,
  getItemHistory,
  raisePurchaseRequest,
} = require('../controllers/medicineInventoryController');
const { protect, authorize } = require('../middleware/auth');
const { ROLES } = require('../constants/roles');
const { uploadMedicineImage } = require('../middleware/fileUploads');

const router = express.Router();

router.use(protect, authorize(ROLES.ADMIN, ROLES.DOCTOR, ROLES.MEDICINE_DEPARTMENT));

router.get('/inventory', authorize(ROLES.ADMIN), listInventory);
router.post('/inventory', authorize(ROLES.ADMIN), createInventoryItem);
router.post('/inventory/entry', authorize(ROLES.ADMIN), addEntry);
router.post('/inventory/categories', authorize(ROLES.ADMIN), addCategory);
router.post('/inventory/pack-sizes', authorize(ROLES.ADMIN), addPackSize);
router.delete('/inventory/pack-sizes', authorize(ROLES.ADMIN), removePackSize);
router.get('/inventory/ledger', authorize(ROLES.ADMIN), listLedger);
router.post('/inventory/ledger/:itemId/:txnId/decision', authorize(ROLES.ADMIN), decideTransaction);
router.get('/inventory/:id/history', authorize(ROLES.ADMIN), getItemHistory);
router.post('/inventory/:id/purchase-request', authorize(ROLES.ADMIN), raisePurchaseRequest);
router.patch('/inventory/:id', authorize(ROLES.ADMIN), updateInventoryItem);
router.delete('/inventory/:id', authorize(ROLES.ADMIN), deleteInventoryItem);

router.get('/requests', listMedicineRequests);
router.patch('/requests/:patientId/stages/:number', uploadMedicineImage.array('medicineImage', 10), updateMedicineRequestStatus);
router.delete('/requests/:patientId/stages/:number', deleteMedicineRequest);

module.exports = router;
