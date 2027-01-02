import { StrategyVersion } from "../models/StrategyVersion.js";

// Strategy approval rules. Each strategy is written and approved on its own. The pure helpers take plain
// objects so they can be tested without MongoDB.

// The Marketing Head's form, in the order of the Business OS Step 1 table.
export const STRATEGY_FIELDS = [
  "strategyPeriod",
  "businessObjectives",
  "targetAudience",
  "positioningMessaging",
  "platformStrategy",
  "campaignPriorities",
  "contentDirection",
  "proposedBudget",
  "successMetrics",
  "expectedActions",
];
export const STRATEGY_LABEL = {
  title: "Strategy name",
  strategyPeriod: "Strategy Period",
  businessObjectives: "Business Objectives",
  targetAudience: "Target Audience",
  positioningMessaging: "Positioning & Messaging",
  platformStrategy: "Platform Strategy",
  campaignPriorities: "Campaign Priorities",
  contentDirection: "Content Direction",
  proposedBudget: "Proposed Budget",
  successMetrics: "Success Metrics",
  expectedActions: "Expected Actions",
};
// Everything a submitted strategy must have: its name and the ten form fields.
export const REQUIRED = ["title", ...STRATEGY_FIELDS];
export const MIN_REASON = 10;
const MAX_TEXT = 3000;
const MAX_TITLE = 200;
// An approved strategy can be edited too: the change goes through approval on the same record.
const EDITABLE = ["Draft", "Sent Back", "Approved"];

// Head's content from a request body. Only fields that are present are read; unknown keys are ignored.
// Returns { content } or { error }.
export function cleanContent(body = {}) {
  const content = {};
  for (const k of REQUIRED) {
    if (!(k in body)) continue;
    const v = body[k] == null ? "" : String(body[k]).trim();
    const max = k === "title" ? MAX_TITLE : MAX_TEXT;
    if (v.length > max) return { error: `${STRATEGY_LABEL[k]} must be ${max} characters or fewer.` };
    content[k] = v;
  }
  return { content };
}

// Owner's send-back reason. Returns { reason } or { error }.
export function cleanReason(value) {
  const reason = value == null ? "" : String(value).trim();
  if (reason.length < MIN_REASON) return { error: `Give a reason of at least ${MIN_REASON} characters so the Head knows what to change.` };
  if (reason.length > MAX_TEXT) return { error: `The reason must be ${MAX_TEXT} characters or fewer.` };
  return { reason };
}

export const missingFields = (v) => REQUIRED.filter((k) => !String(v?.[k] ?? "").trim());

// Is this action allowed on one strategy? Returns { ok: true } or { ok: false, status, message }.
export function checkTransition(strategy, action) {
  const status = strategy?.status;
  const fail = (code, message) => ({ ok: false, status: code, message });
  const notEditable = `This strategy is ${String(status).toLowerCase()}, so it cannot be changed right now.`;
  switch (action) {
    case "create":
      return { ok: true };
    case "save":
    case "submit":
      return EDITABLE.includes(status) ? { ok: true } : fail(409, notEditable);
    case "approve":
    case "sendback":
      return status === "Pending Approval" ? { ok: true } : fail(409, "This strategy is not waiting for approval.");
    case "delete":
      // Any strategy can be deleted; planning reads the list again, so it closes if no approved strategy is left.
      return { ok: true };
    default:
      return fail(400, "Unknown action.");
  }
}

// Editing an approved strategy takes it back to draft on the same record; it is approved again only when the Owner approves the new text.
export function reopenForApproval(strategy, user) {
  if (strategy.status !== "Approved") return;
  strategy.status = "Draft";
  strategy.reason = "";
  strategy.changedAfterApproval = true;
  strategy.log.push(logEntry(user, "Changed after approval", "Needs approval again before the change goes live."));
}

// Planning gate: final plan approval and the execution tasks it releases wait until at least one strategy is approved.
// Before any strategy exists, planning works as it did before. Strategies still in review do not block approved ones.
export function planningGate(list) {
  if (!list.length) return { open: true, message: "No strategy has been started, so planning runs as before." };
  const approved = list.filter((s) => s.status === "Approved").length;
  if (approved)
    return { open: true, message: `${approved} ${approved === 1 ? "strategy is" : "strategies are"} approved. Planning is open.` };
  return {
    open: false,
    message:
      "No strategy is approved yet. Drafting is allowed, but plans cannot get final approval or release execution tasks until the Owner approves a strategy.",
  };
}

export const logEntry = (user, action, note = "") => ({ action, by: user._id, byName: user.name, at: new Date(), note });

// Strategy number for a new strategy: one more than the highest.
export async function nextVersion() {
  const top = await StrategyVersion.findOne().sort("-version").select("version").lean();
  return (top?.version || 0) + 1;
}

// Planning gate computed from the database, for the plan routes.
export async function planningNow() {
  return planningGate(await StrategyVersion.find().select("status").lean());
}

const view = (v) => ({
  id: String(v._id),
  version: v.version,
  title: v.title || "",
  status: v.status,
  revisionOf: v.revisionOf ? String(v.revisionOf) : null,
  ...Object.fromEntries(STRATEGY_FIELDS.map((k) => [k, v[k] || ""])),
  reason: v.reason || "",
  changedAfterApproval: !!v.changedAfterApproval,
  submittedAt: v.submittedAt || null,
  decidedAt: v.decidedAt || null,
  log: (v.log || []).slice(-8).map((e) => ({ action: e.action, byName: e.byName, at: e.at, note: e.note || "" })),
});

// Everything the Strategy page and Owner Dashboard need in one call. Superseded strategies are kept out of the list.
export async function strategyState() {
  const [list, all] = await Promise.all([
    StrategyVersion.find({ status: { $ne: "Superseded" } }).sort("-version").lean(),
    StrategyVersion.find().select("status").lean(),
  ]);
  const gate = planningGate(all);
  const count = (s) => list.filter((x) => x.status === s).length;
  return {
    strategies: list.map(view),
    planning: { open: gate.open, message: gate.message },
    counts: { draft: count("Draft"), pending: count("Pending Approval"), sentBack: count("Sent Back"), approved: count("Approved") },
  };
}
