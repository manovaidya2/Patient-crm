import express from "express";
import dataRoutes from "./dataRoutes.js";
import { BOSS_ROLES, defaultAccess, LANDING, LEVELS, PAGE_KEYS, ROLE_KEYS } from "../config/roles.js";
import { DEFAULT_SETTINGS } from "../config/seedData.js";
import { ownerOnly, requirePage } from "../middleware/access.js";
import AiCall from "../models/AiCall.js";
import AuditLog from "../models/AuditLog.js";
import JobRun from "../models/JobRun.js";
import RoleAccess from "../models/RoleAccess.js";
import TrackingItem from "../models/TrackingItem.js";
import { parseStack, replaceStack, stackVersion } from "../services/trackingService.js";
import User from "../models/User.js";
import { clearAccessCache, getAccessFor, getAccessMatrix } from "../services/accessService.js";
import { audit } from "../services/auditService.js";
import { monthSpend } from "../services/claudeService.js";
import { alertSweep, CONNECTORS, recalcVerdicts, runJob } from "../services/jobService.js";
import { getSettings, saveSettings } from "../services/settingsService.js";
import { asyncHandler } from "../utils/asyncHandler.js";

const router = express.Router();
router.use("/data",dataRoutes);
const h = asyncHandler;

/* ---------- Users (Roles & Access) ---------- */
router.get(
  "/users",
  requirePage("access", "v"),
  h(async (req, res) => {
    const items = await User.find(BOSS_ROLES.includes(req.user.role) || req.user.role === "analyst" ? {} : { isActive: true }).sort("role name");
    res.json({ success: true, data: { items } });
  })
);

router.post(
  "/users",
  requirePage("access", "e"),
  ownerOnly,
  h(async (req, res) => {
    const { name, email, password, role, title, reportsTo, isActive } = req.body;
    if (!ROLE_KEYS.includes(role)) return res.status(422).json({ success: false, message: "Choose a valid role." });
    if (String(password || "").length < 8) return res.status(422).json({ success: false, message: "Password needs at least 8 characters." });
    const user = await User.create({ name, email, password, role, title, isActive, reportsTo: reportsTo || undefined });
    await audit(req, "create", "user", { after: { _id: user._id, name, email, role } });
    res.status(201).json({ success: true, data: { item: user } });
  })
);

router.patch(
  "/users/:id",
  requirePage("access", "e"),
  ownerOnly,
  h(async (req, res) => {
    const user = await User.findById(req.params.id).select("+password");
    if (!user) return res.status(404).json({ success: false, message: "User not found." });
    if (String(user._id) === String(req.user._id) && (req.body.isActive === false || (req.body.role && req.body.role !== "owner")))
      return res.status(422).json({ success: false, message: "Your own Owner account must remain active and keep the Owner role." });
    const before = { name: user.name, email: user.email, role: user.role, isActive: user.isActive, title: user.title };
    ["name", "email", "title", "isActive"].forEach((k) => req.body[k] !== undefined && (user[k] = req.body[k]));
    if (req.body.role && ROLE_KEYS.includes(req.body.role)) user.role = req.body.role;
    if (req.body.password) {
      if (String(req.body.password).length < 8) return res.status(422).json({ success: false, message: "Password needs at least 8 characters." });
      user.password = req.body.password;
    }
    await user.save();
    await audit(req, "access_change", "user", { id: user._id, before, after: { name: user.name, email: user.email, role: user.role, isActive: user.isActive, title: user.title } });
    res.json({ success: true, data: { item: user } });
  })
);

/* ---------- Access matrix ---------- */
router.get(
  "/access",
  requirePage("access", "v"),
  h(async (req, res) => {
    const matrix = await getAccessMatrix();
    const landing = Object.fromEntries(ROLE_KEYS.map(role=>{
      const preferred=LANDING[role] || "myday";
      const visible=key=>matrix[role][key] && matrix[role][key]!=="n";
      return [role,visible(preferred)?preferred:PAGE_KEYS.find(visible)||""];
    }));
    res.json({ success: true, data: { matrix, pages: PAGE_KEYS, levels: LEVELS, defaults: defaultAccess(),landing } });
  })
);

// Owner changes access; Head cannot raise their own access (Head has view only on this page).
router.put(
  "/access/:role",
  requirePage("access", "e"),
  ownerOnly,
  h(async (req, res) => {
    const { role } = req.params;
    if (!ROLE_KEYS.includes(role)) return res.status(422).json({ success: false, message: "Unknown role." });
    const levels = req.body.pages;
    if (!levels || typeof levels !== "object" || Array.isArray(levels) ||
      Object.entries(levels).some(([page, level]) => !PAGE_KEYS.includes(page) || !LEVELS.includes(level)))
      return res.status(422).json({ success: false, message: "Choose a valid access level for each page." });
    if (role === "owner" && ["n", "v"].includes(levels.access))
      return res.status(422).json({ success: false, message: "The Owner must keep edit access to Roles & Access." });
    const before = await getAccessFor(role, { fresh: true });
    const update = Object.fromEntries(Object.entries(levels).map(([page, level]) => [`pages.${page}`, level]));
    await RoleAccess.findOneAndUpdate({ role }, { $set: { ...update, updatedBy: req.user._id } }, { upsert: true });
    clearAccessCache();
    const pages = await getAccessFor(role);
    await audit(req, "access_change", "role_access", { id: role, label: role, before, after: pages });
    res.json({ success: true, data: { pages } });
  })
);

/* ---------- Settings ---------- */
router.get("/settings", requirePage("settings"), h(async (req, res) => res.json({ success: true, data: { settings: await getSettings(),defaults:DEFAULT_SETTINGS } })));

router.put(
  "/settings",
  requirePage("settings", "e"),
  h(async (req, res) => {
    const { before, after } = await saveSettings(req.body || {}, req.user._id);
    await audit(req, "edit", "settings", { id: "marketing", before, after });
    res.json({ success: true, data: { settings: after } });
  })
);

/* ---------- Activity log ---------- */
router.get(
  "/audit",
  requirePage("activity", "v"),
  h(async (req, res) => {
    const q = {};
    ["entity", "action", "role"].forEach((k) => typeof req.query[k] === "string" && req.query[k] && (q[k] = req.query[k]));
    const items = await AuditLog.find(q).sort("-at").limit(Math.min(Number(req.query.limit) || 200, 1000)).lean();
    const contribution = await AuditLog.aggregate([
      { $match: {at:{$gte:new Date(Date.now()-7*86400000)}} },
      { $group: {_id:{user:"$user",name:"$userName",role:"$role"},count:{$sum:1},last:{$max:"$at"}} },
      { $sort:{count:-1} }
    ]);
    res.json({ success: true, data: { items, contribution } });
  })
);

/* ---------- Tech & Connectors: job health, AI usage, tracking checklist ---------- */
router.get(
  "/tech",
  requirePage("tech", "v"),
  h(async (req, res) => {
    const jobs = await JobRun.aggregate([{ $sort: { startedAt: -1 } }, { $group: { _id: "$job", last: { $first: "$$ROOT" }, runs: { $sum: 1 } } }]);
    const lastOk = await JobRun.aggregate([{ $match: { status: "ok" } }, { $sort: { startedAt: -1 } }, { $group: { _id: "$job", at: { $first: "$startedAt" } } }]);
    const okMap = Object.fromEntries(lastOk.map((j) => [j._id, j.at]));
    const connectors = CONNECTORS.map((c) => ({ key: c.key, name: c.name, fallback: c.fallback, connected: !!process.env[c.env] }));
    const ai = await monthSpend();
    const settings = await getSettings();
    const aiRecent = await AiCall.find().sort("-at").limit(20).populate("user", "name role").lean();
    res.json({
      success: true,
      data: {
        jobs: jobs.map((j) => ({ job: j._id, status: j.last.status, lastRun: j.last.startedAt, lastSuccess: okMap[j._id] || null, error: j.last.errorText, runs: j.runs, rowsWritten: j.last.rowsWritten })),
        connectors,
        ai: { ...ai, capUsd: settings.aiMonthlyCapUsd, recent: aiRecent },
      },
    });
  })
);

router.post(
  "/jobs/:job/run",
  requirePage("tech", "e"),
  h(async (req, res) => {
    const fns = { ad_verdicts: recalcVerdicts, alert_sweep: alertSweep };
    const fn = fns[req.params.job];
    if (!fn) return res.status(404).json({ success: false, message: "Unknown job." });
    const run = await runJob(req.params.job, fn);
    await audit(req, "run_job", "job", { id: req.params.job, after: { status: run.status } });
    res.json({ success: true, data: { run } });
  })
);

router.get("/tracking", requirePage(["track", "tech"], "v"), h(async (_req, res) => {
  const items = await TrackingItem.find().sort("order _id").lean();
  res.json({ success: true, data: { items, version: stackVersion(items) } });
}));

router.put("/tracking", requirePage("track", "e"), h(async (req, res) => {
  const rows = parseStack(req.body.lines);
  if (!rows) return res.status(422).json({ success: false, message: "Enter 1 to 200 unique setup items, one per line." });
  const before = await TrackingItem.find().sort("order _id").lean();
  if (req.body.version !== stackVersion(before)) return res.status(409).json({ success: false, message: "The checklist changed. Reload before editing." });
  const items = await replaceStack(before, rows, req.user._id);
  await audit(req, "edit", "tracking_stack", { before, after: items });
  res.json({ success: true, data: { items, version: stackVersion(items) } });
}));

router.patch(
  "/tracking/:id",
  requirePage(["track", "tech"], "e"),
  h(async (req, res) => {
    const update = { done: !!req.body.done, inProgress: !req.body.done && req.body.inProgress === true, updatedBy: req.user._id, updatedAt: new Date() };
    const before = await TrackingItem.findByIdAndUpdate(req.params.id, { $set: update }, { timestamps: false }).lean();
    if (!before) return res.status(404).json({ success: false, message: "Not found." });
    const item = { ...before, ...update };
    await audit(req, "edit", "tracking_item", { before, after: item });
    res.json({ success: true, data: { item } });
  })
);

export default router;
