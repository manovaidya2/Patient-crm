const { test } = require('node:test');
const assert = require('node:assert/strict');
const { unitFactor, sheetFactor, attachFormulas, lineTotal, formulaSplit, hasFormula, oldFormulas } = require('./stockFormula');
// This file tests the old way (a medicine's recipe drawn with it), retired on 2026-12-17: switched on here.
oldFormulas.on = true;
const { formulationFor, applyOverrides, stockNeeds } = require('../constants/formulationMaster');

// 100 ml of Medhya Ghrit = 90 ml ghee + 6 g RY-40 + 4 g Brahmi (example recipe).
const stock = (version = 1, extra = {}) => [
  { _id: 'm1', code: 'MEDHYA-GHRIT', name: 'Medhya Ghrit', kind: 'medicine', unit: 'ml', formula: { per: 100, version, ingredients: [{ item: 'c1', qty: 90 }, { item: 'c2', qty: 6 }, { item: 'c3', qty: 4 }] }, ...extra },
  { _id: 'c1', code: 'GO-GHRIT', name: 'Go-Ghrit', kind: 'component', unit: 'ml' },
  { _id: 'c2', code: 'RY-40', name: 'RY-40', kind: 'component', unit: 'g' },
  { _id: 'c3', code: 'BRAHMI', name: 'Brahmi churna', kind: 'component', unit: 'g' },
];
const sheet = () => formulationFor({ ageBand: '3-4', plan: '6M', part: 'full' });
const ghrit = (f) => f.lines.find((l) => l.key === 'ghrit');
const amounts = (line) => Object.fromEntries(line.formulaComponents.map((c) => [c.code, c.qty]));

test('a weight adds to a weight and a volume to a volume; grams and millilitres are never the same', () => {
  assert.equal(unitFactor('g', 'g'), 1);
  assert.equal(unitFactor('kg', 'g'), 1000);
  assert.equal(unitFactor('mg', 'g'), 0.001);
  assert.equal(unitFactor('litre', 'ml'), 1000);
  assert.equal(unitFactor('g', 'ml'), null);
  assert.equal(unitFactor('ml', 'g'), null);
  assert.equal(unitFactor('kg', 'litre'), null);
  // A medicine written in ml on the sheet but kept in grams in Stocks cannot use its formula.
  assert.equal(sheetFactor('ml', { unit: 'g' }), null);
  assert.equal(sheetFactor('ml', { unit: 'litre' }), 0.001);
  assert.equal(unitFactor('tablet', 'g'), null);
  assert.equal(unitFactor('spoon', 'ml'), null);
  assert.equal(sheetFactor('spoon', { unit: 'g', gramsPerSpoon: 4 }), 4);
  assert.equal(sheetFactor('drop', { unit: 'ml', dropsPerMl: 20 }), 0.05);
  assert.equal(sheetFactor('spoon', { unit: 'g' }), null);
});

test('a medicine with a formula in Stocks gets its components on the sheet, for the quantity on the sheet', () => {
  const f = sheet();
  const notes = attachFormulas(f, stock());
  const line = ghrit(f);
  assert.equal(notes.length, 1);
  assert.equal(line.qty, 225);
  assert.equal(line.baseQty, 225);
  assert.deepEqual(amounts(line), { 'GO-GHRIT': 202.5, 'RY-40': 13.5, BRAHMI: 9 });
  assert.deepEqual(line.formula, { code: 'MEDHYA-GHRIT', per: 100, unit: 'ml', version: 1, factor: 1 });
  // The medicines without a formula and the noon-night mix are untouched.
  assert.equal(f.lines.find((l) => l.key === 'sirup').formulaComponents, undefined);
  assert.equal(f.lines.find((l) => l.key === 'mix').formulaComponents, undefined);
  // The same recipe again changes nothing.
  assert.deepEqual(attachFormulas(f, stock()), []);
});

test('the medicine and every component are drawn from stock, as the sheet shows them', () => {
  const f = sheet();
  attachFormulas(f, stock());
  const needs = new Map(stockNeeds(f).map((n) => [n.code, n]));
  assert.equal(needs.get('MEDHYA-GHRIT').qty, 225);
  assert.equal(needs.get('GO-GHRIT').qty, 202.5);
  assert.equal(needs.get('RY-40').qty, 13.5);
  assert.equal(needs.get('RY-40').formulaOf, 'MEDHYA-GHRIT');
  assert.equal(needs.get('BRAHMI').qty, 9);
  assert.equal(needs.get('MEDHYA-GHRIT').formulaOf, undefined);
});

test('400 ml of the medicine takes the components for 400 ml; a changed component changes the total', () => {
  const f = sheet();
  attachFormulas(f, stock());
  const more = applyOverrides(f, [{ key: 'ghrit', qty: '400' }], { byName: 'Dr' });
  assert.deepEqual(amounts(ghrit(more)), { 'GO-GHRIT': 360, 'RY-40': 24, BRAHMI: 16 });
  assert.equal(ghrit(more).qty, 400);
  assert.equal(ghrit(more).bottles, 4);
  // The doctor gives this patient 30 g of RY-40 instead of 24 g. RY-40 is drawn by 30 g; grams are not millilitres,
  // so the medicine stays 400 ml.
  const solid = applyOverrides(more, [{ key: 'ghrit', formulaComponents: [{ code: 'RY-40', qty: '30' }] }], { byName: 'Dr' });
  assert.equal(ghrit(solid).qty, 400);
  assert.equal(ghrit(solid).bottles, 4);
  assert.deepEqual(ghrit(solid).formulaComponents.find((c) => c.code === 'RY-40'), { code: 'RY-40', name: 'RY-40', unit: 'g', per: 6, base: 24, qty: 30, changed: true });
  assert.deepEqual(ghrit(solid).edited.changes, ['RY-40']);
  // 10 ml more of the ghee (a liquid, like the medicine): the medicine is 10 ml more.
  const changed = applyOverrides(solid, [{ key: 'ghrit', formulaComponents: [{ code: 'GO-GHRIT', qty: '370' }] }], { byName: 'Dr' });
  const line = ghrit(changed);
  assert.equal(line.qty, 410);
  assert.equal(line.baseQty, 400);
  assert.equal(line.bottles, 5);
  const needs = new Map(stockNeeds(changed).map((n) => [n.code, n.qty]));
  assert.equal(needs.get('MEDHYA-GHRIT'), 410);
  assert.equal(needs.get('RY-40'), 30);
  assert.equal(needs.get('GO-GHRIT'), 370);
  assert.equal(needs.get('BRAHMI'), 16);
  // A new quantity moves the components on the formula; the ones changed by hand stay.
  const less = ghrit(applyOverrides(changed, [{ key: 'ghrit', qty: '200' }], { byName: 'Dr' }));
  assert.deepEqual(amounts(less), { 'GO-GHRIT': 370, 'RY-40': 30, BRAHMI: 8 });
  assert.equal(less.qty, 200 + (370 - 180));
  // An empty box puts it back on the formula.
  const back = ghrit(applyOverrides(changed, [{ key: 'ghrit', formulaComponents: [{ code: 'GO-GHRIT', qty: '' }, { code: 'RY-40', qty: '' }] }], { byName: 'Dr' }));
  assert.equal(back.qty, 400);
  assert.equal(back.formulaComponents.some((c) => c.changed), false);
  // Sending the same values is no change.
  assert.equal(ghrit(applyOverrides(changed, [{ key: 'ghrit', qty: '400', formulaComponents: [{ code: 'RY-40', qty: '30' }] }], { byName: 'Dr' })), ghrit(changed));
});

test('an extra liquid component of a liquid formula medicine adds to its total; grams, tablets and plain medicines do not', () => {
  const f = sheet();
  attachFormulas(f, stock());
  const extra = [{ code: 'TIL-OIL', name: 'Til oil', unit: 'ml', qty: 5 }];
  const next = applyOverrides(f, [{ key: 'ghrit', extraComponents: extra }, { key: 'sirup', extraComponents: extra }], { byName: 'Dr' });
  assert.equal(ghrit(next).qty, 230);
  assert.equal(next.lines.find((l) => l.key === 'sirup').qty, 225);
  // Grams and tablets are drawn from stock but cannot be added to millilitres.
  for (const unit of ['g', 'tablet']) {
    const other = applyOverrides(f, [{ key: 'ghrit', extraComponents: [{ code: 'RY-33', name: 'RY-33', unit, qty: 5 }] }], { byName: 'Dr' });
    assert.equal(ghrit(other).qty, 225);
    assert.equal(stockNeeds(other).find((n) => n.code === 'RY-33' && n.for.includes('मेध्य घृत')).qty >= 5, true);
  }
});

test('a newer formula replaces the one on the sheet and keeps what the doctor changed by hand', () => {
  const f = sheet();
  attachFormulas(f, stock());
  const changed = applyOverrides(f, [{ key: 'ghrit', formulaComponents: [{ code: 'BRAHMI', qty: '12' }] }], { byName: 'Dr' });
  const v2 = stock(2);
  v2[0].formula.ingredients = [{ item: 'c1', qty: 80 }, { item: 'c3', qty: 20 }];
  const notes = attachFormulas(changed, v2);
  assert.match(notes[0], /updated to v2/);
  const line = ghrit(changed);
  assert.deepEqual(amounts(line), { 'GO-GHRIT': 180, BRAHMI: 12 });
  assert.equal(line.formulaComponents.find((c) => c.code === 'BRAHMI').base, 45);
  // Brahmi is in grams: the 225 ml of the medicine do not change.
  assert.equal(line.qty, 225);
});

test('a medicine whose formula was removed is drawn as one item again', () => {
  const f = sheet();
  attachFormulas(f, stock());
  const changed = applyOverrides(f, [{ key: 'ghrit', formulaComponents: [{ code: 'RY-40', qty: '20' }] }], { byName: 'Dr' });
  const plain = stock();
  plain[0].formula = null;
  attachFormulas(changed, plain);
  const line = ghrit(changed);
  assert.equal(line.formula, undefined);
  assert.equal(line.formulaComponents, undefined);
  assert.equal(line.qty, 225);
  assert.deepEqual(stockNeeds(changed).filter((n) => n.formulaOf), []);
});

test('a medicine dosed in spoons uses the item conversion; without one the formula is not applied', () => {
  const leh = (extra) => [
    { _id: 'm2', code: 'SHIVA-LEH', name: 'Shiva-Leh', kind: 'medicine', unit: 'g', formula: { per: 100, version: 1, ingredients: [{ item: 'c4', qty: 70 }] }, ...extra },
    { _id: 'c4', code: 'SHIVA-CH', name: 'Shiva churna', kind: 'component', unit: 'g' },
  ];
  const f = formulationFor({ ageBand: '4-12', plan: '6M', part: 'full' });
  attachFormulas(f, leh({ gramsPerSpoon: 4 }));
  const line = f.lines.find((l) => l.key === 'shivaLeh');
  assert.equal(line.unit, 'spoon');
  // 90 spoons = 360 g of the medicine = 252 g of the churna.
  assert.equal(line.formulaComponents[0].qty, 252);
  const more = applyOverrides(f, [{ key: 'shivaLeh', formulaComponents: [{ code: 'SHIVA-CH', qty: '260' }] }], { byName: 'Dr' });
  assert.equal(more.lines.find((l) => l.key === 'shivaLeh').qty, 92);
  const g = formulationFor({ ageBand: '4-12', plan: '6M', part: 'full' });
  attachFormulas(g, leh({}));
  const plain = g.lines.find((l) => l.key === 'shivaLeh');
  assert.equal(plain.formulaComponents, undefined);
  assert.match(plain.formulaNote, /spoon cannot be turned into g/);
});

test('only a medicine with components counts as having a formula; a quantity splits over them', () => {
  const [medicine, ...parts] = stock();
  const byId = new Map(parts.map((c) => [c._id, c]));
  assert.equal(hasFormula(medicine), true);
  assert.equal(hasFormula({ ...medicine, kind: 'component' }), false);
  assert.equal(hasFormula({ ...medicine, formula: { per: 100, ingredients: [] } }), false);
  assert.deepEqual(formulaSplit(medicine, 500, byId).map((p) => [p.component.code, p.quantity]), [['GO-GHRIT', 450], ['RY-40', 30], ['BRAHMI', 20]]);
  assert.deepEqual(formulaSplit({ ...medicine, formula: null }, 500, byId), []);
  assert.equal(lineTotal({ baseQty: 100, formula: { unit: 'g', factor: 1 }, formulaComponents: [{ unit: 'kg', base: 0, qty: 0.01 }], extraComponents: [] }), 110);
  assert.equal(lineTotal({ baseQty: 100, formula: { unit: 'ml', factor: 1 }, formulaComponents: [{ unit: 'kg', base: 0, qty: 0.01 }], extraComponents: [{ unit: 'litre', qty: 0.02 }] }), 120);
});

test('one component can be in the formula of several medicines: one stock need for it, naming both', () => {
  const syrup = { _id: 'm9', code: 'MEDHYA-SIRUP', name: 'Medhya Syrup', kind: 'medicine', unit: 'ml', formula: { per: 100, version: 1, ingredients: [{ item: 'c2', qty: 2 }] } };
  const f = sheet();
  attachFormulas(f, [...stock(), syrup]);
  // 225 ml of ghrit takes 13.5 g of RY-40 and 225 ml of syrup takes 4.5 g.
  assert.equal(f.lines.find((l) => l.key === 'sirup').formulaComponents[0].qty, 4.5);
  const need = stockNeeds(f).filter((n) => n.code === 'RY-40');
  assert.equal(need.length, 1);
  assert.equal(need[0].qty, 18);
  assert.equal(need[0].for, 'मेध्य घृत, मेध्य सिरप');
});

test('a medicine added to the sheet with a component changed while adding keeps that change when its formula comes on', () => {
  const f = { days: 180, lines: [] };
  const added = applyOverrides(f, [{ add: true, name: 'Medhya Ghrit', unit: 'ml', qty: '400', stockCode: 'MEDHYA-GHRIT', formulaComponents: [{ code: 'GO-GHRIT', qty: '370' }, { code: 'ry-40', qty: 30 }, { code: 'BRAHMI', qty: '' }] }], { byName: 'Dr' });
  assert.deepEqual(added.lines[0].formulaEdits, [{ code: 'GO-GHRIT', qty: 370 }, { code: 'RY-40', qty: 30 }]);
  attachFormulas(added, stock());
  const line = added.lines[0];
  assert.equal(line.formulaEdits, undefined);
  assert.deepEqual(amounts(line), { 'GO-GHRIT': 370, 'RY-40': 30, BRAHMI: 16 });
  assert.deepEqual(line.formulaComponents.map((c) => Boolean(c.changed)), [true, true, false]);
  // 400 ml + 10 ml more ghee; the grams of RY-40 do not change millilitres.
  assert.equal(line.baseQty, 400);
  assert.equal(line.qty, 410);
  // Typed for a medicine that has no formula: nothing is left on the line.
  const plain = applyOverrides(f, [{ add: true, name: 'Oil', unit: 'ml', qty: '100', stockCode: 'MEDHYA-OIL', formulaComponents: [{ code: 'X', qty: 5 }] }], { byName: 'Dr' });
  attachFormulas(plain, stock());
  assert.equal(plain.lines[0].formulaEdits, undefined);
  assert.equal(plain.lines[0].formulaComponents, undefined);
});

test('retired 2026-12-17: an old medicine recipe is ignored, the medicine is drawn on its own', () => {
  oldFormulas.on = false;
  try {
    const items = stock();
    const medicine = items[0];
    assert.equal(hasFormula(medicine), false);
    assert.deepEqual(formulaSplit(medicine, 500, new Map(items.map((i) => [i._id, i]))), []);
    // A sheet line that still carries the old components loses them and is drawn as one item.
    const line = { key: 'ghrit', name: 'Medhya Ghrit', stockCode: 'MEDHYA-GHRIT', unit: 'ml', qty: 400, packed: true, baseQty: 400, formula: { code: 'MEDHYA-GHRIT', per: 100, unit: 'ml', version: 1, factor: 1 }, formulaComponents: [{ code: 'GO-GHRIT', qty: 360, base: 360 }] };
    const notes = attachFormulas({ lines: [line] }, items);
    assert.equal(line.formula, undefined);
    assert.equal(line.formulaComponents, undefined);
    assert.equal(line.qty, 400);
    assert.equal(notes.length, 1);
  } finally { oldFormulas.on = true; }
});
