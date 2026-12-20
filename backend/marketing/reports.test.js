import test from "node:test";
import assert from "node:assert/strict";
import { buildReports } from "./services/reportService.js";
import { addDays } from "./utils/dates.js";

const today = "2026-12-20";
const settings = { targetQualPerDay: 60, metaShareCap: 70 };
const context = { done: 7, total: 12, experiments: ["Ad timing"], posted: 5, flags: ["Check tracking"] };
const row = (days, channel = "meta", qualified = 10) => ({
  date: addDays(today, -days),
  channel,
  qualified,
  spend: 150,
  leads: 20,
  fake: 2,
  appointments: 3,
  patients: 1,
});
test("daily report uses the most recent logged date and all six channels", () => {
  const reports = buildReports([row(1), row(3), row(1, "seo", 5)], settings, context, today);
  assert.match(reports.daily, /Sat, 19 Dec/);
  assert.match(reports.daily, /Leads: 40 \| Qualified: 15 \(38%\)/);
  assert.match(reports.daily, /Cost per qualified lead: ₹20/);
  assert.match(reports.daily, /SEO & Google organic: 5/);
  assert.match(reports.daily, /Seminars & events: 0/);
  assert.match(reports.daily, /Platform tasks done today: 7 of 12/);
  assert.match(reports.daily, /Check tracking/);
});
test("weekly report compares seven recorded days with the previous seven", () => {
  const rows = Array.from({ length: 14 }, (_, i) => row(i * 2, "google", i < 7 ? 10 : 5));
  const { weekly } = buildReports(rows, settings, context, today);
  assert.match(weekly, /Qualified leads: 70 \(previous week 35\)/);
  assert.match(weekly, /67% · range 5 to 10/);
  assert.match(weekly, /Experiments running: Ad timing/);
  assert.match(weekly, /Content posted this week: 5/);
});
test("monthly report excludes older rows and calculates channel shares and cost", () => {
  const rows = Array.from({ length: 31 }, (_, i) => row(i));
  rows.push(row(4, "events"));
  const { monthly } = buildReports(rows, settings, context, today);
  assert.match(monthly, /Leads: 620 \| Qualified: 310/);
  assert.match(monthly, /Meta Ads: 600 leads, 300 qualified/);
  assert.match(monthly, /Meta share of leads: 97% \(limit 70%\)/);
  assert.match(monthly, /Cost per patient: ₹150/);
});
test("empty and zero-denominator reports never produce a non-finite cost", () => {
  const empty = buildReports([]);
  assert.equal(empty.empty, true);
  assert.equal(empty.weekly, "No data yet. Enter daily numbers first.");
  const reports = buildReports([{ ...row(8), leads: 0, qualified: 0, patients: 0 }], settings, context, today);
  for (const text of [reports.daily, reports.weekly, reports.monthly]) {
    assert.doesNotMatch(text, /NaN|Infinity/);
    assert.match(text, /Cost per qualified lead: —/);
  }
  assert.ok(reports.daily.split("Flags:\n")[1].split("\n").length <= 5);
});
