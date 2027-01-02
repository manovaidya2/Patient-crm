const { test, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const StockItem = require('../models/StockItem');
const controller = require('./stockController');
const { stockCodes, stockCodeMap } = require('../utils/stockCodes');

const { oldFormulas } = require('../utils/stockFormula');
afterEach(() => { mock.restoreAll(); oldFormulas.on = false; });
const run = async (handler, item, body) => {
  let result; let failure;
  await handler({ params: { id: String(item._id) }, body, user: { name: 'Doctor', role: 'doctor' } }, { status() { return this; }, json(value) { result = value; } }, (error) => { failure = error; });
  if (failure) throw failure;
  return result;
};
const setup = () => {
  const item = new StockItem({ code: 'OLD-CODE', name: 'Old name', kind: 'component', unit: 'spoon', currentStock: 120 });
  let saves = 0;
  item.save = async () => { saves++; return item; };
  mock.method(StockItem, 'findById', async () => item);
  mock.method(StockItem, 'exists', async () => false);
  return { item, saves: () => saves };
};

test('stock edit saves Code, Unit and all other details while retaining historical code links', async () => {
  const { item, saves } = setup();
  const result = await run(controller.updateStock, item, { code: ' new-code ', unit: 'g', name: 'New name', nameHindi: 'Hindi name', kind: 'medicine', minLevel: 15, batchNo: 'B2', expiryDate: '2027-01-01', gramsPerSpoon: 4, dropsPerMl: 20, notes: 'Corrected', isActive: false });
  assert.equal(result.item.code, 'NEW-CODE');
  assert.equal(result.item.unit, 'g');
  assert.equal(result.item.currentStock, 120);
  assert.equal(result.item.name, 'New name');
  assert.equal(result.item.nameHindi, 'Hindi name');
  assert.equal(result.item.kind, 'medicine');
  assert.equal(result.item.minLevel, 15);
  // Batch and expiry are not kept any more (taken out 2026-12-08): sent by an older page, they are ignored.
  assert.equal(result.item.batchNo, undefined);
  assert.equal(result.item.expiryDate, undefined);
  assert.equal(result.item.gramsPerSpoon, 4);
  assert.equal(result.item.dropsPerMl, 20);
  assert.equal(result.item.notes, 'Corrected');
  assert.equal(result.item.isActive, false);
  assert.deepEqual([...result.item.codeAliases], ['OLD-CODE']);
  assert.equal(stockCodeMap([item]).get('OLD-CODE'), item);
  assert.equal(saves(), 1);
  await run(controller.updateStock, item, { code: 'OLD-CODE' });
  assert.deepEqual(stockCodes(item), ['OLD-CODE', 'NEW-CODE']);
});

test('stock edits reject duplicate/reserved codes and invalid units without saving', async () => {
  const { item, saves } = setup();
  StockItem.exists.mock.mockImplementation(async () => true);
  await assert.rejects(run(controller.updateStock, item, { code: 'RESERVED' }), (error) => error.statusCode === 409);
  assert.equal(item.code, 'OLD-CODE');
  // An empty code keeps the item's code (asked 2026-12-10), so only a bad unit or an empty name is refused.
  for (const body of [{ unit: 'invalid' }, { name: ' ' }]) await assert.rejects(run(controller.updateStock, item, body));
  await assert.rejects(run(controller.createStock, item, { code: 'RESERVED', name: 'New item', unit: 'g' }), /already exists/);
  assert.equal(saves(), 0);
});

// ---- Combined Formulation: a medicine and the components it is made of ----
const StockTransaction = require('../models/StockTransaction');
const chain = (rows) => { const p = Promise.resolve(rows); p.select = () => p; p.lean = () => p; p.sort = () => p; return p; };
const formulaSetup = () => {
  // The old way (a medicine's formula drawn with it), retired on 2026-12-17, is switched on for these tests.
  oldFormulas.on = true;
  const make = (fields) => { const d = new StockItem(fields); d.save = async () => d; return d; };
  const ghee = make({ code: 'GO-GHRIT', name: 'Go-Ghrit', kind: 'component', unit: 'ml', currentStock: 1000 });
  const ry40 = make({ code: 'RY-40', name: 'RY-40', kind: 'component', unit: 'g', currentStock: 20 });
  const oil = make({ code: 'MEDHYA-OIL', name: 'Medhya Oil', kind: 'medicine', unit: 'ml', currentStock: 300 });
  const medicine = make({ code: 'GH-NM-1', name: 'Medhya Ghrit', kind: 'medicine', unit: 'ml', currentStock: 600 });
  const all = [ghee, ry40, oil, medicine];
  const ledger = [];
  mock.method(StockItem, 'findById', async (id) => all.find((i) => String(i._id) === String(id)) || null);
  mock.method(StockItem, 'find', (filter = {}) => {
    const ids = filter._id?.$in?.map(String);
    const user = filter['formula.ingredients.item'];
    return chain(ids ? all.filter((i) => ids.includes(String(i._id))) : user ? all.filter((i) => (i.formula?.ingredients || []).some((g) => String(g.item) === String(user))) : all);
  });
  mock.method(StockItem, 'exists', async (filter = {}) => { const user = filter['formula.ingredients.item']; return user ? all.some((i) => (i.formula?.ingredients || []).some((g) => String(g.item) === String(user))) : false; });
  mock.method(StockTransaction, 'create', async (row) => { ledger.push(row); return { _id: `tx${ledger.length}`, ...row, createdAt: new Date() }; });
  const formula = (qtyRy40 = 6) => ({ per: 100, ingredients: [{ id: String(ghee._id), qty: 90 }, { id: String(ry40._id), qty: qtyRy40 }] });
  return { ghee, ry40, oil, medicine, ledger, formula };
};

test('the doctor sets what a medicine is made of; every change is a new version and the old one is kept', async () => {
  const { ghee, ry40, oil, medicine, formula } = formulaSetup();
  const saved = await run(controller.setFormula, medicine, formula());
  assert.equal(saved.item.formula.version, 1);
  assert.equal(saved.item.formula.per, 100);
  assert.deepEqual(saved.item.formula.ingredients.map((g) => [g.code, g.qty, g.unit, g.available]), [['GO-GHRIT', 90, 'ml', 1000], ['RY-40', 6, 'g', 20]]);
  // 20 g of RY-40 makes 333 ml; the ghee would make more.
  assert.equal(saved.item.formula.canMake, 333);
  await assert.rejects(run(controller.setFormula, medicine, formula()), /Nothing was changed/);
  const next = await run(controller.setFormula, medicine, formula(8));
  assert.equal(next.item.formula.version, 2);
  assert.equal(medicine.formulaHistory.length, 1);
  assert.equal(medicine.formulaHistory[0].ingredients[1].qty, 6);
  // Only components go in a formula, each once and with a quantity; only a medicine has one.
  await assert.rejects(run(controller.setFormula, medicine, { per: 100, ingredients: [{ id: String(oil._id), qty: 5 }] }), /not a component/);
  await assert.rejects(run(controller.setFormula, medicine, { per: 100, ingredients: [{ id: String(ghee._id), qty: 0 }] }), /Enter the quantity of Go-Ghrit/);
  await assert.rejects(run(controller.setFormula, medicine, { per: 100, ingredients: [{ id: String(ghee._id), qty: 5 }, { id: String(ghee._id), qty: 6 }] }), /repeated/);
  await assert.rejects(run(controller.setFormula, medicine, { per: 0, ingredients: [{ id: String(ghee._id), qty: 5 }] }), /formula is for/);
  await assert.rejects(run(controller.setFormula, medicine, { per: 100, ingredients: [] }), /at least one component/);
  await assert.rejects(run(controller.setFormula, ry40, formula()), /Only a medicine has a formula/);
  // The same component can be in the formula of another medicine too.
  const second = await run(controller.setFormula, oil, { per: 100, ingredients: [{ id: String(ry40._id), qty: 2 }] });
  assert.deepEqual(second.item.formula.ingredients.map((g) => [g.code, g.qty]), [['RY-40', 2]]);
  assert.equal(medicine.formula.ingredients.length, 2);
  // Removing it keeps the history.
  const removed = await run(controller.removeFormula, medicine, {});
  assert.equal(removed.item.formula, null);
  assert.equal(medicine.formulaHistory.length, 2);
  await assert.rejects(run(controller.removeFormula, medicine, {}), /no formula/);
});

test('a formula medicine takes its components with it: used, both go down; received, both go up', async () => {
  const { ghee, ry40, medicine, ledger, formula } = formulaSetup();
  await run(controller.setFormula, medicine, formula());
  const used = await run(controller.addStockTransaction, medicine, { type: 'consume', quantity: 200, note: 'Given at the counter' });
  assert.equal(medicine.currentStock, 400);
  assert.equal(ghee.currentStock, 820);
  assert.equal(ry40.currentStock, 8);
  assert.deepEqual(used.components.map((c) => [c.code, c.quantity, c.currentStock]), [['GO-GHRIT', 180, 820], ['RY-40', 12, 8]]);
  assert.deepEqual(ledger.map((t) => [t.code, t.type, t.delta, t.via]), [['GH-NM-1', 'consume', -200, ''], ['GO-GHRIT', 'consume', -180, 'GH-NM-1 200 ml'], ['RY-40', 'consume', -12, 'GH-NM-1 200 ml']]);
  // 200 ml more needs 12 g of RY-40 and only 8 g is left: nothing moves.
  await assert.rejects(run(controller.addStockTransaction, medicine, { type: 'consume', quantity: 200, note: 'Again' }), /Components short: RY-40 needs 12 g, has 8/);
  assert.equal(medicine.currentStock, 400);
  assert.equal(ghee.currentStock, 820);
  assert.equal(ledger.length, 3);
  // Stock received adds to the medicine and to its components.
  await run(controller.addStockTransaction, medicine, { type: 'add', quantity: 100 });
  assert.deepEqual([medicine.currentStock, ghee.currentStock, ry40.currentStock], [500, 910, 14]);
  // Only this item, when asked.
  await run(controller.addStockTransaction, medicine, { type: 'add', quantity: 50, withComponents: false });
  assert.deepEqual([medicine.currentStock, ghee.currentStock, ry40.currentStock], [550, 910, 14]);
  // A count correction is about that one item.
  await run(controller.addStockTransaction, medicine, { type: 'adjust', quantity: 540, note: 'Counted' });
  assert.deepEqual([medicine.currentStock, ghee.currentStock, ry40.currentStock], [540, 910, 14]);
});

test('a component is reduced on its own with a reason; one used in a formula keeps its kind and unit and is not deleted', async () => {
  const { ghee, ry40, oil, medicine, ledger, formula } = formulaSetup();
  await run(controller.setFormula, medicine, formula());
  await assert.rejects(run(controller.addStockTransaction, ry40, { type: 'consume', quantity: 5 }), /why the stock is being reduced/);
  await run(controller.addStockTransaction, ry40, { type: 'consume', quantity: 5, note: 'Spilled' });
  assert.equal(ry40.currentStock, 15);
  assert.equal(ledger.at(-1).via, '');
  await assert.rejects(run(controller.addStockTransaction, ry40, { type: 'consume', quantity: 50, note: 'Too much' }), /only 15 g in stock/);
  // (A refused edit is never saved; the test puts its one in-memory record back.)
  const refuse = async (item, body, message) => { const was = { kind: item.kind, unit: item.unit }; await assert.rejects(run(controller.updateStock, item, body), message); Object.assign(item, was); };
  await refuse(ry40, { unit: 'kg' }, /in the formula of GH-NM-1/);
  await refuse(ry40, { kind: 'medicine' }, /in the formula of GH-NM-1/);
  await assert.rejects(run(controller.deleteStock, ry40, {}), /in the formula of GH-NM-1/);
  await refuse(medicine, { kind: 'component' }, /remove the formula first/);
  // A component can be kept in kilograms; a medicine cannot.
  const kg = await run(controller.updateStock, ghee, { name: 'Cow ghee' });
  assert.equal(kg.item.name, 'Cow ghee');
  await refuse(oil, { unit: 'kg' }, /A medicine is kept in/);
  await assert.rejects(run(controller.createStock, oil, { code: 'NEW-MED', name: 'New', kind: 'medicine', unit: 'kg' }), /A medicine is kept in/);
});

// ---- Combined Formulation (2026-12-17): a formulation is made from components, which leave stock when it is made ----
const madeSetup = () => {
  const make = (fields) => { const d = new StockItem(fields); d.save = async () => d; return d; };
  const ghee = make({ code: 'GO-GHRIT', name: 'Go-Ghrit', kind: 'component', unit: 'ml', currentStock: 1000 });
  const brahmi = make({ code: 'BRAHMI', name: 'Brahmi', kind: 'component', unit: 'g', currentStock: 100 });
  const oil = make({ code: 'MEDHYA-OIL', name: 'Medhya Oil', kind: 'medicine', unit: 'ml', currentStock: 300 });
  const bottle = make({ code: 'BT-100', name: 'Bottle', kind: 'packing', unit: 'piece', currentStock: 50 });
  const all = [ghee, brahmi, oil, bottle];
  const ledger = [];
  mock.method(StockItem, 'findById', async (id) => all.find((i) => String(i._id) === String(id)) || null);
  mock.method(StockItem, 'find', (filter = {}) => {
    const ids = filter._id?.$in?.map(String);
    const user = filter['recipe.ingredients.item'];
    return chain(ids ? all.filter((i) => ids.includes(String(i._id)) && !i.deletedAt)
      : user ? all.filter((i) => (i.recipe?.ingredients || []).some((g) => String(g.item) === String(user)))
        : filter.kind ? all.filter((i) => i.kind === filter.kind && !i.deletedAt) : all);
  });
  mock.method(StockItem, 'exists', async (filter = {}) => { const user = filter['recipe.ingredients.item']; return user ? all.some((i) => (i.recipe?.ingredients || []).some((g) => String(g.item) === String(user))) : false; });
  mock.method(StockItem, 'create', async (fields) => { const d = make(fields); all.push(d); return d; });
  mock.method(StockTransaction, 'create', async (row) => { ledger.push(row); return { _id: `tx${ledger.length}`, ...row, createdAt: new Date() }; });
  const body = (extra = {}) => ({ name: 'Medhya Mix', unit: 'ml', amount: 1000, ingredients: [{ id: String(ghee._id), qty: 800 }, { id: String(brahmi._id), qty: 50, per: 4 }], ...extra });
  return { ghee, brahmi, oil, bottle, all, ledger, body };
};
const call = async (handler, { params = {}, body = {}, role = 'doctor' } = {}) => {
  let result; let failure;
  await handler({ params, body, query: {}, user: { name: role === 'doctor' ? 'Dr Garg' : 'Meena', role } }, { status() { return this; }, json(value) { result = value; } }, (error) => { failure = error; });
  if (failure) throw failure;
  return result;
};

test('the doctor makes a formulation: its components leave stock and the formulation gets what was made', async () => {
  const { ghee, brahmi, oil, all, ledger, body } = madeSetup();
  const made = await call(controller.createFormulation, { body: body({ ingredients: [{ id: String(ghee._id), qty: 800 }, { id: String(brahmi._id), qty: 50, per: 2 }, { id: String(oil._id), qty: 100 }] }) });
  const mix = all.at(-1);
  assert.equal(mix.kind, 'formulation');
  assert.equal(mix.code, 'MEDHYA-MIX');
  assert.equal(mix.currentStock, 1000);
  assert.deepEqual([ghee.currentStock, brahmi.currentStock, oil.currentStock], [200, 50, 200]);
  assert.equal(made.item.recipe.made, 1000);
  assert.deepEqual(made.item.recipe.ingredients.map((g) => [g.code, g.qty, g.available]), [['GO-GHRIT', 800, 200], ['BRAHMI', 50, 50], ['MEDHYA-OIL', 100, 200]]);
  // What is left would make 250 ml more (the ghee runs out first).
  assert.equal(made.item.recipe.canMake, 250);
  assert.deepEqual(ledger.map((t) => [t.code, t.type, t.delta, t.refType]), [['GO-GHRIT', 'consume', -800, 'formulation'], ['BRAHMI', 'consume', -50, 'formulation'], ['MEDHYA-OIL', 'consume', -100, 'formulation'], ['MEDHYA-MIX', 'add', 1000, 'formulation']]);
  assert.equal(ledger[0].via, 'Medhya Mix (MEDHYA-MIX) 1000 ml');
  assert.equal(ledger[0].note, 'Used to make Medhya Mix');
  // The same name again is refused: more of it is made with "Make more".
  await assert.rejects(call(controller.createFormulation, { body: body({ name: ' medhya mix ' }) }), /already in Combined Formulation/);
});

test('a formulation is not made when a component is short, missing, repeated or not a component', async () => {
  const { ghee, brahmi, bottle, all, ledger, body } = madeSetup();
  await assert.rejects(call(controller.createFormulation, { body: body({ amount: 3200, ingredients: [{ id: String(ghee._id), qty: 1200 }, { id: String(brahmi._id), qty: 500, per: 4 }] }) }), /Not enough stock: Go-Ghrit \(GO-GHRIT\) needs 1200 ml, only 1000 ml in stock; Brahmi \(BRAHMI\) needs 500 g, only 100 g in stock\. Nothing was changed/);
  await assert.rejects(call(controller.createFormulation, { body: body({ ingredients: [{ id: String(bottle._id), qty: 1 }] }) }), /not in the Components tab/);
  await assert.rejects(call(controller.createFormulation, { body: body({ ingredients: [{ id: String(ghee._id), qty: 5 }, { id: String(ghee._id), qty: 6 }] }) }), /repeated/);
  await assert.rejects(call(controller.createFormulation, { body: body({ ingredients: [] }) }), /at least one component/);
  await assert.rejects(call(controller.createFormulation, { body: body({ amount: 0 }) }), /how much Medhya Mix was made/);
  await assert.rejects(call(controller.createFormulation, { body: body({ unit: 'cup' }) }), /unit of the formulation/);
  await assert.rejects(call(controller.createFormulation, { body: body({ name: ' ' }) }), /name of the formulation/);
  await assert.rejects(call(controller.createFormulation, { body: body({ ingredients: [{ id: String(ghee._id), qty: 0 }] }) }), /amount of Go-Ghrit/);
  assert.deepEqual([ghee.currentStock, brahmi.currentStock, all.length, ledger.length], [1000, 100, 4, 0]);
  await assert.rejects(call(controller.createStock, { body: { name: 'X', kind: 'formulation', unit: 'ml' } }), /Combined Formulation tab/);
});

test('make more: the components leave stock in the proportion it was first made; reduce needs a reason; never "received"', async () => {
  const { ghee, brahmi, all, ledger, body } = madeSetup();
  await call(controller.createFormulation, { body: body() });
  const mix = all.at(-1);
  // 300 ml reduced by the doctor, then 125 ml more made by the Medicine Department.
  await call(controller.addStockTransaction, { params: { id: String(mix._id) }, body: { type: 'consume', quantity: 300, note: 'Used' } });
  const more = await call(controller.makeFormulation, { params: { id: String(mix._id) }, body: { amount: 125 }, role: 'medicine_department' });
  assert.equal(mix.currentStock, 825);
  assert.deepEqual([ghee.currentStock, brahmi.currentStock], [100, 43.75]);
  assert.deepEqual(more.components.map((c) => [c.code, c.quantity]), [['GO-GHRIT', 100], ['BRAHMI', 6.25]]);
  assert.equal(ledger.at(-1).note, 'Made more');
  // 200 ml more needs 160 ml of ghee, only 100 ml is left: nothing moves.
  const before = ledger.length;
  await assert.rejects(call(controller.makeFormulation, { params: { id: String(mix._id) }, body: { amount: 200 } }), /Go-Ghrit \(GO-GHRIT\) needs 160 ml, only 100 ml in stock/);
  assert.deepEqual([mix.currentStock, ghee.currentStock, ledger.length], [825, 100, before]);
  await assert.rejects(call(controller.addStockTransaction, { params: { id: String(mix._id) }, body: { type: 'add', quantity: 10 } }), /use "Make more"/);
  await assert.rejects(call(controller.addStockTransaction, { params: { id: String(mix._id) }, body: { type: 'consume', quantity: 10 } }), /why the stock is being reduced/);
  await assert.rejects(call(controller.makeFormulation, { params: { id: String(ghee._id) }, body: { amount: 10 } }), /Only a formulation/);
  // A component taken out of Stocks: it cannot be made again.
  brahmi.deletedAt = new Date();
  await assert.rejects(call(controller.makeFormulation, { params: { id: String(mix._id) }, body: { amount: 10 } }), /not in Stocks any more/);
});

test('a component used in a formulation keeps its kind and unit and is not deleted; a formulation stays one', async () => {
  const { ghee, oil, all, body } = madeSetup();
  await call(controller.createFormulation, { body: body({ amount: 100, ingredients: [{ id: String(oil._id), qty: 100 }] }) });
  const mix = all.at(-1);
  const refuse = async (item, change, message) => { const was = { kind: item.kind, unit: item.unit }; await assert.rejects(call(controller.updateStock, { params: { id: String(item._id) }, body: change }), message); Object.assign(item, was); };
  await refuse(oil, { kind: 'component' }, /in the formula of MEDHYA-MIX/);
  await assert.rejects(call(controller.deleteStock, { params: { id: String(oil._id) } }), /in the formula of MEDHYA-MIX/);
  await refuse(mix, { kind: 'medicine' }, /stays a formulation/);
  await refuse(mix, { unit: 'g' }, /unit of a formulation stays/);
  await refuse(ghee, { kind: 'formulation' }, /made in the Combined Formulation tab/);
  const renamed = await call(controller.updateStock, { params: { id: String(mix._id) }, body: { name: 'Medhya Mix A', minLevel: 200 } });
  assert.equal(renamed.item.name, 'Medhya Mix A');
  assert.equal(renamed.item.kind, 'formulation');
});

test('the Medicine Department only makes more of a formulation: no reduce, edit or delete', async () => {
  const { ghee, all, body } = madeSetup();
  await call(controller.createFormulation, { body: body() });
  const mix = all.at(-1);
  const md = { role: 'medicine_department', params: { id: String(mix._id) } };
  await call(controller.makeFormulation, { ...md, body: { amount: 100 } });
  assert.equal(mix.currentStock, 1100);
  await assert.rejects(call(controller.addStockTransaction, { ...md, body: { type: 'consume', quantity: 10, note: 'Spilt' } }), /Only the doctor or the admin reduces or corrects a formulation/);
  await assert.rejects(call(controller.addStockTransaction, { ...md, body: { type: 'adjust', quantity: 10, note: 'Count' } }), /Only the doctor or the admin/);
  await assert.rejects(call(controller.updateStock, { ...md, body: { name: 'X' } }), /Only the doctor or the admin edits a formulation/);
  await assert.rejects(call(controller.editFormulation, { ...md, body: body({ amount: 500 }) }), /Only the doctor or the admin edits a formulation/);
  await assert.rejects(call(controller.deleteStock, md), /Only the doctor or the admin deletes a formulation/);
  assert.deepEqual([mix.currentStock, mix.name, Boolean(mix.deletedAt)], [1100, 'Medhya Mix', false]);
  // The Medicine Department still deletes a component that is in no formulation.
  const spare = all.find((i) => i.code === 'BT-100');
  await call(controller.deleteStock, { role: 'medicine_department', params: { id: String(spare._id) } });
  assert.ok(spare.deletedAt);
  assert.equal(ghee.currentStock, 120);
});

test('editing a formulation nothing has happened to yet corrects its making: components back or out, stock = new amount', async () => {
  const { ghee, brahmi, oil, all, ledger, body } = madeSetup();
  await call(controller.createFormulation, { body: body() });
  const mix = all.at(-1);
  assert.equal(mix.recipe.fresh, true);
  ledger.length = 0;
  // Was 1000 ml from ghee 800 + brahmi 50. Now 900 ml from ghee 700 + Medhya Oil 200 (brahmi out).
  const edited = await call(controller.editFormulation, { params: { id: String(mix._id) }, body: body({ name: 'Medhya Mix 2', amount: 900, ingredients: [{ id: String(ghee._id), qty: 700 }, { id: String(oil._id), qty: 200 }], minLevel: 100 }) });
  assert.equal(edited.corrected, true);
  assert.deepEqual([ghee.currentStock, brahmi.currentStock, oil.currentStock, mix.currentStock], [300, 100, 100, 900]);
  assert.deepEqual([mix.name, mix.code, mix.minLevel, mix.recipe.made, mix.recipe.editedByName], ['Medhya Mix 2', 'MEDHYA-MIX', 100, 900, 'Dr Garg']);
  assert.deepEqual(ledger.map((t) => [t.code, t.type, t.delta]), [['GO-GHRIT', 'return', 100], ['BRAHMI', 'return', 50], ['MEDHYA-OIL', 'consume', -200], ['MEDHYA-MIX', 'adjust', -100]]);
  assert.equal(ledger[1].note, 'Back from Medhya Mix 2: recipe corrected');
  assert.deepEqual(edited.components.map((c) => [c.code, c.delta]), [['GO-GHRIT', 100], ['BRAHMI', 50], ['MEDHYA-OIL', -200]]);
  assert.equal(mix.recipeHistory.length, 1);
  assert.equal(mix.recipeHistory[0].made, 1000);
  assert.equal(mix.recipeHistory[0].name, 'Medhya Mix');
  // Still fresh: it can be corrected again, unit too. More than the stock is refused, nothing moves.
  assert.equal(edited.item.recipe.fresh, true);
  const before = ledger.length;
  await assert.rejects(call(controller.editFormulation, { params: { id: String(mix._id) }, body: body({ amount: 1100, ingredients: [{ id: String(ghee._id), qty: 1100 }] }) }), /Go-Ghrit \(GO-GHRIT\) needs 400 ml more, only 300 ml in stock\. Nothing was changed/);
  assert.deepEqual([ghee.currentStock, ledger.length, mix.recipe.made], [300, before, 900]);
  await call(controller.editFormulation, { params: { id: String(mix._id) }, body: body({ name: 'Medhya Mix 2', unit: 'g', amount: 900, ingredients: [{ id: String(ghee._id), qty: 700, per: 1 }, { id: String(oil._id), qty: 200, per: 1 }], minLevel: 100 }) });
  assert.deepEqual([mix.unit, mix.currentStock, ghee.currentStock], ['g', 900, 300]);
});

test('editing a formulation already used or made more changes only its recipe, for the next "Make more"', async () => {
  const { ghee, brahmi, oil, all, ledger, body } = madeSetup();
  await call(controller.createFormulation, { body: body() });
  const mix = all.at(-1);
  await call(controller.makeFormulation, { params: { id: String(mix._id) }, body: { amount: 100 }, role: 'medicine_department' });
  assert.equal(mix.recipe.fresh, false);
  assert.deepEqual([mix.currentStock, ghee.currentStock, brahmi.currentStock], [1100, 120, 45]);
  await assert.rejects(call(controller.editFormulation, { params: { id: String(mix._id) }, body: body({ unit: 'g', amount: 850, ingredients: [{ id: String(ghee._id), qty: 800, per: 1 }, { id: String(brahmi._id), qty: 50 }] }) }), /unit stays ml while 1100 ml of Medhya Mix is in stock/);
  await assert.rejects(call(controller.editFormulation, { params: { id: String(mix._id) }, body: body() }), /Nothing was changed/);
  const rows = ledger.length;
  // New recipe: 500 ml from oil 100 + brahmi 10.
  const edited = await call(controller.editFormulation, { params: { id: String(mix._id) }, body: body({ amount: 500, ingredients: [{ id: String(oil._id), qty: 100 }, { id: String(brahmi._id), qty: 10, per: 40 }] }) });
  assert.equal(edited.corrected, false);
  assert.match(edited.message, /the 1100 ml in stock stays as it is/);
  assert.deepEqual([mix.currentStock, ghee.currentStock, brahmi.currentStock, oil.currentStock, ledger.length], [1100, 120, 45, 300, rows]);
  // Ghee is out of the recipe now: it can be deleted; the next "Make more" takes oil and brahmi.
  await call(controller.makeFormulation, { params: { id: String(mix._id) }, body: { amount: 250 } });
  assert.deepEqual([mix.currentStock, oil.currentStock, brahmi.currentStock, ghee.currentStock], [1350, 250, 40, 120]);
  // Another formulation's name is refused.
  await call(controller.createFormulation, { body: body({ name: 'Brahmi Ghrit', amount: 10, ingredients: [{ id: String(ghee._id), qty: 10 }] }) });
  await assert.rejects(call(controller.editFormulation, { params: { id: String(mix._id) }, body: body({ name: 'brahmi ghrit', amount: 500, ingredients: [{ id: String(oil._id), qty: 100 }] }) }), /Another formulation is already called Brahmi Ghrit/);
});

test('the components add up to exactly what is made; one in another unit needs its size (1 tablet = 0.5 g)', async () => {
  const { brahmi, all, ledger, body } = madeSetup();
  const vati = new StockItem({ code: 'BRAHMI-VATI', name: 'Brahmi Vati', kind: 'medicine', unit: 'tablet', currentStock: 100 }); vati.save = async () => vati;
  const powder = new StockItem({ code: 'ASH-KG', name: 'Ashwagandha', kind: 'component', unit: 'kg', currentStock: 2 }); powder.save = async () => powder;
  const spoon = new StockItem({ code: 'SHANKH', name: 'Shankhpushpi', kind: 'component', unit: 'spoon', currentStock: 40 }); spoon.save = async () => spoon;
  all.push(vati, powder, spoon);
  // 10 tablet x 0.5 g + 0.5 kg + 2 spoon x 5 g + 10 g = 525 g.
  const rows = (spoonPer, extra = {}) => body({ name: 'Vati Mix', unit: 'g', amount: 525, ingredients: [
    { id: String(vati._id), qty: 10, per: '0.5' }, { id: String(powder._id), qty: 0.5, per: 7 }, { id: String(spoon._id), qty: 2, per: spoonPer }, { id: String(brahmi._id), qty: 10 },
  ], ...extra });
  // Nothing moves while the size of a spoon is not told, or the total is more or less than what is made.
  await assert.rejects(call(controller.createFormulation, { body: rows('') }), /Enter how many g one spoon of Shankhpushpi is: the components must add up to the 525 g made/);
  await assert.rejects(call(controller.createFormulation, { body: rows(5, { amount: 500 }) }), /The components come to 525 g, but 500 g is made: they must add up to exactly 500 g/);
  await assert.rejects(call(controller.createFormulation, { body: rows(4) }), /come to 523 g, but 525 g is made/);
  await assert.rejects(call(controller.createFormulation, { body: body({ name: 'Bad', unit: 'g', amount: 5, ingredients: [{ id: String(vati._id), qty: 1, per: 'abc' }] }) }), /how many g one tablet of Brahmi Vati is/);
  assert.deepEqual([vati.currentStock, spoon.currentStock, ledger.length], [100, 40, 0]);
  const made = await call(controller.createFormulation, { body: rows(5) });
  // Stock moves in each component's own unit.
  assert.deepEqual([vati.currentStock, powder.currentStock, spoon.currentStock, brahmi.currentStock], [90, 1.5, 38, 90]);
  // Told for the tablet and the spoon; kg -> g comes from the units (a "per" sent for it is not kept).
  assert.deepEqual(made.item.recipe.ingredients.map((g) => [g.code, g.per, g.perSet]), [['BRAHMI-VATI', 0.5, true], ['ASH-KG', 1000, false], ['SHANKH', 5, true], ['BRAHMI', 1, false]]);
  assert.deepEqual([made.item.recipe.total, made.item.recipe.addsUp], [525, true]);
  const mix = all.at(-1);
  assert.deepEqual(mix.recipe.ingredients.map((g) => g.per), [0.5, null, 5, null]);
  // A smaller spoon, so 4 of them: the edit corrects the making (2 more spoons out).
  const edited = await call(controller.editFormulation, { params: { id: String(mix._id) }, body: body({ name: 'Vati Mix', unit: 'g', amount: 525, ingredients: [
    { id: String(vati._id), qty: 10, per: 0.5 }, { id: String(powder._id), qty: 0.5 }, { id: String(spoon._id), qty: 4, per: 2.5 }, { id: String(brahmi._id), qty: 10 },
  ] }) });
  assert.deepEqual(edited.item.recipe.ingredients.map((g) => g.per), [0.5, 1000, 2.5, 1]);
  assert.deepEqual([vati.currentStock, spoon.currentStock, mix.currentStock], [90, 36, 525]);
  // A recipe that does not add up (made before this rule) is not made more until the doctor corrects it.
  mix.recipe.made = 600; mix.currentStock = 50;
  await assert.rejects(call(controller.makeFormulation, { params: { id: String(mix._id) }, body: { amount: 10 }, role: 'medicine_department' }), /The recipe of Vati Mix does not add up: its components come to 525 g, but it makes 600 g\. The doctor corrects it with "Edit" first/);
  assert.deepEqual([mix.currentStock, vati.currentStock], [50, 90]);
});
