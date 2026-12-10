const { test, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const StockItem = require('../models/StockItem');
const controller = require('./stockController');
const { stockCodes, stockCodeMap } = require('../utils/stockCodes');

afterEach(() => mock.restoreAll());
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
