const express = require('express');
const { STOCK_DELETE_ROLES, deleteStock, STOCK_ROLES, FORMULA_ROLES, listStocks, createStock, updateStock, addStockTransaction, setFormula, removeFormula, listLedger } = require('../controllers/stockController');
const { protect, authorize } = require('../middleware/auth');

const router = express.Router();
router.use(protect, authorize(...STOCK_ROLES));
router.get('/', listStocks);
router.get('/ledger', listLedger);
router.post('/', createStock);
router.patch('/:id', updateStock);
router.delete('/:id', authorize(...STOCK_DELETE_ROLES), deleteStock);
router.post('/:id/transactions', addStockTransaction);
router.put('/:id/formula', authorize(...FORMULA_ROLES), setFormula);
router.delete('/:id/formula', authorize(...FORMULA_ROLES), removeFormula);

module.exports = router;
