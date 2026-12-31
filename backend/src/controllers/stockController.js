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
const { hasFormula, formulaSplit, oldFormulas } = require('../utils/stockFormula');

const STOCK_ROLES = [ROLES.ADMIN, ROLES.DOCTOR, ROLES.MEDICINE_DEPARTMENT];
// The old formula of a medicine (retired 2026-12-17, see utils/stockFormula).
const FORMULA_ROLES = [ROLES.ADMIN, ROLES.DOCTOR, ROLES.MEDICINE_DEPARTMENT];
// Combined Formulation (user, 2026-12-17): only the doctor (and the admin, who has everything) makes, edits, reduces or
// deletes a formulation. The Medicine Department only makes more of one already made: its stock goes down by itself
// when it is used.
const FORMULATION_CREATE_ROLES = [ROLES.ADMIN, ROLES.DOCTOR];
const FORMULATION_MAKE_ROLES = [ROLES.ADMIN, ROLES.DOCTOR, ROLES.MEDICINE_DEPARTMENT];
const doctorOnly = (user, what) => { if (!FORMULATION_CREATE_ROLES.includes(user.role)) fail(`Only the doctor or the admin ${what} a formulation`, 403); };
// A formulation is made of what the Components tab lists: raw material and medicines.
const RECIPE_KINDS = ['component', 'medicine'];
const KINDS = ['medicine', 'component', 'packing'];
// The ledger of a tab: the Components tab holds the medicines too.
const LEDGER_KINDS = { component: ['component', 'medicine'], medicine: ['medicine'], packing: ['packing'], formulation: ['formulation'] };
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

const floor3 = (n) => Math.floor(n * 1000) / 1000;
// Units that convert by themselves (g, kg, mg; ml, litre).
const { unitFactor } = require('../utils/stockUnits');
// What components ([{ qty, per }]) come to in the formulation's unit; null when one of them cannot be counted in it.
const recipeTotal = (rows) => (rows.every((g) => Number(g.per) > 0) ? Math.round(rows.reduce((s, g) => s + Number(g.qty) * Number(g.per), 0) * 1000) / 1000 : null);
const addsUp = (total, made) => total !== null && Math.abs(total - Number(made)) <= 0.001;
const hasRecipe = (i) => Boolean(i && i.kind === 'formulation' && i.recipe && Number(i.recipe.made) > 0 && (i.recipe.ingredients || []).length);
// What a formulation was made of, with what is in stock of each component now and how much more of it they would make.
const recipeView = (i, byId) => {
  if (!hasRecipe(i)) return null;
  const made = Number(i.recipe.made);
  const ingredients = i.recipe.ingredients.map((g) => {
    const c = byId?.get(String(g.item));
    // `per`: one unit of the component in the formulation's unit (told by the doctor, `perSet`, or by the units).
    const told = Number(g.per) > 0 ? Number(g.per) : null;
    return { id: String(g.item), code: c?.code || '', name: c?.name || '(not in Stocks)', unit: c?.unit || '', qty: Number(g.qty), per: told ?? (c ? unitFactor(c.unit, i.unit) : null), perSet: Boolean(told), available: c ? Number(c.currentStock || 0) : 0, missing: !c || Boolean(c.deletedAt) };
  });
  const canMake = floor3(Math.min(...ingredients.map((g) => (g.missing ? 0 : (g.available / g.qty) * made))));
  // `total`: what the components come to in its unit; `addsUp`: exactly what the recipe makes (else no more is made).
  const total = ingredients.some((g) => g.missing) ? null : recipeTotal(ingredients);
  return {
    made, ingredients, total, addsUp: addsUp(total, made), note: i.recipe.note || '', byName: i.recipe.byName || '', at: iso(i.recipe.at), canMake: Number.isFinite(canMake) ? canMake : 0,
    // Nothing has happened since it was made: an edit corrects that making (see editFormulation).
    fresh: isFresh(i), editedByName: i.recipe.editedByName || '', editedAt: iso(i.recipe.editedAt),
  };
};
function isFresh(i) { return Boolean(i.recipe?.fresh) && Number(i.currentStock || 0) === Number(i.recipe.made); }
// How much of each component `amount` units of a formulation take (in the proportion it was first made).
const recipeSplit = (item, amount, byId) => item.recipe.ingredients.map((g) => ({ component: byId.get(String(g.item)) || null, id: String(g.item), quantity: Math.round((Number(amount) * Number(g.qty) / Number(item.recipe.made)) * 1000) / 1000 }));
// Refuses when a component is missing or short, naming each one; nothing has moved yet.
const assertEnough = (parts) => {
  const gone = parts.filter((p) => !p.component || p.component.deletedAt);
  if (gone.length) fail(`${gone.length === 1 ? 'A component of this formulation is' : `${gone.length} components of this formulation are`} not in Stocks any more, so it cannot be made again. Make a new formulation instead.`);
  const short = parts.filter((p) => p.quantity > Number(p.component.currentStock || 0));
  if (short.length) fail(`Not enough stock: ${short.map((p) => `${p.component.name} (${p.component.code}) needs ${p.quantity} ${p.component.unit}, only ${Number(p.component.currentStock || 0)} ${p.component.unit} in stock`).join('; ')}. Nothing was changed.`);
};

const formatItem = (item, byId = null) => {
  const i = item.toObject ? item.toObject() : item;
  const stock = Number(i.currentStock || 0);
  return {
    formula: formulaView(i, byId),
    recipe: recipeView(i, byId),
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
const ingredientMap = async (item) => {
  const ids = hasFormula(item) ? item.formula.ingredients.map((g) => g.item) : hasRecipe(item) ? item.recipe.ingredients.map((g) => g.item) : [];
  return ids.length ? byIdOf(await StockItem.find({ _id: { $in: ids } })) : null;
};
// The formulations made of this item (and, while the old way is on, the medicines whose formula uses it).
const formulasUsing = async (item) => {
  const filters = [{ 'recipe.ingredients.item': item._id, kind: 'formulation', deletedAt: null }];
  if (oldFormulas.on) filters.unshift({ 'formula.ingredients.item': item._id, deletedAt: null });
  const found = [];
  for (const filter of filters) {
    // eslint-disable-next-line no-await-in-loop
    if (await StockItem.exists(filter)) found.push(...await StockItem.find(filter).select('code name').lean());
  }
  return found;
};

// Moves stock and writes the ledger row. `delta` is signed. Used by the stock page and by medicine jobs.
// `via`: on a component, the medicine it moved with by its formula.
// `fresh`: on a formulation, only its making (or the correction of it) moved it; any other movement ends that.
const moveStock = async (item, { type, quantity, delta, user, refType = '', job = null, ref = '', batchNo = '', note = '', via = '', fresh = false }) => {
  const before = Number(item.currentStock || 0);
  const after = Math.round((before + delta) * 1000) / 1000;
  if (after < 0) fail(`${item.name} (${item.code}): only ${before} ${item.unit} in stock, ${Math.abs(delta)} ${item.unit} needed`);
  item.currentStock = after;
  if (item.recipe) item.recipe.fresh = Boolean(fresh);
  await item.save();
  return StockTransaction.create({ item: item._id, code: item.code, type, quantity, delta, before, after, refType, job, ref, batchNo, note, via, byName: user.name, byRole: user.role });
};

// @route GET /api/stocks
const listStocks = asyncHandler(async (req, res) => {
  // Every item that is not deleted: a formula may name a component that is switched off.
  // A plain read: the list only shows the items, it changes none (every stock change loads its own item to save).
  const all = await StockItem.find({ deletedAt: null }).sort({ kind: 1, name: 1 }).lean();
  const items = req.query.all === 'true' ? all : all.filter((i) => i.isActive !== false);
  const byId = byIdOf(all);
  // Which formulations each component is part of.
  const usedIn = new Map();
  const note = (m, list) => list.forEach((g) => { const k = String(g.item); usedIn.set(k, [...(usedIn.get(k) || []), { id: String(m._id), code: m.code, name: m.name }]); });
  all.filter((m) => m.isActive !== false).forEach((m) => { if (hasRecipe(m)) note(m, m.recipe.ingredients); else if (hasFormula(m)) note(m, m.formula.ingredients); });
  // Bottles: how many each bottled medicine has used (prepared jobs) and how many its stock fills.
  const MedicineJob = require('../models/MedicineJob');
  // Only what the count reads from each sheet line (not the whole sheet of every job).
  const jobs = await MedicineJob.find({ 'stages.key': 'prepare' }).select('stages.key stages.doneAt formulation.lines.packed formulation.lines.stockCode formulation.lines.bottles formulation.lines.name').lean();
  res.json({ success: true, items: withBottles(items.map((i) => ({ ...formatItem(i, byId), usedIn: usedIn.get(String(i._id)) || [] })), bottleUsageFrom(jobs)), canCreateFormulation: FORMULATION_CREATE_ROLES.includes(req.user.role), canMakeFormulation: FORMULATION_MAKE_ROLES.includes(req.user.role), units: { medicine: StockItem.unitsFor('medicine'), component: StockItem.unitsFor('component'), packing: StockItem.unitsFor('packing'), formulation: StockItem.unitsFor('formulation') } });
});

// @route POST /api/stocks
const createStock = asyncHandler(async (req, res) => {
  const b = req.body || {};
  if (b.kind === 'formulation') fail('A formulation is made in the Combined Formulation tab, with "Add formulation"');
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
  if (item.kind === 'formulation') doctorOnly(req.user, 'edits');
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
  // A formulation stays a formulation in the unit it was made in (its recipe counts in it); nothing becomes one here.
  if (b.kind !== undefined && b.kind !== item.kind && (item.kind === 'formulation' || b.kind === 'formulation')) fail(item.kind === 'formulation' ? 'A formulation stays a formulation' : 'A formulation is made in the Combined Formulation tab');
  if (item.kind === 'formulation' && b.unit !== undefined && b.unit !== item.unit) fail(`The unit of a formulation stays as it was made (${item.unit})`);
  if (b.unit !== undefined) {
    if (!StockItem.COMPONENT_UNITS.includes(b.unit)) fail('Select the unit');
    item.unit = b.unit;
  }
  if (b.name !== undefined) { if (!clean(b.name)) fail('Enter the item name'); item.name = clean(b.name); }
  if (b.nameHindi !== undefined) item.nameHindi = clean(b.nameHindi);
  if (b.kind !== undefined && KINDS.includes(b.kind) && item.kind !== 'formulation') item.kind = b.kind;
  if (!StockItem.unitsFor(item.kind).includes(item.unit)) fail(`A ${item.kind === 'packing' ? 'packing item' : 'medicine'} is kept in ${StockItem.unitsFor(item.kind).join(', ')}: change the unit too`);
  // A formula belongs to a medicine and counts its components in their own unit: neither side changes under it.
  if (item.kind !== was.kind && was.kind === 'medicine' && hasFormula({ ...item.toObject(), kind: 'medicine' })) fail(`${item.code} has a formula: remove the formula first (Combined Formulation tab)`);
  if (item.kind !== was.kind || item.unit !== was.unit) {
    const users = RECIPE_KINDS.includes(was.kind) ? await formulasUsing(item) : [];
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
  // More of a formulation is made, never received: "Make more" also takes its components out of stock.
  if (item.kind === 'formulation' && b.type === 'add') fail('A formulation is not received: use "Make more", which also takes its components out of stock');
  // Its stock goes down by itself when it is used; by hand only the doctor or the admin reduces or corrects it.
  if (item.kind === 'formulation') doctorOnly(req.user, 'reduces or corrects');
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

// Takes the components out of stock for `amount` of a formulation and adds it; each with its own ledger row.
// `fresh`: this is its first making, so an edit can still correct it.
const makeFrom = async (item, parts, amount, user, note, fresh = false) => {
  const via = `${item.name} (${item.code}) ${amount} ${item.unit}`;
  for (const p of parts) {
    if (!(p.quantity > 0)) continue;
    // eslint-disable-next-line no-await-in-loop
    await moveStock(p.component, { type: 'consume', quantity: p.quantity, delta: -p.quantity, user, refType: 'formulation', note: `Used to make ${item.name}`, via });
  }
  return moveStock(item, { type: 'add', quantity: amount, delta: amount, user, refType: 'formulation', note: note || 'Made', fresh });
};
// `delta`: what each component moved (minus: taken out of stock, plus: back in stock).
const componentView = (c, delta) => ({ code: c.code, name: c.name, unit: c.unit, quantity: Math.abs(delta), delta, currentStock: c.currentStock });
const madeView = (item, parts, tx, byId) => ({ success: true, item: formatItem(item, byId), transaction: formatTx(tx), components: parts.filter((p) => p.quantity > 0).map((p) => componentView(p.component, -p.quantity)) });

// Reads the Add / Edit formulation form: name, unit, amount and the components with their amounts.
// `self`: the formulation being edited (its own name is not a repeat).
const readRecipe = async (b, self = null) => {
  const name = clean(b.name);
  if (!name) fail('Enter the name of the formulation');
  if (!StockItem.unitsFor('formulation').includes(b.unit)) fail('Select the unit of the formulation');
  const amount = qtyOf(b.amount, 'amount made');
  if (!(amount > 0)) fail(`Enter how much ${name} was made`);
  const rows = Array.isArray(b.ingredients) ? b.ingredients : [];
  if (!rows.length) fail('Add at least one component');
  if (rows.length > 40) fail('A formulation has up to 40 components');
  const ids = rows.map((r) => String(r?.id || ''));
  if (ids.some((id) => !mongoose.Types.ObjectId.isValid(id))) fail('Select every component from the list');
  if (new Set(ids).size !== ids.length) fail('A component is repeated: keep one row for it');
  const same = (await StockItem.find({ kind: 'formulation', deletedAt: null }).select('name code').lean())
    .find((f) => String(f._id) !== String(self?._id) && String(f.name).trim().toLowerCase() === name.toLowerCase());
  if (same) fail(self ? `Another formulation is already called ${same.name}: give this one another name` : `${same.name} is already in Combined Formulation: use its "Make more" button to make more of it, or give this one another name`, 409);
  const found = byIdOf(await StockItem.find({ _id: { $in: ids }, deletedAt: null }));
  const ingredients = rows.map((r) => {
    const c = found.get(String(r.id));
    if (!c) fail('A component is not in Stocks any more: pick it again');
    if (!RECIPE_KINDS.includes(c.kind)) fail(`${c.name} (${c.code}) is not in the Components tab: only components go in a formulation`);
    const qty = qtyOf(r.qty, `${c.name} amount`);
    if (!(qty > 0)) fail(`Enter the amount of ${c.name} (above 0)`);
    // 1 tablet = ? g: needed where the units do not say it themselves (kg -> g does), so that the components add up.
    let per = null;
    if (unitFactor(c.unit, b.unit) === null) {
      per = Number(String(r.per ?? '').replace(/,/g, '').trim());
      if (!Number.isFinite(per) || !(per > 0)) fail(`Enter how many ${b.unit} one ${c.unit} of ${c.name} is: the components must add up to the ${amount} ${b.unit} made`);
      per = Math.round(per * 1e6) / 1e6;
    }
    return { item: c._id, qty, per };
  });
  // User, 2026-12-17: the components together are exactly what is made; more or less, it is not made.
  const total = recipeTotal(ingredients.map((g) => ({ qty: g.qty, per: g.per ?? unitFactor(found.get(String(g.item)).unit, b.unit) })));
  if (!addsUp(total, amount)) fail(`The components come to ${total} ${b.unit}, but ${amount} ${b.unit} is made: they must add up to exactly ${amount} ${b.unit}. Change an amount, or the amount made.`);
  return { name, unit: b.unit, amount, ingredients, found, note: clean(b.note, 500) };
};

// @route POST /api/stocks/formulations   body: { name, code?, unit, amount, ingredients: [{ id, qty }], note, minLevel }
// Doctor / Admin. A new formulation: `amount` of it was made from these components, which are taken out of stock now.
// "Make more" uses the same recipe again. A different formulation is a new name.
const createFormulation = asyncHandler(async (req, res) => {
  const b = req.body || {};
  const { name, unit, amount, ingredients, found, note } = await readRecipe(b);
  const parts = ingredients.map((g) => ({ component: found.get(String(g.item)), id: String(g.item), quantity: g.qty }));
  assertEnough(parts);
  let code = clean(b.code, 40).toUpperCase();
  if (!code) {
    const all = await StockItem.find({}).select('code codeAliases').lean();
    code = uniqueCode(codeFrom(name), new Set(all.flatMap(stockCodes).map(codeKey)));
  }
  await assertCodeFree(code);
  const item = await StockItem.create({
    code, name, nameHindi: clean(b.nameHindi), kind: 'formulation', unit, currentStock: 0,
    minLevel: qtyOf(b.minLevel || 0, 'minimum level'),
    recipe: { made: amount, ingredients, note, byName: req.user.name, at: new Date() },
  });
  const tx = await makeFrom(item, parts, amount, req.user, note || 'First made', true);
  res.status(201).json({ ...madeView(item, parts, tx, found), message: `${name} made: ${amount} ${unit}` });
});

// @route PUT /api/stocks/:id/formulation   body: as for a new one, + minLevel   Doctor / Admin
// The whole formulation can change: name, unit, amount, components (added, removed, amounts). The earlier recipe stays
// in recipeHistory and the code stays.
// - Nothing has happened since it was made (no use, no "Make more", no reduce): the edit corrects that making. Each
//   component goes back to stock or out of it by the difference, and the stock becomes the new amount.
// - Otherwise only the recipe changes, for the next "Make more"; the stock in hand and the components stay as they are,
//   and the unit changes only when its stock is 0.
const editFormulation = asyncHandler(async (req, res) => {
  const item = await StockItem.findById(req.params.id);
  if (!item || item.deletedAt || item.kind !== 'formulation') fail('Formulation not found', 404);
  doctorOnly(req.user, 'edits');
  const b = req.body || {};
  const { name, unit, amount, ingredients, found, note } = await readRecipe(b, item);
  const minLevel = b.minLevel === undefined || b.minLevel === '' ? Number(item.minLevel || 0) : qtyOf(b.minLevel, 'minimum level');
  const old = hasRecipe(item) ? item.recipe.toObject() : { made: 0, ingredients: [] };
  const stock = Number(item.currentStock || 0);
  const fix = isFresh(item);
  if (!fix && unit !== item.unit && stock > 0) fail(`The unit stays ${item.unit} while ${stock} ${item.unit} of ${item.name} is in stock: the stock was counted in it`);
  const was = new Map(old.ingredients.map((g) => [String(g.item), Number(g.qty)]));
  const now = new Map(ingredients.map((g) => [String(g.item), g.qty]));
  const perOf = (list) => new Map(list.map((g) => [String(g.item), Number(g.per) > 0 ? Number(g.per) : null]));
  const wasPer = perOf(old.ingredients); const nowPer = perOf(ingredients);
  const sameRecipe = was.size === now.size && [...now].every(([id, qty]) => was.get(id) === qty && wasPer.get(id) === nowPer.get(id));
  if (sameRecipe && name === item.name && unit === item.unit && amount === Number(old.made) && note === (old.note || '') && minLevel === Number(item.minLevel || 0)) fail('Nothing was changed');

  // The correction of the making: what each component moves by (old and removed components are loaded even when deleted).
  let moves = [];
  if (fix) {
    const byId = new Map([...(await ingredientMap(item) || new Map()), ...found]);
    moves = [...new Set([...was.keys(), ...now.keys()])]
      .map((id) => ({ component: byId.get(id) || null, delta: Math.round(((was.get(id) || 0) - (now.get(id) || 0)) * 1000) / 1000 }))
      .filter((m) => m.component && m.delta !== 0);
    const short = moves.filter((m) => -m.delta > Number(m.component.currentStock || 0));
    if (short.length) fail(`Not enough stock: ${short.map((m) => `${m.component.name} (${m.component.code}) needs ${-m.delta} ${m.component.unit} more, only ${Number(m.component.currentStock || 0)} ${m.component.unit} in stock`).join('; ')}. Nothing was changed.`);
  }

  item.recipeHistory.push({ ...old, name: item.name, unit: item.unit, replacedAt: new Date(), replacedByName: req.user.name, corrected: fix });
  item.markModified('recipeHistory');
  Object.assign(item, { name, unit, minLevel });
  item.recipe = { made: amount, ingredients, note, byName: old.byName || '', at: old.at || null, fresh: fix, editedByName: req.user.name, editedAt: new Date() };
  const via = `${name} (${item.code}) ${amount} ${unit}`;
  for (const m of moves) {
    const back = m.delta > 0;
    // eslint-disable-next-line no-await-in-loop
    await moveStock(m.component, { type: back ? 'return' : 'consume', quantity: Math.abs(m.delta), delta: m.delta, user: req.user, refType: 'formulation', note: back ? `Back from ${name}: recipe corrected` : `Used to make ${name}: recipe corrected`, via });
  }
  if (fix && amount !== stock) await moveStock(item, { type: 'adjust', quantity: amount, delta: Math.round((amount - stock) * 1000) / 1000, user: req.user, refType: 'formulation', note: 'Recipe corrected', fresh: true });
  else await item.save();
  res.json({
    success: true, item: formatItem(item, await ingredientMap(item)), corrected: fix,
    components: moves.map((m) => componentView(m.component, m.delta)),
    message: fix ? `${name} corrected: ${amount} ${unit} in stock` : `${name} saved. The next "Make more" uses the new recipe; the ${stock} ${unit} in stock stays as it is.`,
  });
});

// @route POST /api/stocks/:id/make   body: { amount, note }   Doctor / Medicine Department / Admin
// More of a formulation: its components are taken out of stock in the proportion it was first made.
const makeFormulation = asyncHandler(async (req, res) => {
  const item = await StockItem.findById(req.params.id);
  if (!item || item.deletedAt) fail('Formulation not found', 404);
  if (!hasRecipe(item)) fail('Only a formulation is made here');
  const b = req.body || {};
  const amount = qtyOf(b.amount, 'amount');
  if (!(amount > 0)) fail(`Enter how much more ${item.name} is made`);
  const byId = await ingredientMap(item);
  const parts = recipeSplit(item, amount, byId);
  assertEnough(parts);
  // A recipe from before the rule "the components add up to what is made" is corrected by the doctor first.
  const view = recipeView(item, byId);
  if (!view.addsUp) fail(`The recipe of ${item.name} does not add up: its components come to ${view.total ?? 'an unknown amount of'} ${item.unit}, but it makes ${view.made} ${item.unit}. The doctor corrects it with "Edit" first; nothing was changed.`);
  const tx = await makeFrom(item, parts, amount, req.user, clean(b.note, 500) || 'Made more');
  res.status(201).json({ ...madeView(item, parts, tx, byId), message: `${amount} ${item.unit} more ${item.name} made` });
});

// @route GET /api/stocks/ledger?item=&job=&limit=
const listLedger = asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.item) { if (!mongoose.Types.ObjectId.isValid(String(req.query.item))) fail('Invalid item'); filter.item = req.query.item; }
  if (req.query.job) { if (!mongoose.Types.ObjectId.isValid(String(req.query.job))) fail('Invalid job'); filter.job = req.query.job; }
  // The ledger of one tab of the Stocks page: components, medicines or packing material.
  if (!filter.item && Object.hasOwn(LEDGER_KINDS, String(req.query.kind || ''))) filter.item = { $in: await StockItem.find({ kind: { $in: LEDGER_KINDS[req.query.kind] } }).distinct('_id') };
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
  if (item.kind === 'formulation') doctorOnly(req.user, 'deletes');
  const users = await formulasUsing(item);
  if (users.length) fail(`${item.code} is in the formula of ${users.map((m) => m.code).join(', ')}: take it out of the formula first (Edit in Combined Formulation)`, 409);
  Object.assign(item, { isActive: false, deletedAt: new Date(), deletedByName: req.user.name });
  await item.save();
  res.json({ success: true, id: String(item._id), message: `${item.code} deleted from Stocks` });
});

module.exports = { STOCK_DELETE_ROLES, deleteStock, STOCK_ROLES, FORMULA_ROLES, FORMULATION_CREATE_ROLES, FORMULATION_MAKE_ROLES, createFormulation, editFormulation, makeFormulation, listStocks, createStock, updateStock, addStockTransaction, setFormula, removeFormula, listLedger, moveStock, formatItem };
