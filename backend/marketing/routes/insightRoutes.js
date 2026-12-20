import express from "express";
import Insight from "../models/Insight.js";
import { requirePage } from "../middleware/access.js";
import { asyncHandler as h } from "../utils/asyncHandler.js";
import { crudRouter } from "../utils/crudRouter.js";
import { audit } from "../services/auditService.js";
import { getSettings, saveSettings } from "../services/settingsService.js";
import { monthlyResults, findInsights, fixedNames } from "../services/insightService.js";

const router = express.Router();
router.use(requirePage("insights"));
router.get(
  "/outcomes",
  h(async (_req, res) => {
    res.json({ success: true, data: await monthlyResults() });
  }),
);
router.put(
  "/budget",
  requirePage("insights", "e"),
  requirePage("settings", "e"),
  h(async (req, res) => {
    const { avgPkg, fixed } = req.body;
    const names = (await getSettings()).budget?.fixed?.map(f => f.n) ?? fixedNames;
    const valid = (v) => Number.isFinite(v) && v >= 0 && v <= Number.MAX_SAFE_INTEGER;
    if (!valid(avgPkg) || !Array.isArray(fixed) || fixed.length !== names.length || !fixed.every(valid)) {
      return res
        .status(400)
        .json({ success: false, message: "Enter a non-negative amount for each cost and the average package." });
    }
    const budget = { avgPkg, fixed: names.map((n, i) => ({ n, v: fixed[i] })) };
    const { before } = await saveSettings({ budget }, req.user._id);
    await audit(req, "edit", "marketingBudget", { before: before.budget, after: budget });
    res.json({ success: true, data: budget });
  }),
);
router.post(
  "/suggest",
  requirePage("insights", "e"),
  h(async (req, res) => {
    res.json({ success: true, data: await findInsights(req) });
  }),
);
// All-time counts and the table use the same records, including entries beyond the generic CRUD limit.
router.get(
  "/log",
  h(async (_req, res) => {
    const items = await Insight.find().sort("-d -createdAt").lean();
    res.json({ success: true, data: { items } });
  }),
);
router.use(
  "/log",
  (req, res, next) => {
    if (["perf", "partner"].includes(req.user.role) && ["PATCH", "DELETE"].includes(req.method)) {
      return res.status(403).json({ success: false, message: "You can add insights only." });
    }
    next();
  },
  crudRouter(Insight, {
    page: "insights",
    entity: "insight",
    allow: ["ins", "ev", "pl", "dt", "act", "ow", "due", "st", "out", "d"],
  }),
);
export default router;
