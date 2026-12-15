const mongoose = require('mongoose');
const StockItem = require('../models/StockItem');
const StockTransaction = require('../models/StockTransaction');
const { asyncHandler } = require('../middleware/errorHandler');
const { ROLES } = require('../constants/roles');
const { bottleUsageFrom, withBottles } = require('../utils/bottleUsage');
const { stockCodeQuery, stockCodes, codeKey, codeFrom, uniqueCode } = require('../utils/stockCodes');
// A code already used: exactly (by any item, deleted ones too: their ledger keeps it), or in another spelling by an
// item still in Stocks ("MEDHYA SIRUP" is MEDHYA-SIRUP: spaces, dashes and capitals make no new code).
const assertCodeFree = async (code, exceptId = null) => {
  const other = exceptId ? { _id: { $ne: exceptId } } : {};
  if (await StockItem.exists({ $or: [{ code }, { codeAliases: code }], ...other })) fail(`Code ${code} already exists`, 409);
  if (await StockItem.exists({ ...stockCodeQuery([code]), deletedAt: null, ...other })) fail(`Code ${code} is already in Stocks written another way (spaces, dashes and capitals do not make a new code)`, 409);
};
const { hasFormula, formulaSplit } = require('../utils/stockFormula');

const STOCK_ROLES = [ROLES.ADMIN, ROLES.DOCTOR, ROLES.MEDICINE_DEPARTMENT];
// The formula of a medicine (what it is made of): the doctor and the Medicine Department set and remove it.
const FORMULA_ROLES = [ROLES.ADMIN, ROLES.DOCTOR, ROLES.MEDICINE_DEPARTMENT];
const KINDS = ['medicine', 'component', 'packing'];
const fail = (message, statusCode = 400) => { throw Object.assign(new Error(message), { statusCode }); };
const clean = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const qtyOf = (value, label = 'quantity') => {
  const n = Number(String(value ?? '').replace(/,/g, '').trim());
  if (!Number.isFinite(n) || n < 0) fail(`Enter a valid ${label}`);
  return Math.round(n * 1000) / 1000;
};
const iso = (v) => (v ? new Date(v).toISOString() : null);

// The formula with its components by name and what is in stock of each; `byId`: Stocks items by id.
const formulaView = (i, byId) => {
  if (!hasFormula(i)) return null;
  const per = Number(i.formula.per);
  const ingredients = i.formula.ingredients.map((g) => {
    const c = byId?.get(String(g.item));
    return { id: String(g.item), code: c?.code || '', name: c?.name || '(not in Stocks)', unit: c?.unit || '', qty: Number(g.qty), available: c ? Number(c.currentStock || 0) : 0, missing: !c || Boolean(c.deletedAt) };
  });
  // How much of the medicine the components now in stock would make.
  const canMake = Math.floor(Math.min(...ingredients.map((g) => (g.missing ? 0 : (g.available / g.qty) * per))));
  return { per, version: Number(i.formula.version || 1), note: i.formula.note || '', updatedAt: iso(i.formula.updatedAt), updatedByName: i.formula.updatedByName || '', ingredients, canMake: Number.isFinite(canMake) ? canMake : 0 };
};

const formatItem = (item, byId = null) => {
  const i = item.toObject ? item.toObject() : item;
  const stock = Number(i.currentStock || 0);
  return {
    formula: formulaView(i, byId),
    id: String(i._id), code: i.code, codeAliases: i.codeAliases || [], name: i.name, nameHindi: i.nameHindi || '', kind: i.kind, unit: i.unit,
    // Batch and expiry are not used any more (taken out 2026-12-08): not entered, not shown. Old values stay in the record.
    currentStock: stock, minLevel: Number(i.minLevel || 0),
    gramsPerSpoon: i.gramsPerSpoon ?? null, dropsPerMl: i.dropsPerMl ?? null, notes: i.notes || '', isActive: i.isActive !== false,
    low: stock <= Number(i.minLevel || 0),
    updatedAt: iso(i.updatedAt),
  };
};
const formatTx = (t) => ({ id: String(t._id), itemId: String(t.item), code: t.code, type: t.type, quantity: t.quantity, delta: t.delta, before: t.before, after: t.after, refType: t.refType, jobId: t.job ? String(t.job) : '', ref: t.ref, note: t.note, via: t.via || '', byName: t.byName, byRole: t.byRole, at: iso(t.createdAt) });
const byIdOf = (items) => new Map(items.map((i) => [String(i._id), i]));
// The components of an item's formula, loaded (for one item's response).
const ingredientMap = async (item) => (hasFormula(item) ? byIdOf(await StockItem.find({ _id: { $in: item.formula.ingredients.map((g) => g.item) } })) : null);
// The medicines whose formula uses this item.
const formulasUsing = async (item) => {
  const filter = { 'formula.ingredients.item': item._id, deletedAt: null };
  return (await StockItem.exists(filter)) ? StockItem.find(filter).select('code name').lean() : [];
};

// Moves stock and writes the ledger row. `delta` is signed. Used by the stock page and by medicine jobs.
// `via`: on a component, the medicine it moved with by its formula.
const moveStock = async (item, { type, quantity, delta, user, refType = '', job = null, ref = '', batchNo = '', note = '', via = '' }) => {
  const before = Number(item.currentStock || 0);
  const after = Math.round((before + delta) * 1000) / 1000;
  if (after < 0) fail(`${item.name} (${item.code}): only ${before} ${item.unit} in stock, ${Math.abs(delta)} ${item.unit} needed`);
  item.currentStock = after;
  await item.save();
  return StockTransaction.create({ item: item._id, code: item.code, type, quantity, delta, before, after, refType, job, ref, batchNo, note, via, byName: user.name, byRole: user.role });
};

// @route GET /api/stocks
const listStocks = asyncHandler(async (req, res) => {
  // Every item that is not deleted: a formula may name a component that is switched off.
  const all = await StockItem.find({ deletedAt: null }).sort({ kind: 1, name: 1 });
  const items = req.query.all === 'true' ? all : all.filter((i) => i.isActive !== false);
  const byId = byIdOf(all);
  // Which medicines each component is part of.
  const usedIn = new Map();
  all.filter((m) => m.isActive !== false && hasFormula(m)).forEach((m) => m.formula.ingredients.forEach((g) => { const k = String(g.item); usedIn.set(k, [...(usedIn.get(k) || []), { id: String(m._id), code: m.code, name: m.name }]); }));
  // Bottles: how many each bottled medicine has used (prepared jobs) and how many its stock fills.
  const MedicineJob = require('../models/MedicineJob');
  const jobs = await MedicineJob.find({ 'stages.key': 'prepare' }).select('stages.key stages.doneAt formulation.lines').lean();
  res.json({ success: true, items: withBottles(items.map((i) => ({ ...formatItem(i, byId), usedIn: usedIn.get(String(i._id)) || [] })), bottleUsageFrom(jobs)), canEditFormula: FORMULA_ROLES.includes(req.user.role), units: { medicine: StockItem.unitsFor('medicine'), component: StockItem.unitsFor('component'), packing: StockItem.unitsFor('packing') } });
});

// @route POST /api/stocks
const createStock = asyncHandler(async (req, res) => {
  const b = req.body || {};
  if (!clean(b.name)) fail('Enter the item name');
  // The code may be left empty (asked 2026-12-10): it is then made from the name ("मेध्य घृत (GH-NM-0)" -> GH-NM-0),
  // with -2, -3 ... when that code is already used by any item, deleted ones too.
  let code = clean(b.code, 40).toUpperCase();
  if (!code) {
    const all = await StockItem.find({}).select('code codeAliases').lean();
    code = uniqueCode(codeFrom(clean(b.name) || clean(b.nameHindi)), new Set(all.flatMap(stockCodes).map(codeKey)));
  }
  const kind = KINDS.includes(b.kind) ? b.kind : 'medicine';
  if (!StockItem.unitsFor(kind).includes(b.unit)) fail(StockItem.COMPONENT_UNITS.includes(b.unit) ? `A ${kind === 'packing' ? 'packing item' : 'medicine'} is kept in ${StockItem.unitsFor(kind).join(', ')}` : 'Select the unit');
  await assertCodeFree(code);
  const item = await StockItem.create({
    code, name: clean(b.name), nameHindi: clean(b.nameHindi), kind, unit: b.unit,
    currentStock: 0, minLevel: qtyOf(b.minLevel || 0, 'minimum level'),
    gramsPerSpoon: b.gramsPerSpoon ? qtyOf(b.gramsPerSpoon, 'grams per spoon') : null, dropsPerMl: b.dropsPerMl ? qtyOf(b.dropsPerMl, 'drops per ml') : null, notes: clean(b.notes, 1000),
  });
  const opening = qtyOf(b.openingStock || 0, 'opening stock');
  if (opening > 0) await moveStock(item, { type: 'add', quantity: opening, delta: opening, user: req.user, refType: 'count', note: 'Opening stock' });
  res.status(201).json({ success: true, item: formatItem(item) });
});

// @route PATCH /api/stocks/:id   (details only; quantities move through transactions)
const updateStock = asyncHandler(async (req, res) => {
  const item = await StockItem.findById(req.params.id);
  if (!item) fail('Stock item not found', 404);
  const b = req.body || {};
  if (b.code !== undefined) {
    // An empty code keeps the item's code.
    const code = clean(b.code, 40).toUpperCase() || item.code;
    if (code !== item.code) {
      await assertCodeFree(code, item._id);
      item.codeAliases = [...new Set([...(item.codeAliases || []), item.code])].filter((alias) => alias !== code);
      item.code = code;
    }
  }
  const was = { kind: item.kind, unit: item.unit };
  if (b.unit !== undefined) {
    if (!StockItem.COMPONENT_UNITS.includes(b.unit)) fail('Select the unit');
    item.unit = b.unit;
  }
  if (b.name !== undefined) { if (!clean(b.name)) fail('Enter the item name'); item.name = clean(b.name); }
  if (b.nameHindi !== undefined) item.nameHindi = clean(b.nameHindi);
  if (b.kind !== undefined && KINDS.includes(b.kind)) item.kind = b.kind;
  if (!StockItem.unitsFor(item.kind).includes(item.unit)) fail(`A ${item.kind === 'packing' ? 'packing item' : 'medicine'} is kept in ${StockItem.unitsFor(item.kind).join(', ')}: change the unit too`);
  // A formula belongs to a medicine and counts its components in their own unit: neither side changes under it.
  if (item.kind !== was.kind && was.kind === 'medicine' && hasFormula({ ...item.toObject(), kind: 'medicine' })) fail(`${item.code} has a formula: remove the formula first (Combined Formulation tab)`);
  if (item.kind !== was.kind || item.unit !== was.unit) {
    const users = was.kind === 'component' ? await formulasUsing(item) : [];
    if (users.length) fail(`${item.code} is in the formula of ${users.map((m) => m.code).join(', ')}: its kind and unit cannot change while it is used there`);
  }
  if (b.minLevel !== undefined) item.minLevel = qtyOf(b.minLevel, 'minimum level');
  if (b.gramsPerSpoon !== undefined) item.gramsPerSpoon = b.gramsPerSpoon === '' || b.gramsPerSpoon === null ? null : qtyOf(b.gramsPerSpoon, 'grams per spoon');
  if (b.dropsPerMl !== undefined) item.dropsPerMl = b.dropsPerMl === '' || b.dropsPerMl === null ? null : qtyOf(b.dropsPerMl, 'drops per ml');
  if (b.notes !== undefined) item.notes = clean(b.notes, 1000);
  if (b.isActive !== undefined) item.isActive = b.isActive === true || b.isActive === 'true';
  await item.save();
  res.json({ success: true, item: formatItem(item, await ingredientMap(item)) });
});

// @route POST /api/stocks/:id/transactions   body: { type: add|return|consume|adjust, quantity, note, withComponents }
// add = stock received; return = unused material back from a job; consume = stock reduced (used / damaged, a note is
// needed); adjust = physical count correction (quantity is the counted stock).
// A medicine with a formula takes its components with it on add / return / consume (each by the formula, each with its
// own ledger row) unless withComponents is false. A count correction changes that one item only.
const addStockTransaction = asyncHandler(async (req, res) => {
  const item = await StockItem.findById(req.params.id);
  if (!item) fail('Stock item not found', 404);
  const b = req.body || {};
  const quantity = qtyOf(b.quantity);
  if (!['add', 'adjust', 'return', 'consume'].includes(b.type)) fail('Select what this entry is');
  if (b.type !== 'adjust' && quantity <= 0) fail('Enter the quantity');
  if (b.type === 'adjust' && !clean(b.note)) fail('Write why the stock is being corrected');
  if (b.type === 'consume' && !clean(b.note)) fail('Write why the stock is being reduced');
  const sign = b.type === 'consume' ? -1 : 1;
  const delta = b.type === 'adjust' ? Math.round((quantity - Number(item.currentStock || 0)) * 1000) / 1000 : sign * quantity;
  const withComponents = b.type !== 'adjust' && hasFormula(item) && b.withComponents !== false && b.withComponents !== 'false';
  const parts = withComponents ? formulaSplit(item, quantity, await ingredientMap(item)) : [];
  // Nothing moves unless everything can.
  if (sign < 0) {
    if (quantity > Number(item.currentStock || 0)) fail(`${item.name} (${item.code}): only ${item.currentStock} ${item.unit} in stock`);
    const short = parts.filter((p) => p.quantity > Number(p.component.currentStock || 0));
    if (short.length) fail(`Components short: ${short.map((p) => `${p.component.code} needs ${p.quantity} ${p.component.unit}, has ${p.component.currentStock}`).join('; ')}. Nothing was changed`);
  }
  const refType = b.type === 'add' ? 'purchase' : 'count';
  const tx = await moveStock(item, { type: b.type, quantity, delta, user: req.user, refType, note: clean(b.note, 500) });
  const via = `${item.code} ${quantity} ${item.unit}`;
  for (const p of parts) {
    // eslint-disable-next-line no-await-in-loop
    await moveStock(p.component, { type: b.type, quantity: p.quantity, delta: sign * p.quantity, user: req.user, refType, note: clean(b.note, 500), via });
  }
  res.status(201).json({ success: true, item: formatItem(item, await ingredientMap(item)), transaction: formatTx(tx), components: parts.map((p) => ({ code: p.component.code, name: p.component.name, unit: p.component.unit, quantity: p.quantity, currentStock: p.component.currentStock })) });
});

// @route PUT /api/stocks/:id/formula   body: { per, ingredients: [{ id, qty }], note }   Doctor / Admin
// What `per` units of this medicine are made of. Saved as a new version; the earlier one stays in the history. Sheets
// already made keep the formula they were made with until they are saved again before preparation.
const setFormula = asyncHandler(async (req, res) => {
  const item = await StockItem.findById(req.params.id);
  if (!item || item.deletedAt) fail('Stock item not found', 404);
  if (item.kind !== 'medicine') fail('Only a medicine has a formula. A component or packing item is drawn as it is.');
  const b = req.body || {};
  const per = qtyOf(b.per, 'quantity the formula is for');
  if (!(per > 0)) fail(`Enter how much ${item.name} the formula is for (for example 100 ${item.unit})`);
  const rows = Array.isArray(b.ingredients) ? b.ingredients : [];
  if (!rows.length) fail('Add at least one component');
  if (rows.length > 40) fail('A formula has up to 40 components');
  const ids = rows.map((r) => String(r?.id || ''));
  if (ids.some((id) => !mongoose.Types.ObjectId.isValid(id))) fail('Select every component from the Components list');
  if (new Set(ids).size !== ids.length) fail('A component is repeated: keep one row for it');
  const found = byIdOf(await StockItem.find({ _id: { $in: ids }, deletedAt: null }));
  const ingredients = rows.map((r) => {
    const c = found.get(String(r.id));
    if (!c) fail('A component of this formula is not in Stocks any more: pick it again');
    if (c.kind !== 'component') fail(`${c.code} is not a component: change its kind to Component first, then add it here`);
    const qty = qtyOf(r.qty, `${c.name} quantity`);
    if (!(qty > 0)) fail(`Enter the quantity of ${c.name} (above 0)`);
    return { item: c._id, qty };
  });
  const before = hasFormula(item) ? item.formula.toObject() : null;
  const same = before && Number(before.per) === per && before.ingredients.length === ingredients.length && before.ingredients.every((g, n) => String(g.item) === String(ingredients[n].item) && Number(g.qty) === ingredients[n].qty);
  if (same) fail('Nothing was changed');
  if (before) item.formulaHistory.push({ ...before, replacedAt: new Date(), replacedByName: req.user.name });
  const lastVersion = Math.max(0, Number(before?.version || 0), ...(item.formulaHistory || []).map((h) => Number(h.version || 0)));
  item.formula = { per, ingredients, version: lastVersion + 1, note: clean(b.note, 500), updatedAt: new Date(), updatedByName: req.user.name };
  item.markModified('formulaHistory');
  await item.save();
  res.json({ success: true, item: formatItem(item, found), message: `Formula of ${item.code} saved (v${item.formula.version})` });
});

// @route DELETE /api/stocks/:id/formula   Doctor / Admin. The medicine is drawn as one item again; the formula stays in the history.
const removeFormula = asyncHandler(async (req, res) => {
  const item = await StockItem.findById(req.params.id);
  if (!item || item.deletedAt) fail('Stock item not found', 404);
  if (!hasFormula(item)) fail('This medicine has no formula');
  item.formulaHistory.push({ ...item.formula.toObject(), replacedAt: new Date(), replacedByName: req.user.name, removed: true });
  item.formula = null;
  item.markModified('formulaHistory');
  await item.save();
  res.json({ success: true, item: formatItem(item), message: `Formula of ${item.code} removed` });
});

// @route GET /api/stocks/ledger?item=&job=&limit=
const listLedger = asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.item) { if (!mongoose.Types.ObjectId.isValid(String(req.query.item))) fail('Invalid item'); filter.item = req.query.item; }
  if (req.query.job) { if (!mongoose.Types.ObjectId.isValid(String(req.query.job))) fail('Invalid job'); filter.job = req.query.job; }
  // The ledger of one tab of the Stocks page: components, medicines or packing material.
  if (!filter.item && KINDS.includes(req.query.kind)) filter.item = { $in: await StockItem.find({ kind: req.query.kind }).distinct('_id') };
  const limit = Math.min(parseInt(req.query.limit, 10) || 200, 1000);
  const rows = await StockTransaction.find(filter).sort({ createdAt: -1 }).limit(limit).lean();
  res.json({ success: true, rows: rows.map(formatTx) });
});

// @route DELETE /api/stocks/:id   Admin / Manager / Doctor / Medicine Department. The item leaves the Stocks list and the formulation pickers;
// it is kept with its ledger (nothing is erased), so the jobs and records that used it still read it.
const STOCK_DELETE_ROLES = [ROLES.ADMIN, ROLES.DOCTOR, ROLES.MEDICINE_DEPARTMENT];
const deleteStock = asyncHandler(async (req, res) => {
  const item = await StockItem.findById(req.params.id);
  if (!item || item.deletedAt) fail('Stock item not found', 404);
  const users = await formulasUsing(item);
  if (users.length) fail(`${item.code} is in the formula of ${users.map((m) => m.code).join(', ')}: take it out of the formula first`, 409);
  Object.assign(item, { isActive: false, deletedAt: new Date(), deletedByName: req.user.name });
  await item.save();
  res.json({ success: true, id: String(item._id), message: `${item.code} deleted from Stocks` });
});

module.exports = { STOCK_DELETE_ROLES, deleteStock, STOCK_ROLES, FORMULA_ROLES, listStocks, createStock, updateStock, addStockTransaction, setFormula, removeFormula, listLedger, moveStock, formatItem };
