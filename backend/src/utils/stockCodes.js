// Stock codes. Old formulation and ledger records keep the code used when they were made (codeAliases).
// Codes are matched loosely (asked 2026-12-08): capitals, spaces, dashes, underscores and dots make no difference, so
// "MEDHYA SIRUP", "medhya-sirup" and "MEDHYA_SIRUP" are all MEDHYA-SIRUP. Where two items match, an item in use wins
// over one switched off or deleted from Stocks.
const SEPARATORS = /[\s\-_.]+/g;
const SEPARATOR_CLASS = '[\\s\\-_.]*';
const codeKey = (code) => String(code ?? '').toUpperCase().replace(SEPARATORS, '');
const stockCodes = (item) => [...new Set([item.code, ...(item.codeAliases || [])].filter(Boolean))];
const inUse = (item) => item.isActive !== false && !item.deletedAt;

// A Map whose keys are loose codes: get / has / set take any spelling of a code.
// When no item in use has the code, an item in use whose NAME is that code in any spelling stands for it (asked
// 2026-12-10: the sheet's MEDHYA-GHRIT is the item named "MEDHYA-GHRIT" whose code is GH-NM-03), when only one does.
class StockCodeMap extends Map {
  constructor() { super(); this.byName = new Map(); }
  get(code) {
    const held = super.get(codeKey(code));
    if (held && inUse(held)) return held;
    return this.byName.get(codeKey(code)) || held;
  }
  has(code) { return super.has(codeKey(code)) || this.byName.has(codeKey(code)); }
  set(code, item) { return super.set(codeKey(code), item); }
}
const nameKeys = (item) => [...new Set([item.name, item.nameHindi].filter(Boolean).map(codeKey).filter(Boolean))];
const stockCodeMap = (items = []) => {
  const map = new StockCodeMap();
  for (const item of items) {
    for (const code of stockCodes(item)) {
      const held = map.get(code);
      if (!held || (!inUse(held) && inUse(item))) map.set(code, item);
    }
  }
  // Names of the items in use; a name two items share stands for neither.
  const seen = new Map();
  items.filter(inUse).forEach((item) => nameKeys(item).forEach((key) => seen.set(key, seen.has(key) && seen.get(key) !== item ? null : item)));
  seen.forEach((item, key) => { if (item) map.byName.set(key, item); });
  return map;
};

// Mongo filter for the items of these codes, in any spelling: the exact codes, plus each code with its letters and
// digits in order and any separators (or none) between and around them.
const escapeChar = (ch) => ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const looseRegex = (code) => {
  const chars = [...codeKey(code)];
  return chars.length ? new RegExp(`^${SEPARATOR_CLASS}${chars.map(escapeChar).join(SEPARATOR_CLASS)}${SEPARATOR_CLASS}$`, 'i') : null;
};
const stockCodeQuery = (codes = []) => {
  const list = [...new Set(codes.filter(Boolean).map(String))];
  const loose = list.map(looseRegex).filter(Boolean);
  return { $or: [{ code: { $in: list } }, { codeAliases: { $in: list } }, ...loose.flatMap((re) => [{ code: re }, { codeAliases: re }, { name: re }, { nameHindi: re }])] };
};

// The one item a code stands for: the item in use when there is one, else the switched-off / deleted one (so a return
// to an old code still lands somewhere and nothing is lost). `Model`: the StockItem model.
async function findStockItem(Model, code) {
  if (!codeKey(code)) return null;
  const found = await Model.find(stockCodeQuery([code]));
  const matches = (found || []).filter((item) => stockCodes(item).some((c) => codeKey(c) === codeKey(code)));
  if (matches.some(inUse)) return matches.find(inUse);
  // No item in use has the code: the one item in use named so (before a switched-off / deleted item with the code).
  const named = (found || []).filter((item) => inUse(item) && nameKeys(item).includes(codeKey(code)));
  return named.length === 1 ? named[0] : matches[0] || null;
}

// A code made from a name, for an item saved without one: "MEDHYA GHRIT" -> MEDHYA-GHRIT, "मेध्य घृत (GH-NM-0)" ->
// GH-NM-0; a name with no Latin letters or digits (Hindi only) gets MED.
const codeFrom = (name) => String(name || '').toUpperCase().normalize('NFKD').replace(/[^A-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'MED';
// The code, or the code with -2, -3 ... when it is taken. `taken`: loose codes (codeKey) already used.
const uniqueCode = (base, taken) => {
  if (!taken.has(codeKey(base))) return base;
  for (let n = 2; ; n += 1) if (!taken.has(codeKey(`${base}-${n}`))) return `${base}-${n}`;
};

module.exports = { codeKey, stockCodes, stockCodeQuery, stockCodeMap, findStockItem, codeFrom, uniqueCode };
