const mongoose = require('mongoose');

// Medicines and packing material keep these units; a component (raw material) can also be kept in the wider list.
const STOCK_UNITS = ['ml', 'g', 'tablet', 'spoon', 'drop', 'piece'];
const COMPONENT_UNITS = [...STOCK_UNITS, 'kg', 'mg', 'litre', 'capsule', 'packet'];
const unitsFor = (kind) => (kind === 'component' || kind === 'formulation' ? COMPONENT_UNITS : STOCK_UNITS);

// What a formulation (Combined Formulation) is made of: `made` units of it take these components (each in its own
// unit). Set when the doctor makes it; "Make more" takes the components out of stock in the same proportion. The doctor
// can edit it (user, 2026-12-17); the earlier recipe stays in recipeHistory.
const recipeSchema = new mongoose.Schema(
  {
    made: { type: Number, required: true, min: 0.001 },
    // `per`: how many units of the formulation one unit of the component is (1 tablet = 0.5 g), told by the doctor when
    // the units do not convert by themselves (kg -> g does). Information only: stock always moves in the component's unit.
    ingredients: { type: [{ item: { type: mongoose.Schema.Types.ObjectId, ref: 'StockItem', required: true }, qty: { type: Number, required: true, min: 0.0001 }, per: { type: Number, default: null }, _id: false }], default: [] },
    note: { type: String, trim: true, default: '' },
    byName: { type: String, trim: true, default: '' },
    at: { type: Date, default: null },
    // True while nothing has happened to it since it was made (no use, no "Make more", no reduce): an edit then
    // corrects that making too (components back / out, stock set to the new amount).
    fresh: { type: Boolean, default: false },
    editedByName: { type: String, trim: true, default: '' },
    editedAt: { type: Date, default: null },
  },
  { _id: false }
);

// Combined Formulation: what `per` units of a medicine are made of (each quantity in the component's own unit).
// When the medicine is used or added, its components move with it by this formula.
const formulaSchema = new mongoose.Schema(
  {
    per: { type: Number, required: true, min: 0.001 },
    ingredients: { type: [{ item: { type: mongoose.Schema.Types.ObjectId, ref: 'StockItem', required: true }, qty: { type: Number, required: true, min: 0.0001 }, _id: false }], default: [] },
    version: { type: Number, default: 1 },
    note: { type: String, trim: true, default: '' },
    updatedAt: { type: Date, default: null },
    updatedByName: { type: String, trim: true, default: '' },
  },
  { _id: false }
);

// One medicine or packing material the Medicine Department draws from ("Stocks"). Separate from the older
// MedicineInventory module. The medicine job consumes from here automatically at preparation.
const stockItemSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, trim: true, uppercase: true, unique: true },
    codeAliases: { type: [String], default: [], index: true },
    name: { type: String, required: true, trim: true },
    nameHindi: { type: String, trim: true, default: '' },
    // formulation: made in Combined Formulation from components (see recipe).
    kind: { type: String, enum: ['medicine', 'component', 'packing', 'formulation'], default: 'medicine' },
    unit: { type: String, enum: COMPONENT_UNITS, required: true },
    currentStock: { type: Number, default: 0, min: 0 },
    minLevel: { type: Number, default: 0, min: 0 },
    batchNo: { type: String, trim: true, default: '' },
    expiryDate: { type: Date, default: null },
    // Conversions still pending validation in the SOP; when set, the job converts the formulation unit into this unit.
    gramsPerSpoon: { type: Number, default: null },
    dropsPerMl: { type: Number, default: null },
    notes: { type: String, trim: true, default: '' },
    // Only a medicine has one. Earlier versions stay in formulaHistory (nothing is erased).
    formula: { type: formulaSchema, default: null },
    formulaHistory: { type: [mongoose.Schema.Types.Mixed], default: [] },
    // Only a formulation has one.
    recipe: { type: recipeSchema, default: null },
    // A formulation's earlier recipes (with its name and unit then), one per edit. Nothing is erased.
    recipeHistory: { type: [mongoose.Schema.Types.Mixed], default: [] },
    isActive: { type: Boolean, default: true },
    // Deleted from the Stocks page: hidden, kept with its ledger (old jobs and records still name it).
    deletedAt: { type: Date, default: null },
    deletedByName: { type: String, trim: true, default: '' },
  },
  { timestamps: true }
);

// Plain reads of stock items take the record from memory when the database says it has not changed (utils/recordCache).
// Stock is always moved on a record read from the database itself (moveStock saves a loaded document).
stockItemSchema.plugin(require('../utils/recordCache').plugin);

module.exports = mongoose.model('StockItem', stockItemSchema);
module.exports.STOCK_UNITS = STOCK_UNITS;
module.exports.COMPONENT_UNITS = COMPONENT_UNITS;
module.exports.unitsFor = unitsFor;
