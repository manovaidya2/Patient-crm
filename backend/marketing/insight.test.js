import test from "node:test";
import assert from "node:assert/strict";
import { monthsTo, outcomes } from "./services/insightService.js";
import Insight from "./models/Insight.js";

test("Outcomes crosses year boundaries and preserves empty months", () => {
  const months = monthsTo("2026-01-02");
  assert.deepEqual(months, ["2025-11", "2025-12", "2026-01"]);
  const [empty, previous, current] = outcomes(
    [
      { date: "2025-12-30", leads: 5, spend: 100 },
      { date: "2026-01-01", leads: 10, qualified: 3, spend: 300, patients: 2 },
      { date: "2026-01-01", leads: 2, qualified: 1, spend: 100 },
    ],
    months,
    { avgPkg: 1000, fixed: [{ v: 80 }, { v: 20 }] }
  );
  assert.equal(empty.cpql, null);
  assert.equal(previous.cpp, null);
  assert.equal(current.leads, 12);
  assert.equal(current.cpql, 100);
  assert.equal(current.cpp, 200);
  assert.equal(current.revenue, 2000);
  assert.equal(current.romc, 4);
  assert.equal(outcomes([], months, { avgPkg: 0, fixed: [] })[0].romc, null);
});

test("Insight log validates dates and decision fields", () => {
  const row = new Insight({ ins: "Review", createdBy: "123456789012345678901234", due: "2028-02-29" });
  assert.equal(row.validateSync(), undefined);
  assert.equal(row.st, "Planned");
  assert.equal(row.dt, "Test");
  row.set({ ins: " ", due: "2026-02-29", dt: "Skip", st: "Invalid", ow: "unknown" });
  assert.deepEqual(Object.keys(row.validateSync().errors).sort(), ["dt", "due", "ins", "ow", "st"]);
});
