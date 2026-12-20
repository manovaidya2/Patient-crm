import test from "node:test";
import assert from "node:assert/strict";
import { NAV, defaultAccess } from "./config/roles.js";
import { DEFAULT_SETTINGS } from "./config/seedData.js";
import { plans, validPlan } from "./routes/leadWorkspaceRoutes.js";
import { Source, Spend } from "./models/LeadWorkspace.js";

test("Lead Engine navigation and assigned permissions", () => {
  const pages = NAV.find(([group]) => group === "Lead Engine")[1].map(([key]) => key);
  assert.deepEqual(pages, ["track", "engine", "ads", "aplan", "adeng", "budget", "bridge", "smx"]);
  const access = defaultAccess();
  assert.ok(pages.every((page) => access.owner[page] === "e"));
  assert.equal(access.perf.budget, "v");
  assert.equal(access.writer.budget, "n");
});

test("Plans use saved assumptions and validate each channel", () => {
  const settings = plans({ ...DEFAULT_SETTINGS, budget: { avgPkg: 12500 }, engine: { phase: 2 } });
  for (const key of ["engine", "budget", "ads"]) assert.ok(validPlan(key, settings[key]));
  assert.equal(settings.budget.avgPkg, 12500);
  assert.equal(settings.engine.phase, 2);
  assert.equal(validPlan("engine", { ...settings.engine, qualRate: 0 }), false);
  assert.equal(validPlan("engine", { ...settings.engine, mix: {} }), false);
  assert.equal(validPlan("budget", { ...settings.budget, fixed: [{ n: "", v: -1 }] }), false);
  assert.equal(validPlan("ads", { ...settings.ads, fake: 101 }), false);
});
test("Sales feedback and journey costs reject negative figures", () => {
  assert.ok(new Source({ source: "Website", leads: -1 }).validateSync());
  assert.ok(new Spend({ date: "2026-12-21", platform: "Meta", campaign: "Campaign", amount: -1 }).validateSync());
});
