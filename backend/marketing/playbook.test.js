import test from "node:test";
import assert from "node:assert/strict";
import { prepareRule, weeklyResearch } from "./services/playbookService.js";
import { requiredRules } from "./services/pipelineService.js";
import LibraryItem from "./models/LibraryItem.js";
import PlaybookRule from "./models/PlaybookRule.js";

const author = { user: { _id: "writer1", role: "writer" }, access: { pplay: "e" } };

test("required rules wait for review even when submitted as approved", () => {
  const rule = { text: " Check source ", required: true, status: "approved" };
  prepareRule(author, rule);
  assert.equal(rule.status, "pending");
  assert.equal(rule.text, "Check source");
  const optional = { required: false };
  prepareRule(author, optional);
  assert.equal(optional.status, "approved");
  const review = { status: "approved" };
  prepareRule({ user: { role: "head" }, access: { pplay: "a" } }, review, rule);
  assert.equal(review.status, "approved");
});

test("editing a rejected requirement resubmits it and approved requirements are protected", () => {
  const existing = { required: true, createdBy: "writer1", status: "rejected" };
  const edit = { text: "Revised" };
  prepareRule(author, edit, existing);
  assert.equal(edit.status, "pending");
  assert.throws(() => prepareRule(author, { active: false }, { ...existing, status: "approved" }), { statusCode: 403 });
  assert.throws(() => prepareRule(author, edit, { ...existing, createdBy: "other" }), { statusCode: 403 });
  assert.throws(() => prepareRule(author, { required: "true" }), { statusCode: 422 });
});

test("weekly research counts the signed-in author's matching findings from Monday IST", async t => {
  t.mock.method(LibraryItem, "find", query => {
    assert.equal(query.createdBy, "writer1");
    assert.equal(query.createdAt.$gte.toISOString(), "2026-12-13T18:30:00.000Z");
    assert.equal(query.createdAt.$lt.toISOString(), "2026-12-20T18:30:00.000Z");
    return { select: () => ({ lean: () => [{ type: "trend" }, { type: "hook" }] }) };
  });
  const result = await weeklyResearch(author.user, "2026-12-19");
  assert.deepEqual(result.find(t => t.type === "trend"), { type: "trend", target: 3, count: 1 });
  assert.equal(result.find(t => t.type === "competitor").count, 0);
});

test("Studio and production query approved shared and platform rules for the matching format", async t => {
  t.mock.method(PlaybookRule, "find", query => ({ lean: () => query }));
  const query = await requiredRules({ platform: "yt", format: "short" }, "script");
  assert.deepEqual(query.platform.$in, ["all", "yt"]);
  assert.equal(query.status, "approved");
  assert.equal(query.active, true);
  assert.equal(query.step, "script");
  assert.ok(query.$or.some(o => o.formats === "reel"));
  assert.ok(query.$or.some(o => o.formats.$size === 0));
});
