// Units that turn into each other by themselves: weight (g, kg, mg) and volume (ml, litre). g and ml never do
// (user, 2026-12-07: "ml alag hain gram alag hain").
const UNIT_SIZE = { g: ['weight', 1], kg: ['weight', 1000], mg: ['weight', 0.001], ml: ['volume', 1], litre: ['volume', 1000] };

// How many `to` units one `from` unit is when the units say it (1 kg = 1000 g); null when someone has to tell it (1 tablet = ? g).
const unitFactor = (from, to) => {
  if (from === to) return 1;
  const a = UNIT_SIZE[from]; const b = UNIT_SIZE[to];
  return a && b && a[0] === b[0] ? a[1] / b[1] : null;
};

// How many stock units of `item` one sheet unit is: the same unit, spoon / drop by the item's own size, or kg -> g.
const sheetToStock = (unit, item) => (unit === item.unit ? 1
  : unit === 'spoon' && item.unit === 'g' && Number(item.gramsPerSpoon) > 0 ? Number(item.gramsPerSpoon)
    : unit === 'drop' && item.unit === 'ml' && Number(item.dropsPerMl) > 0 ? 1 / Number(item.dropsPerMl)
      : unitFactor(unit, item.unit));

module.exports = { UNIT_SIZE, unitFactor, sheetToStock };
