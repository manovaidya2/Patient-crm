import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import router, { canSeePerson } from "./routes/performanceRoutes.js";
import { performanceIndex, quarterOf, progress } from "./services/performanceService.js";
import User from "./models/User.js";
import Entry from "./models/PerformanceEntry.js";
import AuditLog from "./models/AuditLog.js";

const account = role => ({ _id: new mongoose.Types.ObjectId(), role });
const owner = account("owner"), head = account("head"), editor = account("editor");

test("staff see themselves, managers see staff, head cannot see owner", () => {
  assert.ok(canSeePerson(editor,editor));
  assert.ok(canSeePerson(owner,editor));
  assert.ok(canSeePerson(head,editor));
  assert.equal(canSeePerson(editor,head),false);
  assert.equal(canSeePerson(head,owner),false);
});

test("quarter, decreasing targets, approved growth and default weights", () => {
  const today = "2026-04-01";
  assert.equal(quarterOf(today),"2026-Q2");
  const goal = { results: [{ start: 20, target: 10, current: 15 }] };
  assert.equal(progress(goal),50);
  const metrics = performanceIndex({ today, joined: today, settings: {}, tasks: [], reports: [],
    card: { score: 80, user: editor }, departmentGoals: [goal],
    entries: ["approved","pending"].map(status => ({ kind: "growth", status, points: 10, createdAt: new Date(today) })) });
  assert.equal(metrics.points,10);
  assert.equal(metrics.okr,50);
  assert.equal(metrics.index,74);
});

test("review creation checks subject and role before saving and auditing", async t => {
  const handler = router.stack.find(s => s.route?.path === "/entries" && s.route.methods.post).route.stack.at(-1).handle;
  t.mock.method(User,"findOne",() => ({ select: () => ({ lean: async () => editor }) }));
  const save = t.mock.method(Entry,"create",async data => {
    const item = new Entry(data);
    await item.validate();
    return item;
  });
  const audit = t.mock.method(AuditLog,"create",async () => {});
  const submit = (user,fields={}) => new Promise((resolve,reject) => handler({ user, body: {
    person:String(editor._id), title:"Monthly review", notes:"On track", behaviour:82, kind:"review", ...fields,
  } },{ status(code){ assert.equal(code,201); return this; }, json:resolve },reject));
  await assert.rejects(submit(editor),{statusCode:403});
  await assert.rejects(submit(account("editor")),{statusCode:403});
  await assert.rejects(submit(head,{kind:"incentive",amount:100}),{statusCode:403});
  await assert.rejects(submit(owner,{person:{}}),{statusCode:422});
  assert.equal(save.mock.callCount(),0);
  assert.equal((await submit(head,{hike:10})).data.item.hike,undefined);
  const {data:{item}} = await submit(owner,{hike:10});
  assert.equal(item.hike,10);
  assert.equal(item.behaviour,82);
  assert.equal(audit.mock.callCount(),2);
});
