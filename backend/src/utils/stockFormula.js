// Combined Formulation: the fixed recipe of a medicine in Stocks ("100 ml of GH-NM-1 = 90 ml ghee + 6 g RY-40 + ...").
// A sheet medicine drawn from such an item carries its components (formulaComponents), worked out from the recipe for
// the quantity on the sheet. The doctor can change one for this patient; the sheet is what is drawn from stock: the
// medicine itself and every component.
const mongoose = require('mongoose');
const { stockCodes, stockCodeMap, stockCodeQuery, codeKey } = require('./stockCodes');

const round = (n, digits = 3) => Math.round(n * 10 ** digits) / 10 ** digits;

// Units that can be added to each other: a weight to a weight (g, kg, mg) and a volume to a volume (ml, litre).
// ml is for liquids and g for solid material: the two are never counted as the same, and tablets, spoons, drops and
// pieces are never added to a total either.
const UNIT_SIZE = { g: ['mass', 1], kg: ['mass', 1000], mg: ['mass', 0.001], ml: ['volume', 1], litre: ['volume', 1000] };
const unitFactor = (from, to) => {
  if (!from || !to) return null;
  if (from === to) return 1;
  const a = UNIT_SIZE[from]; const b = UNIT_SIZE[to];
  return a && b && a[0] === b[0] ? a[1] / b[1] : null;
};

// How many stock units of the medicine one sheet unit is (spoon / drop use the item's own conversion).
function sheetFactor(lineUnit, item) {
  if (lineUnit === item.unit) return 1;
  if (lineUnit === 'spoon' && item.unit === 'g' && Number(item.gramsPerSpoon) > 0) return Number(item.gramsPerSpoon);
  if (lineUnit === 'drop' && item.unit === 'ml' && Number(item.dropsPerMl) > 0) return 1 / Number(item.dropsPerMl);
  return unitFactor(lineUnit, item.unit);
}

// This old way (a medicine's recipe, its components drawn again every time the medicine is used) was retired on
// 2026-12-17: a formulation is now made in Combined Formulation, its components are taken out of stock when it is made,
// and using it draws only the formulation. Old recipes stay in the records and are ignored. `oldFormulas.on` brings
// them back (the tests of the old way use it).
const oldFormulas = { on: false };
const hasFormula = (item) => Boolean(oldFormulas.on && item && item.kind === 'medicine' && item.formula && Number(item.formula.per) > 0 && (item.formula.ingredients || []).length);

// The recipe as it is kept on a sheet line: codes and names, so the sheet reads the same after the recipe changes.
function snapshotOf(item, byId) {
  const components = (item.formula.ingredients || []).map((g) => {
    const c = byId.get(String(g.item));
    return c ? { code: c.code, name: c.name, unit: c.unit, per: Number(g.qty) } : null;
  }).filter(Boolean);
  return { code: item.code, per: Number(item.formula.per), unit: item.unit, version: Number(item.formula.version || 1), components };
}

// What the recipe gives one component for the quantity the formula is applied to (line.baseQty, in the sheet unit).
const formulaAmount = (line, component) => round((Number(line.baseQty) || 0) * line.formula.factor * component.per / line.formula.per);

// The medicine's total on the sheet: the quantity the formula is applied to, plus what the doctor added to (or took
// from) a component and every extra component, where the unit can be added to the medicine's (a liquid to a liquid
// medicine, a weight to one kept by weight; grams never change a total in ml).
function lineTotal(line) {
  let total = Number(line.baseQty) || 0;
  const toSheet = (qty, unit) => { const f = unitFactor(unit, line.formula.unit); return f == null ? 0 : (qty * f) / line.formula.factor; };
  (line.formulaComponents || []).forEach((c) => { total += toSheet(Number(c.qty) - Number(c.base), c.unit); });
  (line.extraComponents || []).forEach((c) => { total += toSheet(Number(c.qty) || 0, c.unit); });
  return round(Math.max(total, 0), 4);
}

const stripFormula = (line) => {
  if (line.baseQty != null) line.qty = line.baseQty;
  delete line.formula; delete line.formulaComponents; delete line.baseQty;
};

// Puts the recipe of each sheet medicine on its line (and takes it off when the item no longer has one). A line keeps
// the recipe it got; a newer version of the recipe replaces it, keeping the components the doctor changed by hand.
// `items`: the Stocks items of the sheet's codes and of their components. Changes the lines in place; returns what it did.
function attachFormulas(formulation, items = []) {
  const changes = [];
  if (!formulation?.lines?.length) return changes;
  const byCode = stockCodeMap(items);
  const byId = new Map(items.map((i) => [String(i._id), i]));
  for (const line of formulation.lines) {
    // What the doctor typed for a component while adding the medicine (used once, when its formula comes on the line).
    const typed = line.formulaEdits || [];
    delete line.formulaEdits;
    // The noon-night mix keeps the components of the Formulation Master.
    if (line.components || line.fromHome || line.removed || !line.packed) continue;
    const item = line.stockCode ? byCode.get(String(line.stockCode).toUpperCase()) : null;
    const snap = hasFormula(item) ? snapshotOf(item, byId) : null;
    const factor = snap ? sheetFactor(line.unit, item) : null;
    if (!snap || !snap.components.length || factor == null) {
      if (line.formula) { stripFormula(line); changes.push(`${line.name}: no formula in Stocks now, drawn as one item`); }
      if (snap && factor == null) line.formulaNote = `The formula of ${item.code} is not applied: ${line.unit} cannot be turned into ${item.unit} (set the conversion on the stock item).`;
      else delete line.formulaNote;
      continue;
    }
    delete line.formulaNote;
    const same = line.formula && stockCodes(item).some((c) => codeKey(c) === codeKey(line.formula.code)) && line.formula.version === snap.version && line.formula.factor === factor;
    if (same) continue;
    const kept = new Map([...(line.formulaComponents || []).filter((c) => c.changed), ...typed].map((c) => [c.code, c]));
    const had = Boolean(line.formula);
    if (!had) line.baseQty = Number(line.qty) || 0;
    line.formula = { code: item.code, per: snap.per, unit: snap.unit, version: snap.version, factor };
    line.formulaComponents = snap.components.map((c) => {
      const base = formulaAmount(line, c);
      const hand = kept.get(c.code);
      return hand && Number(hand.qty) !== base ? { ...c, base, qty: Number(hand.qty), changed: true } : { ...c, base, qty: base };
    });
    const total = lineTotal(line);
    if (total !== line.qty) { line.qty = total; if (line.bottles !== undefined && !line.bottlesBy) line.bottles = Math.ceil(total / 100); }
    changes.push(`${line.name}: ${had ? `formula of ${item.code} updated to v${snap.version}` : `components from the formula of ${item.code}`}`);
  }
  return changes;
}

// Tests replace this (never mongoose.connection.readyState itself).
const db = { ready: () => mongoose.connection.readyState === 1 };

// Loads the Stocks items a sheet needs (its medicines and their components) and attaches the recipes.
async function attachStockFormulas(formulation) {
  if (!formulation?.lines?.length || !db.ready()) return [];
  const StockItem = require('../models/StockItem');
  const codes = [...new Set(formulation.lines.map((l) => String(l.stockCode || '').toUpperCase()).filter(Boolean))];
  if (!codes.length) return [];
  const medicines = await StockItem.find({ ...stockCodeQuery(codes), isActive: { $ne: false } }).lean();
  const ids = medicines.filter(hasFormula).flatMap((m) => m.formula.ingredients.map((g) => g.item));
  const components = ids.length ? await StockItem.find({ _id: { $in: ids } }).lean() : [];
  return attachFormulas(formulation, [...medicines, ...components]);
}

// How a quantity of a formula medicine is split over its components (for the Stocks page: stock received, reduced).
function formulaSplit(item, quantity, byId) {
  if (!hasFormula(item)) return [];
  return item.formula.ingredients.map((g) => {
    const component = byId.get(String(g.item));
    return component ? { component, quantity: round(Number(quantity) * Number(g.qty) / Number(item.formula.per)) } : null;
  }).filter((p) => p && p.quantity > 0);
}

module.exports = { oldFormulas, db, round, unitFactor, sheetFactor, hasFormula, snapshotOf, formulaAmount, lineTotal, attachFormulas, attachStockFormulas, formulaSplit };
