import test from "node:test";
import assert from "node:assert/strict";
import { defaultAccess, LANDING, NAV } from "./config/roles.js";
import { DEFAULT_SETTINGS } from "./config/seedData.js";
import { planWork } from "./services/deskService.js";

test("Owner sees My Dashboard between My Desk and My Day", () => {
  const access = defaultAccess();
  const menu = NAV[0][1].filter(([key]) => access.owner[key] !== "n");
  assert.deepEqual(menu.slice(0,4).map(([key]) => key), ["owner","rdesk","home","myday"]);
  assert.equal(access.owner.home, "e");
  assert.equal(access.head.home, "n");
  assert.equal(LANDING.owner, "owner");
});

test("management can open My Desk without changing the default landing page", () => {
  const access = defaultAccess();
  for (const role of ["owner", "head"]) {
    assert.equal(access[role].rdesk, "e");
    assert.equal(LANDING[role], "owner");
  }
  assert.equal(access.partner.rdesk, "n");
});

test("work rolls to the next India date when capacity is reached", () => {
  const edit = { stage: "edit", format: "youtube" };
  const small = { stage: "design", format: "post" };
  const rows = planWork([edit, small, small], DEFAULT_SETTINGS, 4, "2026-12-31", []);
  assert.deepEqual(rows.map(r => r.units), [3, 1, 1]);
  assert.deepEqual(rows.map(r => r.day), ["2026-12-31", "2026-12-31", "2027-01-01"]);
  const large = planWork([edit, small], DEFAULT_SETTINGS, 2, "2026-12-31", []);
  assert.deepEqual(large.map(r => r.day), ["2026-12-31", "2027-01-01"]);
});

test("work cards count only matching checklist items and surface the return reason", () => {
  const task = { stage: "edit", format: "short", platform: "yt", checklist: { edit: ["1", "2"] },
    sendBacks: [{ to: "edit", reason: "Fix captions" }] };
  const rules = [
    { _id: "1", step: "edit", platform: "all" },
    { _id: "2", step: "edit", platform: "ig" },
    { _id: "3", step: "edit", platform: "yt", formats: ["reel"] },
    { _id: "4", step: "edit", platform: "yt", formats: ["blog"] },
  ];
  const [row] = planWork([task], DEFAULT_SETTINGS, 4, "2026-12-19", rules);
  assert.equal(row.required, 2);
  assert.equal(row.checked, 1);
  assert.equal(row.reason, "Fix captions");
});
