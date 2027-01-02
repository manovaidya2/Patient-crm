const express = require('express');
const { STOCK_DELETE_ROLES, deleteStock, STOCK_ROLES, FORMULATION_CREATE_ROLES, FORMULATION_MAKE_ROLES, createFormulation, editFormulation, makeFormulation, listStocks, createStock, updateStock, addStockTransaction, listLedger } = require('../controllers/stockController');
const { protect, authorize } = require('../middleware/auth');

const router = express.Router();
router.use(protect, authorize(...STOCK_ROLES));
router.get('/', listStocks);
router.get('/ledger', listLedger);
router.post('/', createStock);
// Combined Formulation: the doctor makes and edits a formulation; the Medicine Department only makes more of one.
// (The old medicine formula, PUT / DELETE /:id/formula, was retired on 2026-12-17.)
router.post('/formulations', authorize(...FORMULATION_CREATE_ROLES), createFormulation);
router.put('/:id/formulation', authorize(...FORMULATION_CREATE_ROLES), editFormulation);
router.post('/:id/make', authorize(...FORMULATION_MAKE_ROLES), makeFormulation);
router.patch('/:id', updateStock);
router.delete('/:id', authorize(...STOCK_DELETE_ROLES), deleteStock);
router.post('/:id/transactions', addStockTransaction);

module.exports = router;
