import test from "node:test";
import assert from "node:assert/strict";
import { leadFunnel, parseStack, stackVersion } from "./services/trackingService.js";

test("funnel separates demo counts and keeps missing and inconsistent stages unassigned", () => {
  const funnel = leadFunnel([
    { leads: 10, stages: { purchased: 2, lost: 8 }, sample: true },
    { leads: 3, stages: { talking: 2 } },
    { leads: 8, patients: 2 },
    { leads: 1, stages: { lost: 3 } },
  ]);
  assert.equal(funnel.total, 22);
  assert.equal(funnel.sampleLeads, 10);
  assert.equal(funnel.counts.purchased, 2);
  assert.equal(funnel.counts.lost, 8);
  assert.equal(funnel.unknown, 10);
  assert.equal(leadFunnel([]).total, 0);
});

test("tracking items preserve order and allow an optional explanation", () => {
  assert.deepEqual(parseStack(" Calls | Measure conversions\r\n\nUTM links\n"), [
    { text: "Calls", why: "Measure conversions", order: 0 },
    { text: "UTM links", why: "", order: 1 },
  ]);
});

test("tracking stack rejects empty, duplicate or oversized submissions", () => {
  for (const value of [undefined, [], "  ", " | Empty", "Form | A\nForm | B", "x".repeat(501)]) {
    assert.equal(parseStack(value), null);
  }
});

test("tracking version changes when another editor updates an item", () => {
  const item = { _id: "utm", updatedAt: new Date(500) };
  assert.notEqual(stackVersion([item]), stackVersion([{ ...item, updatedAt: new Date(501) }]));
});
