import test from "node:test";
import assert from "node:assert/strict";
import { CHANNEL_KEYS, PLATFORMS, TRACKING_CHECKLIST } from "./config/seedData.js";
import { sampleChannelDays, SAMPLE_TEAM, TELECRM_FUNNEL } from "./config/sampleData.js";
import { ownerSample } from "./services/ownerSampleService.js";
import { addDays } from "./utils/dates.js";

// These tests never connect to MongoDB. If the sample code tried to query a model, mongoose would buffer the call and fail.

test("sample channel days cover the 30 days before today for every channel, and repeat exactly", () => {
  const rows = sampleChannelDays("2026-12-20");
  assert.equal(rows.length, 30 * CHANNEL_KEYS.length);
  const dates = [...new Set(rows.map((r) => r.date))].sort();
  assert.equal(dates[0], addDays("2026-12-20", -30));
  assert.equal(dates.at(-1), addDays("2026-12-20", -1));
  assert.deepEqual(sampleChannelDays("2026-12-20"), rows);
  for (const r of rows.filter((x) => x.channel === "meta")) assert.ok(r.qualified <= r.leads && r.patients <= r.qualified, r.date);
});

test("owner sample has the same shape as the owner page needs", () => {
  const data = ownerSample("2026-12-20");
  assert.equal(data.sample, true);
  assert.equal(data.last30.days, 30);
  assert.equal(data.yesterday.date, "2026-12-19");
  assert.equal(data.ops.platforms.length, PLATFORMS.length);
  assert.equal(data.ops.tracking, TRACKING_CHECKLIST.length);
  assert.equal(data.team.length, SAMPLE_TEAM.length);
  assert.ok(data.flags.every((f) => ["bad", "warn", "info"].includes(f.s) && f.t && f.go));
  assert.equal(data.trend.length, 30);
});

test("funnel groups add up to every TeleCRM stage", () => {
  const data = ownerSample("2026-12-20");
  const total = data.funnel.reduce((sum, g) => sum + g.value, 0);
  assert.equal(total, TELECRM_FUNNEL.reduce((sum, [, n]) => sum + n, 0));
});

test("owner sample is deterministic for the same day", () => {
  assert.deepEqual(ownerSample("2026-12-20"), ownerSample("2026-12-20"));
});
