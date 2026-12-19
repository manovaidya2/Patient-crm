import LibraryItem from "../models/LibraryItem.js";
import { addDays, mondayOf, todayIST } from "../utils/dates.js";

export const researchTargets = {
  seo: { keyword: 5 },
  social: { audience: 3 },
  writer: { "platform change": 2, trend: 3, competitor: 3 },
  video: { "editing style": 3, thumbnail: 2, hook: 2 },
  editor: { "editing style": 3, hook: 2 },
  perf: { finding: 5 },
};

export async function weeklyResearch(user, today = todayIST()) {
  const week = mondayOf(today);
  const targets = researchTargets[user.role];
  if (!targets) return [];
  const rows = await LibraryItem.find({
    kind: "research", createdBy: user._id,
    createdAt: { $gte: new Date(week + "T00:00:00+05:30"), $lt: new Date(addDays(week, 7) + "T00:00:00+05:30") },
  }).select("type").lean();
  return Object.entries(targets).map(([type, target]) => ({
    type, target, count: rows.filter((r) => type === "finding" || r.type === type).length,
  }));
}

export function prepareRule(req, body, existing) {
  if (body.text !== undefined) body.text = String(body.text ?? "").trim();
  if (body.required !== undefined && typeof body.required !== "boolean")
    throw Object.assign(new Error("Required must be a checkbox value."), { statusCode: 422 });
  const reviewer = req.access.pplay === "a" || (["owner", "head"].includes(req.user.role) && req.access.approve === "a");
  if (reviewer) return;
  if (existing && String(existing.createdBy) !== String(req.user._id))
    throw Object.assign(new Error("Only the author or a reviewer can change this rule."), { statusCode: 403 });
  if (existing?.required && existing.status === "approved")
    throw Object.assign(new Error("A reviewer must update approved requirements."), { statusCode: 403 });
  body.status = (body.required ?? existing?.required) ? "pending" : "approved";
}
