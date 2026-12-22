import express from "express";
import { randomUUID } from "node:crypto";
import { HubPlatform, mergePlatforms } from "../models/HubPlatform.js";
import { ROLE_KEYS } from "../config/roles.js";
import { bossOnly, isBoss, requirePage } from "../middleware/access.js";
import Alert from "../models/Alert.js";
import EodReport from "../models/EodReport.js";
import TaskAssigned from "../models/TaskAssigned.js";
import TaskCheck from "../models/TaskCheck.js";
import TaskTemplate from "../models/TaskTemplate.js";
import User from "../models/User.js";
import { audit } from "../services/auditService.js";
import { getSettings } from "../services/settingsService.js";
import { can } from "../services/accessService.js";
import { AUTO_RULES, myDay, PROOF_NAME, tickTask, untickTask, verifyCheck } from "../services/taskEngine.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { nowISTMinutes, periodKey, todayIST } from "../utils/dates.js";

const router = express.Router();
const h = asyncHandler;

router.get("/platforms", requirePage("platforms"), h(async (req, res) => {
  const today = todayIST();
  const periods = ["d", "w", "m"].map(f => periodKey(f, today));
  const [saved, templates, checks] = await Promise.all([
    HubPlatform.find().sort("createdAt").lean(),
    TaskTemplate.find({ active: true, source: "platform" }).select("platform text group frequency proof ownerRole autoRule").lean(),
    TaskCheck.find({ periodKey: { $in: periods }, verification: { $ne: "fail" } }).select("template periodKey user").lean(),
  ]);
  const done = new Map();
  for (const c of checks) {
    const key = c.template + "|" + c.periodKey;
    done.set(key, done.get(key) || String(c.user) === String(req.user._id));
  }
  const platforms = mergePlatforms(saved).map(p => {
    const tasks = templates.filter(t => t.platform === p.key);
    const scores = {};
    for (const f of ["d", "w", "m"]) {
      const list = tasks.filter(t => t.frequency === f);
      for (const t of list) {
        const key = t._id + "|" + periodKey(f, today);
        t.done = done.has(key);
        t.mine = !!done.get(key);
      }
      scores[f] = { total: list.length, done: list.filter(t => t.done).length };
    }
    return { ...p, scores, tasks: tasks.filter(t => isBoss(req.user) || t.ownerRole === req.user.role) };
  });
  res.json({ success: true, data: { platforms } });
}));

router.post("/platforms", requirePage("platforms", "e"), h(async (req, res) => {
  const { name, owner, goal, color } = req.body;
  const item = await HubPlatform.create({ key: randomUUID(), name, owner, goal, color });
  await audit(req, "create", "hub_platform", { after: item });
  res.status(201).json({ success: true, data: { item } });
}));

router.patch("/platforms/:key", requirePage("platforms", "e"), h(async (req, res) => {
  const key = req.params.key;
  const saved = await HubPlatform.findOne({ key });
  const initial = saved || mergePlatforms([]).find(p => p.key === key);
  if (!initial) return res.status(404).json({ success: false, message: "Platform not found." });
  const conflict = () => res.status(409).json({ success: false, message: "Platform changed. Refresh and try again." });
  if (initial.__v !== req.body.__v) return conflict();
  const item = saved || new HubPlatform(initial);
  const before = item.toObject();
  for (const field of ["name", "owner", "goal", "color", "strategies", "kpis", "audit", "updates"]) {
    if (req.body[field] !== undefined) item.set(field, req.body[field]);
  }
  if (req.body.audited) item.audited = todayIST();
  try {
    await item.save();
  } catch (err) {
    if (err.name === "VersionError" || err.code === 11000) return conflict();
    throw err;
  }
  await audit(req, "update", "hub_platform", { before, after: item });
  res.json({ success: true, data: { item } });
}));

/* ---------- My Day ---------- */
router.get("/myday", requirePage("myday"), h(async (req, res) => res.json({ success: true, data: await myDay(req.user, req.access) })));

router.get("/myday/team", requirePage("myday"), bossOnly, h(async (req, res) => {
  const date = todayIST();
  const [people, tasks, checks] = await Promise.all([
    User.find({ isActive: true }).select("name role").sort("role name").lean(),
    TaskTemplate.find({ active: true, frequency: "d" }).select("ownerRole").lean(),
    TaskCheck.find({ periodKey: periodKey("d", date), verification: { $ne: "fail" } }).select("template user").lean(),
  ]);
  const done = new Set(checks.map(c => c.user + "|" + c.template));
  const items = people.map(person => {
    const assigned = tasks.filter(t => t.ownerRole === person.role);
    return { ...person, total: assigned.length, done: assigned.filter(t => done.has(person._id + "|" + t._id)).length };
  });
  res.json({ success: true, data: { items } });
}));

router.post(
  "/check/:templateId",
  requirePage("myday", "e"),
  h(async (req, res) => {
    const check = await tickTask(req.user, req.params.templateId, req.body.value);
    await audit(req, "create", "task_check", { after: check });
    res.status(201).json({ success: true, data: { check } });
  })
);

router.delete(
  "/check/:templateId",
  requirePage("myday", "e"),
  h(async (req, res) => {
    const removed = await untickTask(req.user, req.params.templateId);
    if (removed) await audit(req, "delete", "task_check", { before: removed });
    res.json({ success: true });
  })
);

/* ---------- Task templates (platform checklist + recurring tasks), CFG Head / Owner ---------- */
router.get(
  "/templates",
  requirePage("platforms"),
  h(async (req, res) => {
    const q = isBoss(req.user) ? {} : { ownerRole: req.user.role };
    if (typeof req.query.platform === "string") q.platform = req.query.platform;
    if (typeof req.query.source === "string") q.source = req.query.source;
    const items = await TaskTemplate.find(q).sort("platform group frequency");
    res.json({ success: true, data: { items, proofTypes: PROOF_NAME, autoRules: Object.fromEntries(Object.entries(AUTO_RULES).map(([k, v]) => [k, v.label])) } });
  })
);

const tplFields = (b) => {
  const out = {};
  ["text", "frequency", "ownerRole", "group", "platform", "proof", "active", "source"].forEach((k) => b[k] !== undefined && (out[k] = b[k]));
  if (b.autoRule !== undefined) out.autoRule = b.autoRule || null;
  return out;
};

router.post(
  "/templates",
  requirePage("platforms", "e"),
  h(async (req, res) => {
    if (!ROLE_KEYS.includes(req.body.ownerRole)) return res.status(422).json({ success: false, message: "Choose who does it." });
    if (!isBoss(req.user) && req.body.ownerRole !== req.user.role)
      return res.status(403).json({ success: false, message: "You can manage templates for your own role." });
    const item = await TaskTemplate.create({ ...tplFields(req.body), createdBy: req.user._id });
    await audit(req, "create", "task_template", { after: item });
    res.status(201).json({ success: true, data: { item } });
  })
);

router.patch(
  "/templates/:id",
  requirePage("platforms", "e"),
  h(async (req, res) => {
    const item = await TaskTemplate.findById(req.params.id);
    if (!item) return res.status(404).json({ success: false, message: "Task not found." });
    if (!isBoss(req.user) && (item.ownerRole !== req.user.role || (req.body.ownerRole !== undefined && req.body.ownerRole !== req.user.role)))
      return res.status(403).json({ success: false, message: "You can manage templates for your own role." });
    const before = item.toObject();
    item.set(tplFields(req.body));
    await item.save();
    await audit(req, "edit", "task_template", { before, after: item });
    res.json({ success: true, data: { item } });
  })
);

router.delete(
  "/templates/:id",
  requirePage("platforms", "e"),
  h(async (req, res) => {
    const item = await TaskTemplate.findById(req.params.id);
    if (!item) return res.status(404).json({ success: false, message: "Task not found." });
    if (!isBoss(req.user) && item.ownerRole !== req.user.role)
      return res.status(403).json({ success: false, message: "You can manage templates for your own role." });
    item.active = false; // keep history for scorecards
    await item.save();
    await audit(req, "delete", "task_template", { before: item });
    res.json({ success: true });
  })
);

/* ---------- Delegated tasks ---------- */
router.get(
  "/assigned",
  requirePage("myday"),
  h(async (req, res) => {
    const q = isBoss(req.user) ? {} : { $or: [{ ownerUser: req.user._id }, { ownerRole: req.user.role }] };
    if (req.query.open === "true") q.done = false;
    const items = await TaskAssigned.find(q).populate("ownerUser createdBy", "name role").sort("done dueDate").limit(500);
    res.json({ success: true, data: { items } });
  })
);

router.post(
  "/assigned",
  requirePage("myday", "e"),
  bossOnly,
  h(async (req, res) => {
    const { text, ownerRole, ownerUser, dueDate, priority, link } = req.body;
    if (!text || !dueDate || (!ownerRole && !ownerUser)) return res.status(422).json({ success: false, message: "Task text, owner and due date are required." });
    const item = await TaskAssigned.create({ text, ownerRole, ownerUser: ownerUser || undefined, dueDate, priority, link, createdBy: req.user._id });
    await audit(req, "create", "task_assigned", { after: item });
    res.status(201).json({ success: true, data: { item } });
  })
);

router.patch(
  "/assigned/:id",
  requirePage("myday", "e"),
  h(async (req, res) => {
    if (typeof req.body.done === "boolean" && Object.keys(req.body).length === 1) {
      const { done } = req.body;
      const scope = isBoss(req.user) ? {} : {
        $or: [{ ownerUser: req.user._id }, { ownerUser: null, ownerRole: req.user.role }],
      };
      const key = { _id: req.params.id };
      const updatedAt = new Date();
      const change = done
        ? { $set: { done, doneAt: updatedAt, updatedAt } }
        : { $set: { done, updatedAt }, $unset: { doneAt: 1 } };
      const before = await TaskAssigned.findOneAndUpdate({ ...key, ...scope }, change, { timestamps: false }).lean();
      if (!before) {
        if (!isBoss(req.user) && await TaskAssigned.exists(key))
          return res.status(403).json({ success: false, message: "This task belongs to someone else." });
        return res.status(404).json({ success: false, message: "Task not found." });
      }
      const item = { ...before, done, doneAt: done ? updatedAt : undefined, updatedAt };
      await audit(req, "edit", "task_assigned", { before, after: item });
      return res.json({ success: true, data: { item } });
    }
    const item = await TaskAssigned.findById(req.params.id);
    if (!item) return res.status(404).json({ success: false, message: "Task not found." });
    const mine = String(item.ownerUser) === String(req.user._id) || (!item.ownerUser && item.ownerRole === req.user.role);
    if (!mine && !isBoss(req.user)) return res.status(403).json({ success: false, message: "This task belongs to someone else." });
    const before = item.toObject();
    if (req.body.done !== undefined) {
      item.done = !!req.body.done;
      item.doneAt = item.done ? new Date() : undefined;
      item.completionNote = item.done ? String(req.body.completionNote || "").trim() : undefined;
    }
    if (isBoss(req.user)) ["text", "dueDate", "priority", "ownerRole", "ownerUser"].forEach((k) => req.body[k] !== undefined && (item[k] = req.body[k] || undefined));
    await item.save();
    await audit(req, "edit", "task_assigned", { before, after: item });
    res.json({ success: true, data: { item } });
  })
);

router.delete("/assigned/:id", requirePage("myday", "e"), bossOnly, h(async (req, res) => {
  const before = await TaskAssigned.findByIdAndDelete(req.params.id);
  if (!before) return res.status(404).json({ success: false, message: "Task not found." });
  await audit(req, "delete", "task_assigned", { before });
  res.json({ success: true, data: { id: before._id } });
}));

/* ---------- End-of-day report ---------- */
router.post(
  "/eod",
  requirePage("myday", "e"),
  h(async (req, res) => {
    const { done, blockers, plan } = req.body;
    if (String(done || "").trim().length < 10 || String(plan || "").trim().length < 10)
      return res.status(422).json({ success: false, message: "Write what you finished and your plan for tomorrow (at least 10 characters each)." });
    const settings = await getSettings();
    const [hh, mm] = String(settings.eodDueTime || "19:30").split(":").map(Number);
    const date = todayIST();
    const item = await EodReport.findOneAndUpdate(
      { user: req.user._id, date },
      { role: req.user.role, done, blockers, plan, submittedAt: new Date(), late: nowISTMinutes() > hh * 60 + mm },
      { upsert: true, new: true, runValidators: true }
    );
    await audit(req, "create", "eod_report", { after: item });
    res.json({ success: true, data: { item } });
  })
);

router.get(
  "/eod",
  requirePage(["reports", "myday"]),
  h(async (req, res) => {
    const q = can(req.access, "reports") ? {} : { user: req.user._id };
    if (typeof req.query.date === "string") q.date = req.query.date;
    const recent = req.query.recent === "true";
    if (recent && !isBoss(req.user)) q.user = req.user._id;
    const items = await EodReport.find(q).populate("user", "name role").sort("-date -submittedAt").limit(recent ? 8 : 300);
    res.json({ success: true, data: { items } });
  })
);

/* ---------- Task verification queue (20% sample + bursts) ---------- */
router.get(
  "/verify",
  requirePage("verify"),
  h(async (req, res) => {
    const [pending, stats] = await Promise.all([
      TaskCheck.find({ verification: "pending" }).populate("template", "text proof platform group").populate("user", "name role").sort("-doneAt").limit(300).lean(),
      TaskCheck.aggregate([{ $group: { _id: { role: "$role", v: "$verification" }, n: { $sum: 1 } } }]),
    ]);
    res.json({ success: true, data: { pending, stats } });
  })
);

router.post(
  "/verify/:id",
  requirePage("verify", "a"),
  h(async (req, res) => {
    const { before, after } = await verifyCheck(req.user, req.params.id, !!req.body.pass, req.body.note);
    await audit(req, "approve", "task_verification", { before, after, label: req.body.pass ? "pass" : "fail" });
    res.json({ success: true, data: { check: after } });
  })
);

/* ---------- Alerts ---------- */
router.post(
  "/alerts/:id/ack",
  h(async (req, res) => {
    const a = await Alert.findById(req.params.id);
    if (!a) return res.status(404).json({ success: false, message: "Alert not found." });
    if (a.targetUser && String(a.targetUser) !== String(req.user._id) && !isBoss(req.user)) return res.status(403).json({ success: false, message: "Not your alert." });
    if (!a.targetUser && a.targetRole !== req.user.role && !isBoss(req.user)) return res.status(403).json({ success: false, message: "Not your alert." });
    a.acknowledgedAt = new Date();
    a.acknowledgedBy = req.user._id;
    await a.save();
    res.json({ success: true });
  })
);

export default router;
