import test from "node:test";
import assert from "node:assert/strict";
import { platformScores } from "./services/ownerDashboardService.js";
import { leadConsistency, summarizeChannelRows } from "./services/kpiService.js";

test("platform counts use the current India day and week, ignore failed checks and count each task once", () => {
  const templates = [
    { _id: "post", platform: "ig", frequency: "d" },
    { _id: "plan", platform: "ig", frequency: "w" },
    { _id: "respond", platform: "ig", frequency: "d" },
    { _id: "upload", platform: "yt", frequency: "w" },
  ];
  const checks = [
    { template: "post", periodKey: "D2026-12-19" },
    { template: "post", periodKey: "D2026-12-19" },
    { template: "plan", periodKey: "W2026-12-14" },
    { template: "respond", periodKey: "D2026-12-18" },
    { template: "respond", periodKey: "D2026-12-19", verification: "fail" },
    { template: "upload", periodKey: "W2026-12-07" },
  ];
  const scores = platformScores(templates, checks, "2026-12-19");
  const ig = scores.find(p => p.key === "ig");
  assert.deepEqual(ig.day, { done: 1, total: 2 });
  assert.deepEqual(ig.week, { done: 1, total: 1 });
  assert.deepEqual(scores.find(p => p.key === "yt").week, { done: 0, total: 1 });
});

test("missing lead days are distinct from zero qualified leads", () => {
  assert.equal(summarizeChannelRows([]).totals.qualAvg, null);
  const { days, totals } = summarizeChannelRows([{ date: "2026-12-05", qualified: 0 }]);
  assert.equal(totals.qualAvg, 0);
  assert.equal(leadConsistency(days), null);
});
