import test from "node:test";
import assert from "node:assert/strict";
import ContentItem from "./models/ContentItem.js";
import MonthlyPlan from "./models/MonthlyPlan.js";
import { pendingPlans } from "./services/taskEngine.js";
import { approveStep, sendBack, stepOwner } from "./services/pipelineService.js";

test("My Day shows filled, unapproved plans and handles January's December deadline", async t => {
  t.mock.method(ContentItem, "find", filter => {
    assert.deepEqual(filter, { lane: "plan", month: { $gte: "2026-12" } });
    return { select: () => ({ lean: () => [
      { month: "2026-12", title: "Approved topic" },
      { month: "2027-01", title: "New topic" },
      { month: "2027-01", title: "" },
      { month: "2027-02", title: "  " },
    ] }) };
  });
  t.mock.method(MonthlyPlan, "distinct", (field, filter) => {
    assert.equal(field, "month");
    assert.equal(filter.status, "Approved");
    return ["2026-12"];
  });
  assert.deepEqual(await pendingPlans("2026-12-19"), [
    { month: "2027-01", total: 2, filled: 1, due: "2026-12-07" },
  ]);
});

test("My Day cannot approve an authored piece, skip medical review or omit a YouTube thumbnail", async () => {
  const head = { role: "head", _id: "reviewer" };
  const item = { stage: "sappr", doctorReview: true, author: "writer" };
  assert.equal(stepOwner(item, "sappr", {}), "med");
  await assert.rejects(approveStep(item, head, {}, {}), /Medical review/);
  item.approvals = { med: { at: new Date() } };
  assert.equal(stepOwner(item, "sappr", {}), "head");
  await assert.rejects(approveStep(item, { ...head, _id: "writer" }, {}, {}), /authored/);
  await assert.rejects(approveStep({ ...item, stage: "final", format: "youtube" }, head, {}, {}), /thumbnail/);
});

test("Send back needs feedback, an earlier stage and an authorized reviewer", async () => {
  const item = { stage: "sappr", route: ["topic", "script", "sappr", "edit"] };
  const head = { role: "head" };
  const feedback = { to: "script", reason: "Please revise the intro" };
  await assert.rejects(sendBack(item, head, { ...feedback, reason: "short" }, {}), /10 characters/);
  await assert.rejects(sendBack(item, head, { ...feedback, to: "edit" }, {}), /earlier step/);
  await assert.rejects(sendBack(item, { role: "writer" }, feedback, {}), /approver/);
})
