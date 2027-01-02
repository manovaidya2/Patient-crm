import express from "express";
import { ROLE_KEYS } from "../config/roles.js";
import { PRODUCTION_TYPES, STEPS } from "../config/seedData.js";
import { isBoss, requirePage } from "../middleware/access.js";
import ContentItem from "../models/ContentItem.js";
import LibraryItem from "../models/LibraryItem.js";
import MonthlyPlan from "../models/MonthlyPlan.js";
import StudioPiece from "../models/StudioPiece.js";
import { audit } from "../services/auditService.js";
import { assertNoClaims } from "../services/claimScanner.js";
import { planningNow } from "../services/strategyApprovalService.js";
import { median, postVerdict } from "../services/organicRules.js";
import {
  applyStepFields, approveStep, calendarStatus, completeStep, computeDeadlines, queueFor, requiredRules, routeFor, sendBack, STEP_LABEL, stepOwner,
} from "../services/pipelineService.js";
import { getSettings } from "../services/settingsService.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { addDays, daysInMonth, dow, nextMonth, todayIST } from "../utils/dates.js";

const router = express.Router();
const h = asyncHandler;
const isMonth = (m) => /^\d{4}-\d{2}$/.test(String(m || ""));

const decorate = (it, settings) => {
  const o = it.toObject ? it.toObject({ flattenMaps: true }) : it;
  const owner = o.stage === "done" ? null : stepOwner(o, o.stage, settings);
  const deadline = o.deadlines?.[o.stage] || o.postDate;
  return { ...o, owner, deadline, overdue: o.stage !== "done" && deadline < todayIST(), stageLabel: o.stage === "done" ? "Posted" : STEP_LABEL[o.stage], calendar: calendarStatus(o.stage) };
};

/* ---------- Monthly plan + slot template (§7.1) ---------- */
router.get(
  "/plan/:month",
  requirePage(["cplan", "cprod"], "v"),
  h(async (req, res) => {
    if (!isMonth(req.params.month)) return res.status(422).json({ success: false, message: "Month must be YYYY-MM." });
    const plan = (await MonthlyPlan.findOne({ month: req.params.month })) || { month: req.params.month, status: "Draft", slotTemplate: [] };
    const items = await ContentItem.find({ month: req.params.month }).sort("postDate");
    const settings = await getSettings();
    const pillarMix = {};
    const funnelMix = {};
    items.forEach((i) => {
      if (i.pillar) pillarMix[i.pillar] = (pillarMix[i.pillar] || 0) + 1;
      if (i.funnel) funnelMix[i.funnel] = (funnelMix[i.funnel] || 0) + 1;
    });
    res.json({ success: true, data: { plan, items: items.map((i) => decorate(i, settings)), pillarMix, funnelMix, empty: items.filter((i) => !i.title).length, productionTypes: PRODUCTION_TYPES } });
  })
);

router.put(
  "/plan/:month",
  requirePage("cplan", "e"),
  h(async (req, res) => {
    if (!isMonth(req.params.month)) return res.status(422).json({ success: false, message: "Month must be YYYY-MM." });
    const fields = {};
    const headFields = ["theme", "focus", "goals", "campaigns", "specialDays", "slotTemplate"];
    if (!isBoss(req.user)) return res.status(403).json({ success: false, message: "The Head records the monthly strategy and slot template." });
    headFields.forEach((k) => req.body[k] !== undefined && (fields[k] = req.body[k]));
    const before = await MonthlyPlan.findOne({ month: req.params.month }).lean();
    const plan = await MonthlyPlan.findOneAndUpdate({ month: req.params.month }, { ...fields, $setOnInsert: { createdBy: req.user._id } }, { upsert: true, new: true });
    await audit(req, before ? "edit" : "create", "monthly_plan", { id: plan.month, before, after: plan });
    res.json({ success: true, data: { plan } });
  })
);

// Day 3: writer presses "create slots": one empty slot per template line per posting date.
router.post(
  "/plan/:month/slots",
  requirePage("cplan", "e"),
  h(async (req, res) => {
    const { month } = req.params;
    if (!["writer", "head", "owner"].includes(req.user.role)) return res.status(403).json({ success: false, message: "The writer creates slots." });
    const plan = await MonthlyPlan.findOne({ month });
    if (!plan?.slotTemplate?.length) return res.status(422).json({ success: false, message: "The Head must set the slot template first." });
    if (await ContentItem.exists({ month, lane: "plan" })) return res.status(409).json({ success: false, message: "Slots already exist for this month." });
    const settings = await getSettings();
    const docs = [];
    for (let d = 1; d <= daysInMonth(month); d++) {
      const date = `${month}-${String(d).padStart(2, "0")}`;
      for (const line of plan.slotTemplate) {
        if (!(line.weekdays || []).includes(dow(date))) continue;
        const route = routeFor(line.productionType);
        docs.push({ month, postDate: date, platform: line.platform, format: line.format, productionType: line.productionType, doctorReview: !!line.doctorReview, lane: "plan", route, stage: "topic", deadlines: computeDeadlines(route, date, settings), createdBy: req.user._id });
      }
    }
    const items = await ContentItem.insertMany(docs);
    plan.status = "Slots created";
    await plan.save();
    await audit(req, "create", "content_slots", { id: month, label: `${items.length} slots for ${month}` });
    res.status(201).json({ success: true, data: { created: items.length } });
  })
);

// By day 7: Head approves the plan; every titled slot moves to the keyword step.
router.post(
  "/plan/:month/approve",
  requirePage("cplan", "e"),
  requirePage(["cplan", "approve"], "a"),
  h(async (req, res) => {
    if (!isBoss(req.user)) return res.status(403).json({ success: false, message: "Only the Head approves the monthly plan." });
    // Strategy gate: plans linked to a new strategy wait for the Owner's approval before final approval releases execution.
    const gate = await planningNow();
    if (!gate.open) return res.status(422).json({ success: false, message: gate.message, strategyGate: true });
    const { month } = req.params;
    const items = await ContentItem.find({ month, lane: "plan", stage: "topic" });
    const total = await ContentItem.countDocuments({ month, lane: "plan" });
    const empty = items.filter((i) => !i.title).length;
    if (empty && !req.body.confirmEmpty) return res.status(409).json({ success: false, message: `${empty} of ${total} slots are empty. Confirm to approve anyway (about 10% empty is allowed for trends).`, empty, total });
    let moved = 0;
    for (const it of items.filter((i) => i.title)) {
      if (!it.pillar || !it.funnel || !it.brief) continue;
      it.done.set("topic", { at: new Date(), by: it.author || req.user._id, deadline: it.deadlines.get("topic"), onTime: todayIST() <= (it.deadlines.get("topic") || "9999") });
      it.stage = it.route[1];
      it.log.push({ step: "topic", action: "plan approved, handed to Keywords", by: req.user._id, byName: req.user.name });
      await it.save();
      moved++;
    }
    const plan = await MonthlyPlan.findOneAndUpdate({ month }, { status: "Approved", approvedBy: req.user._id, approvedAt: new Date() }, { new: true, upsert: true });
    await audit(req, "approve", "monthly_plan", { id: month, label: `Plan approved, ${moved} pieces to Keywords` });
    res.json({ success: true, data: { plan, moved, empty } });
  })
);

/* ---------- Production items ---------- */
router.get(
  "/items",
  (req, res, next) => requirePage(req.query.stage === "done"
    ? ["cprod", "cplan", "rdesk", "wdesk", "orgeng"] : ["cprod", "cplan", "rdesk", "wdesk"])(req, res, next),
  h(async (req, res) => {
    const settings = await getSettings();
    const q = {};
    if (isMonth(req.query.month)) q.month = req.query.month;
    if (typeof req.query.stage === "string") q.stage = req.query.stage;
    if (typeof req.query.from === "string" && typeof req.query.to === "string") q.postDate = { $gte: req.query.from, $lte: req.query.to };
    const items = await ContentItem.find(q).sort("postDate").limit(1000);
    res.json({ success: true, data: { items: items.map((i) => decorate(i, settings)), steps: STEPS } });
  })
);

router.get(
  "/queue",
  requirePage(["cprod", "rdesk", "wdesk", "myday"], "v"),
  h(async (req, res) => {
    const settings = await getSettings();
    const role = isBoss(req.user) && ROLE_KEYS.includes(req.query.role) ? req.query.role : req.user.role;
    const all = isBoss(req.user) && req.query.all === "true";
    res.json({ success: true, data: { items: await queueFor(role, settings, { all }) } });
  })
);

// Targets by role: open steps and overdue per role.
router.get(
  "/by-role",
  requirePage("cprod", "v"),
  h(async (req, res) => {
    const settings = await getSettings();
    const q = await queueFor(null, settings, { all: true });
    const by = {};
    q.forEach((i) => {
      by[i.owner] = by[i.owner] || { role: i.owner, open: 0, overdue: 0, fast: 0 };
      by[i.owner].open++;
      if (i.overdue) by[i.owner].overdue++;
      if (i.lane === "fast") by[i.owner].fast++;
    });
    res.json({ success: true, data: { roles: Object.values(by) } });
  })
);

router.get(
  "/items/:id",
  requirePage(["cprod", "cplan", "rdesk", "wdesk", "approve"], "v"),
  h(async (req, res) => {
    const it = await ContentItem.findById(req.params.id).populate("studioPiece", "status quality brief.title").populate("testimonials", "who consent");
    if (!it) return res.status(404).json({ success: false, message: "Piece not found." });
    const settings = await getSettings();
    const rules = it.stage === "done" ? [] : await requiredRules(it, it.stage);
    res.json({ success: true, data: { item: decorate(it, settings), rules } });
  })
);

// Fast lane (§7.2): senior roles create a trend piece; skips planning; every step due within 1 to 2 days.
router.post(
  "/items",
  requirePage("cprod", "e"),
  h(async (req, res) => {
    const settings = await getSettings();
    const lane = req.body.lane === "fast" ? "fast" : "plan";
    if (lane === "fast" && !["head", "owner", "writer", "seo", "social"].includes(req.user.role)) return res.status(403).json({ success: false, message: "Only Head, Owner, Writer, SEO or Social can create fast-lane pieces." });
    if (lane === "plan" && !isBoss(req.user) && req.user.role !== "writer") return res.status(403).json({ success: false, message: "Plan slots are created from the monthly plan." });
    const { title, platform, format, productionType, postDate, fastReason, pillar, funnel, brief, doctorReview } = req.body;
    if (!platform || !format || !productionType || !postDate) return res.status(422).json({ success: false, message: "Platform, format, production type and post-by date are required." });
    if (lane === "fast" && (!title || !fastReason)) return res.status(422).json({ success: false, message: "Topic and reason or trend link are required for the fast lane." });
    if (title) await assertNoClaims([title, brief]);
    const route = routeFor(productionType);
    const it = new ContentItem({ month: postDate.slice(0, 7), postDate, platform, format, productionType, lane, fastReason, title, pillar, funnel, brief, doctorReview: !!doctorReview, route, stage: "topic", deadlines: computeDeadlines(route, postDate, settings, lane), author: req.user.role === "writer" ? req.user._id : undefined, createdBy: req.user._id });
    if (lane === "fast" && title && pillar && funnel && brief) {
      it.done.set("topic", { at: new Date(), by: req.user._id, deadline: it.deadlines.get("topic"), onTime: true });
      it.stage = route[1];
    }
    it.log.push({ step: "topic", action: lane === "fast" ? "fast-lane piece created" : "created", by: req.user._id, byName: req.user.name });
    await it.save();
    await audit(req, "create", "content_item", { after: it });
    res.status(201).json({ success: true, data: { item: decorate(it, settings) } });
  })
);

// Save fields of the current step without completing it (draft).
router.patch(
  "/items/:id",
  requirePage(["cprod", "cplan", "rdesk", "wdesk"], "e"),
  h(async (req, res) => {
    const it = await ContentItem.findById(req.params.id);
    if (!it) return res.status(404).json({ success: false, message: "Piece not found." });
    const settings = await getSettings();
    const owner = stepOwner(it, it.stage, settings);
    if (!isBoss(req.user) && owner !== req.user.role) return res.status(403).json({ success: false, message: `This piece is at ${STEP_LABEL[it.stage]}; only the ${owner} role can edit it now.` });
    const before = it.toObject();
    applyStepFields(it, it.stage, req.body);
    if (req.body.testimonials) it.testimonials = req.body.testimonials;
    if (isBoss(req.user) && req.body.postDate && req.body.postDate !== it.postDate) {
      it.postDate = req.body.postDate;
      it.month = req.body.postDate.slice(0, 7);
      it.deadlines = computeDeadlines(it.route, it.postDate, settings, it.lane);
    }
    if (it.stage === "topic" && req.user.role === "writer") it.author = req.user._id;
    if (it.stage === "topic" && (req.body.title || req.body.brief)) await assertNoClaims([it.title, it.brief]);
    await it.save();
    await audit(req, "edit", "content_item", { before, after: it });
    res.json({ success: true, data: { item: decorate(it, settings) } });
  })
);

router.post(
  "/items/:id/complete",
  requirePage(["cprod", "rdesk", "wdesk", "cplan"], "e"),
  h(async (req, res) => {
    const it = await ContentItem.findById(req.params.id);
    if (!it) return res.status(404).json({ success: false, message: "Piece not found." });
    const settings = await getSettings();
    const step = it.stage;
    if (step === "topic" && it.lane === "plan") {
      const plan = await MonthlyPlan.findOne({ month: it.month }).lean();
      if (plan?.status !== "Approved") return res.status(422).json({ success: false, message: "Save the topic; it moves to Keywords when the Head approves the monthly plan." });
    }
    if (step === "script" && req.user.role === "writer") it.author = req.user._id;
    await completeStep(it, req.user, req.body, settings);
    await audit(req, "edit", "content_step", { id: it._id, label: `${it.title}: ${STEP_LABEL[step]} done` });
    res.json({ success: true, data: { item: decorate(it, settings) } });
  })
);

router.post(
  "/items/:id/approve",
  requirePage(["cprod", "approve", "rdesk"], "a"),
  h(async (req, res) => {
    const it = await ContentItem.findById(req.params.id);
    if (!it) return res.status(404).json({ success: false, message: "Piece not found." });
    const settings = await getSettings();
    const step = it.stage;
    await approveStep(it, req.user, req.body, settings);
    await audit(req, "approve", "content_step", { id: it._id, label: `${it.title}: ${STEP_LABEL[step]} approved` });
    res.json({ success: true, data: { item: decorate(it, settings) } });
  })
);

router.post(
  "/items/:id/sendback",
  requirePage(["cprod", "approve", "rdesk"], "a"),
  h(async (req, res) => {
    const it = await ContentItem.findById(req.params.id);
    if (!it) return res.status(404).json({ success: false, message: "Piece not found." });
    const settings = await getSettings();
    await sendBack(it, req.user, req.body, settings);
    await audit(req, "send_back", "content_step", { id: it._id, label: `${it.title}: back to ${STEP_LABEL[req.body.to]}`, after: { reason: req.body.reason } });
    res.json({ success: true, data: { item: decorate(it, settings) } });
  })
);

// Results after 7 days (API in production; ENT fallback). Verdict per §8.5; hook result written to the library.
router.post(
  "/items/:id/results",
  requirePage(["cprod", "orgeng", "rdesk"], "e"),
  h(async (req, res) => {
    const it = await ContentItem.findById(req.params.id);
    if (!it) return res.status(404).json({ success: false, message: "Piece not found." });
    if (it.stage !== "done") return res.status(422).json({ success: false, message: "Results are added after the piece is posted." });
    const before = it.toObject();
    const r = {};
    ["reach", "saves", "shares", "comments", "likes", "follows", "leads", "dms", "watchPct"].forEach((k) => req.body[k] !== undefined && (r[k] = Number(req.body[k]) || 0));
    it.results = { ...(it.results?.toObject?.() || {}), ...r, at: new Date() };
    const peers = await ContentItem.find({ platform: it.platform, stage: "done", "results.reach": { $gt: 0 }, _id: { $ne: it._id } }).select("results.reach").lean();
    it.verdict = postVerdict(it.results, median(peers.map((p) => p.results.reach)));
    await it.save();
    if (it.studioPiece) {
      const p = await StudioPiece.findById(it.studioPiece);
      if (p) {
        p.results = { views: r.reach, saves: r.saves, shares: r.shares, comments: r.comments, leads: r.leads };
        await p.save();
        const hook = p.hooks?.[p.chosenHook];
        if (hook) await LibraryItem.findOneAndUpdate({ kind: "hook", text: hook }, { $set: { resultNote: `${it.verdict.code}: reach ${r.reach || 0}, saves ${r.saves || 0}, shares ${r.shares || 0}` }, $inc: { uses: 1 }, $setOnInsert: { pillar: it.pillar, source: "own", createdBy: req.user._id } }, { upsert: true });
      }
    }
    await audit(req, "edit", "content_results", { before: before.results, after: it.results, id: it._id, label: it.title });
    res.json({ success: true, data: { item: decorate(it, await getSettings()) } });
  })
);

// Calendar view for the next weeks (every titled piece, status mapped from the stage).
router.get(
  "/calendar",
  requirePage(["cprod", "cplan", "rdesk", "wdesk"], "v"),
  h(async (req, res) => {
    const from = typeof req.query.from === "string" ? req.query.from : addDays(todayIST(), -7);
    const to = typeof req.query.to === "string" ? req.query.to : `${nextMonth(todayIST())}-31`;
    const items = await ContentItem.find({ postDate: { $gte: from, $lte: to }, title: { $ne: "" } }).select("title postDate platform format stage lane").sort("postDate").lean();
    res.json({ success: true, data: { items: items.map((i) => ({ ...i, calendar: calendarStatus(i.stage) })) } });
  })
);

export default router;
