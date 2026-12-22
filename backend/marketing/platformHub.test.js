import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { once } from "node:events";
import { HubPlatform, mergePlatforms } from "./models/HubPlatform.js";
import TaskCheck from "./models/TaskCheck.js";
import TaskTemplate from "./models/TaskTemplate.js";
import AuditLog from "./models/AuditLog.js";
import taskRoutes from "./routes/taskRoutes.js";
import { periodKey, todayIST } from "./utils/dates.js";
import { platformScores } from "./services/ownerDashboardService.js";

test("default platforms validate and custom platforms reach the owner scorecard", async () => {
  const defaults = mergePlatforms([]);
  assert.equal(defaults.length, 9);
  for (const p of defaults) await new HubPlatform(p).validate();
  const saved = [{ key: "ig", name: "Renamed" }, { key: "custom", name: "New" }];
  const platforms = mergePlatforms(saved);
  assert.equal(platforms.length, 10);
  assert.equal(platforms[0].name, "Renamed");
  const scores = platformScores([{ platform: "custom", frequency: "d" }], [], todayIST(), platforms);
  assert.equal(scores.at(-1).day.total, 1);
});

test("hub shares progress, limits task details by role and protects edits", async t => {
  const query = rows => ({ select() { return this; }, sort() { return this; }, lean: async () => rows });
  t.mock.method(HubPlatform, "find", () => query([]));
  t.mock.method(TaskTemplate, "find", () => query([
    { _id: "a", platform: "ig", frequency: "m", ownerRole: "social" },
    { _id: "b", platform: "ig", frequency: "m", ownerRole: "head" },
  ]));
  t.mock.method(TaskCheck, "find", () => query([
    { template: "a", periodKey: periodKey("m", todayIST()), user: "me" },
    { template: "a", periodKey: periodKey("m", todayIST()), user: "other" },
  ]));
  t.mock.method(HubPlatform, "findOne", async () => null);
  t.mock.method(HubPlatform.prototype, "save", function () { return this.validate(); });
  t.mock.method(AuditLog, "create", async () => {});
  const app = express();
  app.use(express.json(), (req, res, next) => {
    req.user = { _id: "me", role: "social" };
    req.access = { platforms: req.headers.level || "v" };
    next();
  }, taskRoutes);
  const server = app.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const url = "http://127.0.0.1:" + server.address().port + "/platforms";
  const { data } = await (await fetch(url)).json();
  const ig = data.platforms[0];
  assert.deepEqual(ig.scores.m, { total: 2, done: 1 });
  assert.equal(ig.tasks.length, 1);
  assert.equal(ig.tasks[0].mine, true);
  const patch = level => fetch(url + "/ig", {
    method: "PATCH", headers: { level, "content-type": "application/json" },
    body: JSON.stringify({ goal: "New goal" }),
  });
  assert.equal((await patch("v")).status, 403);
  const result = await (await patch("e")).json();
  assert.equal(result.data.item.goal, "New goal");
  assert.equal(result.data.item.kpis.length, ig.kpis.length);
});
