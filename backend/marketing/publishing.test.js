import test from "node:test";
import assert from "node:assert/strict";
import { NAV, defaultAccess } from "./config/roles.js";
import { groups, tables, records } from "./models/Publishing.js";

test("Owner operating menu follows the page reference and retains task verification", () => {
  const pages = NAV.find(([group]) => group === "Operating system")[1].map(([key])=>key);
  assert.deepEqual(pages, ["team","training","sops","approve","assets","tech","connect","scale","activity","access","settings","verify"]);
  const access = defaultAccess();
  for (const key of pages) assert.ok(["v","e","a"].includes(access.owner[key]), key);
  assert.equal(access.writer.sops,"v");
  assert.equal(access.writer.training,"n");
  assert.equal(access.head.access,"v");
  assert.equal(access.head.settings,"v");
});

test("Operating tables enforce owner roles, workflow stages and feedback ratings", () => {
  assert.ok(new records.tech({st:"Released"}).validateSync().errors.st);
  assert.ok(new records.asset({ow:"unknown"}).validateSync().errors.ow);
  assert.ok(new records.fbk({rt:6}).validateSync().errors.rt);
  assert.equal(new records.integ({n:"CRM",freq:"Daily",st:"Manual only",ow:"head"}).validateSync(),undefined);
});

test("Content & platforms has all 16 owner links in reference order", () => {
  const pages = NAV.find(([group]) => group === "Content & platforms")[1].map(([key]) => key);
  assert.deepEqual(pages, [
    "content", "wdesk", "cauto", "cstrat", "cplan", "cprod", "pplay", "orgeng",
    "platforms", "social", "seo", "seoap", "trust", "orm", "pr", "growth",
  ]);
  const access = defaultAccess();
  for (const key of pages) assert.ok(["v", "e", "a"].includes(access.owner[key]), key);
  for (const role of Object.values(access)) {
    assert.equal(role.seoap, role.seo);
    assert.equal(role.cauto, role.wdesk === "a" ? "v" : role.wdesk);
  }
});

test("Each publishing table has exactly one page and every column is persisted", () => {
  assert.deepEqual(Object.values(groups).flat().sort(), Object.keys(tables).sort());
  for (const [key, table] of Object.entries(tables)) {
    for (const [field] of table.cols) assert.ok(records[key].schema.path(field), key + "." + field);
  }
});

test("Publishing records enforce rating, pipeline stage and nonnegative social totals", () => {
  const review = { d: "2026-12-20", pl: "Google", sent: "Positive", st: "New", ow: "social" };
  assert.equal(new records.orm({ ...review, rt: 5 }).validateSync(), undefined);
  assert.ok(new records.orm({ ...review, rt: 6 }).validateSync().errors.rt);
  assert.ok(new records.prpipe({ st: "Closed" }).validateSync().errors.st);
  assert.ok(new records.soc({ fol: -1 }).validateSync().errors.fol);
});
