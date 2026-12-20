import express from "express";
import { groups, tables, records } from "../models/Publishing.js";
import Setting from "../models/Setting.js";
import Partner from "../models/Partner.js";
import TaskTemplate from "../models/TaskTemplate.js";
import TaskCheck from "../models/TaskCheck.js";
import { todayIST, periodKey } from "../utils/dates.js";
import { isBoss, requirePage } from "../middleware/access.js";
import { crudRouter } from "../utils/crudRouter.js";
import { asyncHandler as h } from "../utils/asyncHandler.js";
import { getSettings, saveSettings } from "../services/settingsService.js";
import { audit } from "../services/auditService.js";
import { httpError } from "../utils/validators.js";
import { askClaude } from "../services/claudeService.js";

const router = express.Router();
const validKeys = {
  training: /^(skills|skill_[a-f0-9]{24}_[a-zA-Z0-9_-]{1,400})$/,
  tech: /^t([1-9]|10)$/,
  approve: /^(check[0-9]{1,2}|checklist)$/,
  scale: /^(check[0-9]{1,2}|checklist)$/,
  content: /^mix[0-6]$/,
  pr: /^ready[0-6]$/,
  orm: /^(reviews|rating|goal)[0-4]$/,
  seoap: /^(task\d+|road\d+|week\d+|perWeek|authority|run\d+_\d{4}-\d\d-\d\d)$/,
  cstrat: /^(month|theme|goals|segment|hooks|ideas|swipe|count[0-5]|freq[0-5])$/,
};
for (const [page, kinds] of Object.entries(groups)) {
  const key = "publishing_" + page;
  for (const kind of kinds)
    router.use(
      "/records/" + kind,
      crudRouter(records[kind], {
        page,
        entity: "publishing_" + kind,
        allow: tables[kind].cols.map((c) => c[0]),
        claimFields: kind === "orm" ? ["resp"] : [],
      }),
    );
  router.get(
    "/" + page,
    requirePage(page),
    h(async (req, res) => {
      const settings = (await Setting.findOne({ key }).lean())?.data || {};
      if (page === "team") {
        const [tasks, completed] = await Promise.all([
          TaskTemplate.find({ frequency: "d", active: true }).select("ownerRole").lean(),
          TaskCheck.find({ periodKey: periodKey("d"), verification: { $ne: "fail" } }).distinct("template"),
        ]);
        const done = new Set(completed.map(String));
        settings.progress = {};
        for (const task of tasks) {
          const counts = (settings.progress[task.ownerRole] ??= { done: 0, total: 0 });
          counts.total++;
          if (done.has(String(task._id))) counts.done++;
        }
      }
      if (page === "training") settings.people = await records.member.find({ st: "Filled" }).select("who title").lean();
      const lists = await Promise.all(
        kinds.map(async (k) => [
          k,
          {
            ...tables[k],
            items: await records[k]
              .find()
              .sort(k === "soc" || k === "orm" || k === "cover" ? "-d -createdAt" : "createdAt")
              .lean(),
          },
        ]),
      );
      if (page === "growth" && req.access.partners && req.access.partners !== "n") {
        const [summary] = await Partner.aggregate([{ $group: { _id: null, count: { $sum: "$referrals" } } }]);
        settings.partnerReferrals = summary?.count || 0;
      }
      if (page === "cauto") {
        settings.aiMode = (await getSettings()).aiMode;
        settings.connected = !!process.env.ANTHROPIC_API_KEY;
      }
      res.json({ success: true, data: { settings, tables: Object.fromEntries(lists) } });
    }),
  );
  if (!validKeys[page] && page !== "cauto") continue;
  router.patch(
    "/" + page,
    requirePage(page, "e"),
    h(async (req, res) => {
      const patch = { ...req.body };
      if (!Object.keys(patch).length) throw httpError(400, "No changes supplied");
      if (page === "cauto") {
        if (!isBoss(req.user) || !["writer_finishes", "no_writer"].includes(patch.aiMode))
          throw httpError(403, "Only the owner or marketing head can set the mode.");
        const { before, after } = await saveSettings({ aiMode: patch.aiMode }, req.user._id);
        await audit(req, "update", key, { before: { aiMode: before.aiMode }, after: { aiMode: after.aiMode } });
      } else {
        const approval = page === "cstrat" && patch.approve === true;
        if (approval) {
          if (!isBoss(req.user) || Object.keys(patch).length !== 1)
            throw httpError(403, "Marketing head approval required.");
          delete patch.approve;
        }
        for (const [field, value] of Object.entries(patch)) {
          if (!validKeys[page].test(field)) throw httpError(400, "Unknown field");
          if (field === "checklist") {
            if (
              !Array.isArray(value) ||
              !value.length ||
              value.length > 100 ||
              value.some((s) => typeof s !== "string" || !s.trim() || s.length > 500)
            )
              throw httpError(400, "Use 1–100 checklist lines of up to 500 characters each.");
            continue;
          }
          if (page === "tech") {
            if (!["unknown", "ok", "issue"].includes(value)) throw httpError(400, "Invalid health status");
            patch[field] = { status: value, date: todayIST() };
            continue;
          }
          if (page === "training") {
            const valid =
              field === "skills"
                ? Array.isArray(value) &&
                  value.length <= 100 &&
                  value.every((s) => typeof s === "string" && s.trim() && s.length <= 75)
                : Number.isInteger(value) && value >= 0 && value <= 5;
            if (!valid) throw httpError(400, "Invalid skill or rating");
            continue;
          }
          const ok = /^(ready|run|road|check)/.test(field)
            ? typeof value === "boolean"
            : /^freq/.test(field)
              ? ["day", "week", "month"].includes(value)
              : /^(theme|goals|segment|week)/.test(field)
                ? typeof value === "string" && value.length <= 4000
                : field === "month"
                  ? /^\d{4}-(0[1-9]|1[0-2])$/.test(value)
                  : typeof value === "number" &&
                    Number.isFinite(value) &&
                    value >= 0 &&
                    value <= (field.startsWith("rating") ? 5 : field.startsWith("mix") ? 100 : 1e9);
          if (!ok) throw httpError(400, "Invalid value for " + field);
        }
        if (page === "cstrat")
          Object.assign(patch, { status: approval ? "Approved" : "Draft", approvedBy: approval ? req.user.name : "" });
        const update = Object.fromEntries(Object.entries(patch).map(([k, v]) => ["data." + k, v]));
        const before = await Setting.findOneAndUpdate(
          { key },
          { $set: { ...update, updatedBy: req.user._id } },
          { upsert: true },
        );
        await audit(req, approval ? "approve" : "update", key, { before: before?.data, after: patch });
      }
      res.json({ success: true, data: { saved: true } });
    }),
  );
}
router.post(
  "/orm/:id/draft",
  requirePage("orm", "e"),
  h(async (req, res) => {
    const review = await records.orm.findById(req.params.id);
    if (!review) throw httpError(404, "Review not found");
    const result = await askClaude(req, {
      purpose: "Review reply",
      context: "none",
      prompt:
        "Write a short courteous public reply for a " +
        review.sent +
        " " +
        review.pl +
        " review. Use [Name] and [clinic number], avoid personal information, avoid confirming any care and make no medical claims. Return reply only.",
    });
    res.json({ success: true, data: { reply: result.data } });
  }),
);
export default router;
