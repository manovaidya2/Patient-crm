// The formulation sheet and Stocks, worked out in the browser while the sheet is being edited: the components of a
// medicine that has a formula in Stocks (Combined Formulation), and everything the sheet will draw from stock.
// The same rules as the server (backend utils/stockFormula.js, constants/formulationMaster.js stockNeeds).

// A weight adds to a weight (g, kg, mg) and a volume to a volume (ml, litre). ml is for liquids and g for solid
// material, never the same; counts (tablet, spoon, drop, piece) are not added to a total either.
export const UNIT_SIZE = { g: ['mass', 1], kg: ['mass', 1000], mg: ['mass', 0.001], ml: ['volume', 1], litre: ['volume', 1000] };
export const unitFactor = (from, to) => { if (from === to) return 1; const a = UNIT_SIZE[from]; const b = UNIT_SIZE[to]; return a && b && a[0] === b[0] ? a[1] / b[1] : null; };
export const round3 = (v) => Math.round(v * 1000) / 1000;
// Codes match loosely, as on the server: capitals, spaces, dashes, underscores and dots make no difference.
export const codeKey = (code) => String(code ?? '').toUpperCase().replace(/[\s\-_.]+/g, '');
export const hasFormula = (line) => Boolean(line?.formula && line.formulaComponents?.length);

// The quantity the formula is applied to (the medicine's total can be more, when a component was raised).
export const formulaBase = (line, lineDraft = {}) => { const typed = lineDraft.qty; return typed !== undefined && typed !== '' && Number(typed) >= 0 ? Number(typed) : Number(line.baseQty ?? line.qty) || 0; };
const formulaQtyOf = (line, component, base) => round3(base * line.formula.factor * component.per / line.formula.per);

// What each component box shows now: typed here, else what the doctor changed before, else the formula.
export function formulaRows(line, lineDraft = {}) {
  const base = formulaBase(line, lineDraft);
  return line.formulaComponents.map((c) => {
    const formulaQty = formulaQtyOf(line, c, base);
    const typed = lineDraft.formulaComponents?.[c.code];
    const shown = typed === null ? formulaQty : typed !== undefined ? typed : c.changed ? c.qty : formulaQty;
    const value = shown === '' ? formulaQty : Number(shown);
    // Whether a change of this component can be added to the medicine's total (grams are not added to millilitres).
    return { ...c, formulaQty, shown, value, changed: value !== formulaQty, adds: unitFactor(c.unit, line.formula.unit) != null };
  });
}

// The medicine's total: the quantity the formula is applied to, plus what was added to a component of its own kind of
// unit, plus every extra component of that kind.
export function formulaTotal(line, lineDraft = {}) {
  const toSheet = (qty, unit) => { const f = unitFactor(unit, line.formula.unit); return f == null ? 0 : (qty * f) / line.formula.factor; };
  let total = formulaBase(line, lineDraft);
  formulaRows(line, lineDraft).forEach((c) => { total += toSheet(c.value - c.formulaQty, c.unit); });
  (lineDraft.extraComponents ?? line.extraComponents ?? []).forEach((c) => { total += toSheet(Number(c.qty) || 0, c.unit); });
  return Math.round(Math.max(total, 0) * 10000) / 10000;
}

// How many stock units of the medicine one sheet unit is (spoon and drop use the item's own conversion).
export const sheetFactor = (unit, item) => (unit === item.unit ? 1
  : unit === 'spoon' && item.unit === 'g' && Number(item.gramsPerSpoon) > 0 ? Number(item.gramsPerSpoon)
    : unit === 'drop' && item.unit === 'ml' && Number(item.dropsPerMl) > 0 ? 1 / Number(item.dropsPerMl) : unitFactor(unit, item.unit));

// A medicine being added ("Add medicine") that has a formula in Stocks, as a sheet line: its components are worked
// out right there from the quantity typed, before it is saved. Null when the picked item has no formula.
export function addedFormulaLine(add, options) {
  const item = add.stockCode ? options.find((o) => codeKey(o.code) === codeKey(add.stockCode)) : null;
  if (!item?.formula) return null;
  const factor = sheetFactor(add.unit, item);
  if (factor == null) return { item, note: `The formula of ${item.code} is counted in ${item.unit}: choose a unit that can be turned into ${item.unit}, or its components will not come on the sheet.` };
  const qty = Number(add.qty) > 0 ? Number(add.qty) : 0;
  return { item, line: { unit: add.unit, qty, baseQty: qty, formula: { code: item.code, per: item.formula.per, unit: item.unit, version: item.formula.version, factor }, formulaComponents: item.formula.ingredients.map((g) => ({ code: g.code, name: g.name, unit: g.unit, per: g.qty })) } };
}

const BOTTLE_CODE = 'BT-100';
const bottlesFor = (ml) => Math.ceil(ml / 100);
const numberOr = (value, fallback) => (value !== undefined && value !== '' && value !== null && Number.isFinite(Number(value)) ? Number(value) : Number(fallback) || 0);

// Everything the sheet draws from stock as it stands in "Edit sheet" (saved lines + what is typed + medicines being
// added): one row per stock item, with what is in stock now and what will be left.
// `options`: the job's stock options [{ code, aliases, name, kind, unit, available, gramsPerSpoon, dropsPerMl, formula }].
// Returns { rows, fresh } - fresh: medicines typed by name that are not in Stocks yet.
export function sheetStockNeeds({ lines = [], draft = {}, adds = [], options = [] }) {
  const byCode = new Map();
  options.forEach((o) => [o.code, ...(o.aliases || [])].forEach((c) => { if (!byCode.has(codeKey(c))) byCode.set(codeKey(c), o); }));
  // No item with the code: the one item named so (any spelling), as on the server.
  const named = new Map();
  options.forEach((o) => [...new Set([o.name, o.nameHindi].filter(Boolean).map(codeKey))].forEach((k) => named.set(k, named.has(k) && named.get(k) !== o ? null : o)));
  named.forEach((o, k) => { if (o && !byCode.has(k)) byCode.set(k, o); });
  const needs = [];
  const fresh = [];
  const push = (code, name, qty, unit, forName, formulaOf = '') => { if (code && qty > 0) needs.push({ code: String(code).toUpperCase(), key: codeKey(code), name, qty: Number(qty), unit, for: forName, formulaOf }); };

  for (const l of lines) {
    const d = draft[l.key] || {};
    if ((d.removed ?? Boolean(l.removed)) || !(d.packed ?? l.packed) || l.fromHome) continue;
    const name = d.name ?? l.name;
    if (l.components) {
      // The noon-night mix: each component as its box says.
      l.components.forEach((c) => push(c.code, d.components?.[c.code]?.name ?? c.name, numberOr(d.components?.[c.code]?.qty, c.qty), c.unit, name));
    } else {
      const code = l.added ? (d.stockCode ?? l.stockCode ?? '') : (l.stockCode || '');
      // A medicine moved to another Stocks item gets that item's formula when the sheet is saved.
      const formula = hasFormula(l) && code === (l.stockCode || '');
      const qty = formula ? formulaTotal(l, d) : numberOr(d.qty, l.qty);
      if (code) push(code, name, qty, l.unit, name);
      else if (qty > 0) fresh.push({ name, qty, unit: l.unit, saved: true });
      if (formula) formulaRows(l, d).forEach((c) => push(c.code, c.name, c.value, c.unit, name, code));
      if (l.bottles !== undefined) push(BOTTLE_CODE, 'BT-100 bottle', qty !== Number(l.qty) ? bottlesFor(qty) : Number(l.bottles), 'piece', name);
    }
    (d.extraComponents ?? l.extraComponents ?? []).forEach((c) => push(c.code, c.name, Number(c.qty) || 0, c.unit, name));
  }

  for (const a of adds) {
    const name = String(a.name || '').trim();
    if (!name) continue;
    const formula = addedFormulaLine(a, options);
    const lineDraft = { qty: a.qty, formulaComponents: a.formulaComponents, extraComponents: a.extraComponents };
    const qty = formula?.line ? formulaTotal(formula.line, lineDraft) : Number(a.qty) > 0 ? Number(a.qty) : 0;
    const code = a.stockCode || a.ghritVariantCode || '';
    if (code) push(code, name, qty, a.unit, name);
    else if (qty > 0) fresh.push({ name, qty, unit: a.unit });
    if (formula?.line) formulaRows(formula.line, lineDraft).forEach((c) => push(c.code, c.name, c.value, c.unit, name, code));
    if (a.ghritVariantCode) push(BOTTLE_CODE, 'BT-100 bottle', bottlesFor(qty), 'piece', name);
    (a.extraComponents || []).forEach((c) => push(c.code, c.name, Number(c.qty) || 0, c.unit, name));
  }

  // The same item used by several medicines is one row.
  const merged = new Map();
  for (const n of needs) {
    const item = byCode.get(n.key) || null;
    const key = item ? item.code : n.code;
    const row = merged.get(key) || { code: key, name: item?.name || n.name, kind: item?.kind || '', unit: n.unit, qty: 0, for: [], item, formulaOf: '' };
    // Two medicines can write the same item in different units; the first one's unit is shown.
    if (n.unit === row.unit) row.qty = round3(row.qty + n.qty); else row.mixedUnits = true;
    if (!row.for.includes(n.for)) row.for.push(n.for);
    if (n.formulaOf && !row.formulaOf) row.formulaOf = n.formulaOf;
    merged.set(key, row);
  }
  const rows = [...merged.values()].map((row) => {
    const { item } = row;
    if (!item) return { ...row, status: 'missing', stockUnit: '', available: null, needInStock: null, after: null };
    const factor = row.unit === item.unit ? 1 : row.unit === 'spoon' && item.unit === 'g' && Number(item.gramsPerSpoon) > 0 ? Number(item.gramsPerSpoon) : row.unit === 'drop' && item.unit === 'ml' && Number(item.dropsPerMl) > 0 ? 1 / Number(item.dropsPerMl) : null;
    const available = Number(item.available) || 0;
    // Like the stock check: a unit that cannot be turned into the stock unit is entered by hand at preparation.
    if (factor == null || row.mixedUnits) return { ...row, status: 'manual', stockUnit: item.unit, available, needInStock: null, after: null };
    const needInStock = Math.round(row.qty * factor * 100) / 100;
    const after = Math.round((available - needInStock) * 100) / 100;
    return { ...row, status: after < 0 ? 'short' : 'ok', stockUnit: item.unit, available, needInStock, after };
  });
  return { rows, fresh };
}
