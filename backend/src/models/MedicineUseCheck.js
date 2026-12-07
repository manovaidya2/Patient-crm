const mongoose = require('mongoose');

// The daily check of the Medicine Use sheet (asked 2026-12-07). The sheet itself is never stored: it is read from the
// stock ledger every time. Only the two checks of a day are kept here: the Medicine Department verifies the day's use,
// then the doctor re-verifies it. One record per India day; every check ever made stays in `log`.
const stampSchema = new mongoose.Schema(
  {
    at: { type: Date, required: true },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    byName: { type: String, trim: true, default: '' },
    byRole: { type: String, trim: true, default: '' },
    note: { type: String, trim: true, default: '' },
    // What the sheet held when it was checked: a stock entry made later for that day shows the check as out of date.
    entries: { type: Number, default: 0 },
    items: { type: Number, default: 0 },
  },
  { _id: false }
);

const medicineUseCheckSchema = new mongoose.Schema(
  {
    day: { type: String, required: true, unique: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    verified: { type: stampSchema, default: undefined },
    reverified: { type: stampSchema, default: undefined },
    log: { type: [new mongoose.Schema({ action: { type: String, enum: ['verified', 'reverified'], required: true }, at: Date, byName: String, byRole: String, note: String, entries: Number, items: Number }, { _id: false })], default: [] },
  },
  { timestamps: true }
);

module.exports = mongoose.model('MedicineUseCheck', medicineUseCheckSchema);
