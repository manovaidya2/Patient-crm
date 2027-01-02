import test from "node:test";
import assert from "node:assert/strict";
import { checkTransition, cleanContent, cleanReason, missingFields, planningGate, reopenForApproval } from "./services/strategyApprovalService.js";

// These tests never connect to MongoDB: they only exercise the pure approval rules.

const full = {
  title: "Autism early signs push",
  strategyPeriod: "Jan to Mar 2027",
  businessObjectives: "Leads, appointments",
  targetAudience: "Parents of autistic children",
  positioningMessaging: "Neuro-Ayurveda with a clear plan",
  platformStrategy: "Meta, Google, SEO",
  campaignPriorities: "Early signs reels, one test",
  contentDirection: "Three pillars, weekly topics",
  proposedBudget: "70% Meta, 20% Google, 10% test",
  successMetrics: "Qualified leads, CPQL",
  expectedActions: "Ads, content, SEO",
};
const s = (status, extra = {}) => ({ version: 2, status, ...full, ...extra });

test("a new strategy can always be created", () => {
  assert.equal(checkTransition(null, "create").ok, true);
});

test("drafts, sent-back and approved strategies can be edited and submitted; pending ones cannot", () => {
  for (const status of ["Draft", "Sent Back", "Approved"]) {
    assert.equal(checkTransition(s(status), "save").ok, true, status);
    assert.equal(checkTransition(s(status), "submit").ok, true, status);
  }
  assert.equal(checkTransition(s("Pending Approval"), "save").ok, false);
  assert.equal(checkTransition(s("Pending Approval"), "submit").ok, false);
});

test("an approved strategy goes back to draft on the same record when it is changed", () => {
  const st = s("Approved", { log: [] });
  reopenForApproval(st, { _id: "u", name: "Head" });
  assert.equal(st.status, "Draft");
  assert.equal(st.changedAfterApproval, true);
  assert.equal(st.log.length, 1);
  const d = s("Draft", { log: [] });
  reopenForApproval(d, { _id: "u", name: "Head" });
  assert.equal(d.status, "Draft");
  assert.equal(d.log.length, 0);
});

test("only a pending strategy can be approved or sent back", () => {
  assert.equal(checkTransition(s("Pending Approval"), "approve").ok, true);
  assert.equal(checkTransition(s("Pending Approval"), "sendback").ok, true);
  for (const status of ["Draft", "Sent Back", "Approved"]) {
    assert.equal(checkTransition(s(status), "approve").status, 409, status);
    assert.equal(checkTransition(s(status), "sendback").status, 409, status);
  }
});

test("submission lists every empty field, including the strategy name", () => {
  assert.deepEqual(missingFields(full), []);
  assert.deepEqual(missingFields({ ...full, title: " ", targetAudience: "  ", proposedBudget: undefined }), ["title", "targetAudience", "proposedBudget"]);
  assert.equal(missingFields({}).length, 11, "a new strategy needs its name and all ten fields");
});

test("send-back needs a reason of at least 10 characters", () => {
  assert.ok(cleanReason("too short").error);
  assert.equal(cleanReason("  Add the budget split  ").reason, "Add the budget split");
  assert.ok(cleanReason("x".repeat(3001)).error);
  assert.ok(cleanReason(undefined).error);
});

test("cleanContent reads only the fields sent, trims them, and limits the name to 200 characters", () => {
  assert.deepEqual(cleanContent({ businessObjectives: "  Leads  ", other: "ignored" }), { content: { businessObjectives: "Leads" } });
  assert.deepEqual(cleanContent({ proposedBudget: null }), { content: { proposedBudget: "" } });
  assert.ok(cleanContent({ businessObjectives: "x".repeat(3001) }).error);
  assert.ok(cleanContent({ title: "x".repeat(201) }).error);
});

test("planning opens once any strategy is approved; strategies still in review do not block it", () => {
  assert.equal(planningGate([]).open, true, "no strategy yet: planning runs as before");
  assert.equal(planningGate([s("Approved"), s("Pending Approval")]).open, true);
  assert.match(planningGate([s("Approved"), s("Draft")]).message, /1 strategy is approved/);
  const closed = planningGate([s("Draft"), s("Pending Approval"), s("Sent Back")]);
  assert.equal(closed.open, false);
  assert.match(closed.message, /No strategy is approved yet/);
});

test("the Owner can delete a strategy in any state, approved included", () => {
  for (const status of ["Draft", "Pending Approval", "Sent Back", "Approved"]) {
    assert.equal(checkTransition(s(status), "delete").ok, true, status);
  }
});
