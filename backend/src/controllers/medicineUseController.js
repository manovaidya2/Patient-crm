const mongoose = require('mongoose');
const StockItem = require('../models/StockItem');
const StockTransaction = require('../models/StockTransaction');
const MedicineJob = require('../models/MedicineJob');
const MedicineUseCheck = require('../models/MedicineUseCheck');
const { asyncHandler } = require('../middleware/errorHandler');
const { ROLES, isAdminLike } = require('../constants/roles');
const { USE_TYPES, dayOf, validDay, rangeFor, checkState, buildSheet, historyRows } = require('../utils/medicineUse');

const USE_ROLES = [ROLES.ADMIN, ROLES.DOCTOR, ROLES.MEDICINE_DEPARTMENT];
const fail = (message, statusCode = 400) => { throw Object.assign(new Error(message), { statusCode }); };
const clean = (v, max = 500) => String(v ?? '').trim().slice(0, max);
// The Medicine Department verifies the day (the Manager covers it, the Admin can); the doctor re-verifies (or the Admin).
const canVerify = (user) => isAdminLike(user) || user.role === ROLES.MEDICINE_DEPARTMENT;
const canReverify = (user) => [ROLES.ADMIN, ROLES.DOCTOR].includes(user.role);

const useOf = (range, extra = {}) => StockTransaction.find({ createdAt: { $gte: range.start, $lt: range.end }, type: { $in: USE_TYPES }, ...extra })
  .select('item code type quantity before after refType job ref via note byName byRole createdAt').sort({ createdAt: 1 }).lean();

// @route GET /api/medicine-use?period=day|week|month&date=YYYY-MM-DD
// The Medicine Use sheet of a day (or a week / a month): one row per stock item, with the checks of every day in it.
const getSheet = asyncHandler(async (req, res) => {
  const today = dayOf(new Date());
  const range = rangeFor(req.query.period || 'day', req.query.date || today);
  const [txs, checks] = await Promise.all([useOf(range), MedicineUseCheck.find({ day: { $in: range.days } }).lean()]);
  const ids = [...new Set(txs.map((t) => String(t.item)))];
  const items = ids.length ? await StockItem.find({ _id: { $in: ids } }).select('code name kind unit currentStock').lean() : [];
  res.json({ success: true, sheet: buildSheet({ range, txs, items, checks, today }), canVerify: canVerify(req.user), canReverify: canReverify(req.user) });
});

// @route GET /api/medicine-use/history?item=<stock item id>&period=&date=
// Where one item went in the period: every entry with the patient whose medicine it was used for.
const getHistory = asyncHandler(async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(String(req.query.item || ''))) fail('Choose the item');
  const range = rangeFor(req.query.period || 'day', req.query.date || dayOf(new Date()));
  const [item, txs] = await Promise.all([StockItem.findById(req.query.item).select('code name kind unit currentStock').lean(), useOf(range, { item: req.query.item })]);
  if (!item) fail('Stock item not found', 404);
  const jobIds = [...new Set(txs.filter((t) => t.job).map((t) => String(t.job)))];
  const jobs = jobIds.length ? await MedicineJob.find({ _id: { $in: jobIds } }).select('patientName patientCode poNumber phase').lean() : [];
  res.json({ success: true, item: { id: String(item._id), code: item.code, name: item.name, kind: item.kind, unit: item.unit, inStock: Number(item.currentStock || 0) }, from: range.from, to: range.to, rows: historyRows(txs, jobs) });
});

// Records a check of one day and returns that day's state. `action`: verified (Medicine Department) or reverified (doctor).
const stamp = async (req, res, action) => {
  const { day } = req.params;
  const today = dayOf(new Date());
  if (!validDay(day)) fail('Enter a valid date');
  if (day > today) fail('A day that has not come yet cannot be checked');
  if (action === 'verified' ? !canVerify(req.user) : !canReverify(req.user)) fail(action === 'verified' ? 'The Medicine Department verifies the day' : 'The doctor re-verifies the day', 403);
  const range = rangeFor('day', day);
  const [txs, existing] = await Promise.all([useOf(range), MedicineUseCheck.findOne({ day })]);
  const state = checkState(existing, txs, { day, today });
  if (action === 'verified' && state.status !== 'pending' && state.status !== 'empty') fail('This day is already verified and nothing has changed since');
  if (action === 'reverified') {
    if (state.status === 'reverified') fail('This day is already re-verified and nothing has changed since');
    if (state.status !== 'verified') fail(state.verified ? 'Stock entries were made after the Medicine Department verified this day: it has to verify again first' : 'The Medicine Department has to verify this day first');
  }
  const check = existing || new MedicineUseCheck({ day });
  const mark = { at: new Date(), by: req.user._id || null, byName: req.user.name, byRole: req.user.role, note: clean(req.body?.note), entries: state.entries, items: state.items };
  check[action] = mark;
  check.log.push({ action, at: mark.at, byName: mark.byName, byRole: mark.byRole, note: mark.note, entries: mark.entries, items: mark.items });
  await check.save();
  res.json({ success: true, day: checkState(check.toObject(), txs, { day, today }), message: action === 'verified' ? `Use of ${day} verified` : `Use of ${day} re-verified` });
};

// @route POST /api/medicine-use/:day/verify     body: { note }   Medicine Department
const verifyDay = asyncHandler((req, res) => stamp(req, res, 'verified'));
// @route POST /api/medicine-use/:day/reverify   body: { note }   Doctor
const reverifyDay = asyncHandler((req, res) => stamp(req, res, 'reverified'));

module.exports = { USE_ROLES, getSheet, getHistory, verifyDay, reverifyDay };
