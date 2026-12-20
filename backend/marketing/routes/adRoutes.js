import express from "express";
import { isBoss, requirePage } from "../middleware/access.js";
import Ad, { AD_STAGES } from "../models/Ad.js";
import LibraryItem from "../models/LibraryItem.js";
import Proposal from "../models/Proposal.js";
import { adTotals, adVerdict, weeklyPlanCheck } from "../services/adVerdict.js";
import { raiseAlert } from "../services/alertService.js";
import { audit } from "../services/auditService.js";
import { assertNoClaims } from "../services/claimScanner.js";
import { getSettings } from "../services/settingsService.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { addDays, mondayOf, todayIST } from "../utils/dates.js";
import { isFullUrl } from "../utils/validators.js";

const router = express.Router();
const h = asyncHandler;
const EDITABLE = ["name", "week", "platform", "extId", "segment", "angle", "format", "hookType", "variable", "hypothesis", "budget", "targetCpql", "provenWinner", "copy", "files", "link", "launchDate", "doctorReview", "testimonials"];

const withVerdict = (ad, settings) => {
  const o = ad.toObject ? ad.toObject() : ad;
  const totals = adTotals(o.metrics);
  const live = ["Testing", "Scaling"].includes(o.stage) ? adVerdict(o, settings) : null;
  return { ...o, totals, liveVerdict: live && { code: live.code, reason: live.reason, action: live.action } };
};

const checkCopy = async (ad) => {
  const c = ad.copy || {};
  if (c.headline && c.headline.length > 40) throw Object.assign(new Error("Headline must be 40 characters or fewer."), { statusCode: 422 });
  await assertNoClaims([c.hook, c.primary, c.headline, c.script, ad.hypothesis], { context: "ad" });
};

router.get(
  "/",
  requirePage("adeng", "v"),
  h(async (req, res) => {
    const settings = await getSettings();
    const q = {};
    if (typeof req.query.stage === "string") q.stage = req.query.stage;
    if (typeof req.query.week === "string") q.week = req.query.week;
    const ads = await Ad.find(q).sort("-updatedAt").limit(500);
    res.json({ success: true, data: { items: ads.map((a) => withVerdict(a, settings)), stages: AD_STAGES } });
  })
);

router.get(
  "/plan-check",
  requirePage("adeng", "v"),
  h(async (req, res) => {
    const week = typeof req.query.week === "string" ? req.query.week : addDays(mondayOf(todayIST()), 7);
    const next = await Ad.find({ week, stage: { $nin: ["Stopped"] } }).lean();
    const live = await Ad.find({ stage: { $in: ["Testing", "Scaling"] } }).lean();
    res.json({ success: true, data: { week, ...weeklyPlanCheck(next, live) } });
  })
);

router.get(
  "/:id",
  requirePage("adeng", "v"),
  h(async (req, res) => {
    const ad = await Ad.findById(req.params.id).populate("testimonials", "who consent");
    if (!ad) return res.status(404).json({ success: false, message: "Ad not found." });
    res.json({ success: true, data: { item: withVerdict(ad, await getSettings()) } });
  })
);

router.post(
  "/",
  requirePage("adeng", "e"),
  h(async (req, res) => {
    const body = Object.fromEntries(EDITABLE.filter((k) => req.body[k] !== undefined).map((k) => [k, req.body[k]]));
    if (!body.name) return res.status(422).json({ success: false, message: "Ad name is required (Month | Audience | Variable | Version)." });
    if (body.hypothesis && body.hypothesis.length < 15) return res.status(422).json({ success: false, message: "Hypothesis needs at least 15 characters." });
    await checkCopy(body);
    const ad = await Ad.create({ ...body, week: body.week || addDays(mondayOf(todayIST()), 7), createdBy: req.user._id });
    await audit(req, "create", "ad", { after: ad });
    res.status(201).json({ success: true, data: { item: ad } });
  })
);

router.patch(
  "/:id",
  requirePage("adeng", "e"),
  h(async (req, res) => {
    const ad = await Ad.findById(req.params.id);
    if (!ad) return res.status(404).json({ success: false, message: "Ad not found." });
    const before = ad.toObject();
    const writerOnlyCopy = req.user.role === "writer";
    if (!writerOnlyCopy && ad.stage === "Idea") {
      for (const score of ["impact", "confidence", "ease"]) {
        if (req.body[score] !== undefined) {
          const value = req.body[score];
          if (!Number.isInteger(value) || value < 1 || value > 10) return res.status(422).json({success:false,message:"Use a score from 1 to 10."});
          ad.set(score, value);
        }
      }
    }
    for (const k of EDITABLE) if (req.body[k] !== undefined && (!writerOnlyCopy || k === "copy")) ad.set(k, req.body[k]);
    if (ad.hypothesis && ad.hypothesis.length < 15) return res.status(422).json({ success: false, message: "Hypothesis needs at least 15 characters." });
    await checkCopy(ad);
    if (req.body.copy && ad.doctorReview) ad.medApproved = undefined;
    await ad.save();
    await audit(req, "edit", "ad", { before, after: ad });
    res.json({ success: true, data: { item: ad } });
  })
);

// Stage moves with gates: Ready needs copy, files and approvals; Testing needs name, link and launch date.
router.post(
  "/:id/stage",
  requirePage("adeng", "e"),
  h(async (req, res) => {
    const ad = await Ad.findById(req.params.id);
    if (!ad) return res.status(404).json({ success: false, message: "Ad not found." });
    const to = req.body.stage;
    if (!AD_STAGES.includes(to)) return res.status(422).json({ success: false, message: "Unknown stage." });
    if (req.user.role === "writer" || req.user.role === "video") return res.status(403).json({ success: false, message: "Only the Performance Marketer or Head moves ads between stages." });
    const fail = (m) => res.status(422).json({ success: false, message: m });
    if (to === "Brief" && (!ad.hypothesis || ad.hypothesis.length < 15 || !ad.variable || !ad.segment)) return fail("Brief needs segment, one variable and a hypothesis.");
    if (to === "Ready") {
      if (!ad.copy?.hook || !ad.copy?.primary) return fail("Copy (hook and primary text) is required.");
      if (!isFullUrl(ad.files?.final)) return fail("Final creative link is required.");
      if (ad.doctorReview && !ad.medApproved?.at) return fail("Medical review is required before Ready.");
      if (!ad.headApproved?.at) return fail("The Head must approve the ad before Ready.");
      await checkCopy(ad);
    }
    if (to === "Testing") {
      if (!/^.+\|.+\|.+\|.+$/.test(ad.name)) return fail("Ad name must follow Month | Audience | Variable | Version.");
      if (!isFullUrl(ad.link)) return fail("Add the ad link before launch.");
      ad.launchDate = ad.launchDate || todayIST();
    }
    const before = ad.stage;
    ad.stage = to;
    await ad.save();
    await audit(req, "edit", "ad", { id: ad._id, label: `${ad.name}: ${before} → ${to}`, before: { stage: before }, after: { stage: to } });
    if (to === "Stopped") await raiseAlert({ key: `adstop:${ad._id}`, type: "campaign_paused", targetRole: "head", text: `Ad stopped: ${ad.name}. Sales notified of pause.`, link: `/adeng?ad=${ad._id}`, severity: "info" });
    res.json({ success: true, data: { item: ad } });
  })
);

// Medical (first, when flagged) and Head approval of copy.
router.post(
  "/:id/approve",
  requirePage(["adeng", "approve"], "a"),
  h(async (req, res) => {
    const ad = await Ad.findById(req.params.id);
    if (!ad) return res.status(404).json({ success: false, message: "Ad not found." });
    if (String(ad.createdBy) === String(req.user._id)) return res.status(403).json({ success: false, message: "You cannot approve your own ad." });
    await checkCopy(ad);
    if (req.user.role === "med") ad.medApproved = { by: req.user._id, at: new Date() };
    else if (isBoss(req.user)) {
      if (ad.doctorReview && !ad.medApproved?.at) return res.status(422).json({ success: false, message: "Medical review comes first." });
      ad.headApproved = { by: req.user._id, at: new Date() };
    } else return res.status(403).json({ success: false, message: "Only the Medical Reviewer or Head can approve." });
    await ad.save();
    await audit(req, "approve", "ad", { id: ad._id, label: ad.name });
    res.json({ success: true, data: { item: ad } });
  })
);

// Daily metrics: manual form or CSV fallback (idempotent on date).
const upsertMetric = (ad, m) => {
  const row = { date: m.date, spend: +m.spend || 0, impressions: +m.impressions || 0, views3s: +m.views3s || 0, clicks: +m.clicks || 0, leads: +m.leads || 0, qualified: +m.qualified || 0, frequency: +m.frequency || 0, source: m.source || "manual" };
  const i = ad.metrics.findIndex((x) => x.date === m.date);
  if (i >= 0) ad.metrics.splice(i, 1, row);
  else ad.metrics.push(row);
};

router.post(
  "/:id/metrics",
  requirePage("adeng", "e"),
  h(async (req, res) => {
    const ad = await Ad.findById(req.params.id);
    if (!ad) return res.status(404).json({ success: false, message: "Ad not found." });
    const rows = Array.isArray(req.body.rows) ? req.body.rows : [req.body];
    for (const m of rows) if (/^\d{4}-\d{2}-\d{2}$/.test(m.date || "")) upsertMetric(ad, m);
    const settings = await getSettings();
    if (["Testing", "Scaling"].includes(ad.stage)) {
      const v = adVerdict(ad, settings);
      if (ad.verdict?.code !== v.code) {
        ad.verdictHistory.push({ code: v.code, at: new Date() });
        if (["Stop", "Refresh", "Scale"].includes(v.code))
          for (const r of ["perf", "head"]) await raiseAlert({ key: `verdict:${ad._id}:${v.code}:${todayIST()}:${r}`, type: "ad_verdict", targetRole: r, text: `${ad.name}: verdict ${v.code}. ${v.action}`, link: `/adeng?ad=${ad._id}`, severity: v.code === "Stop" ? "bad" : "warn" });
      }
      ad.verdict = { code: v.code, reason: v.reason, action: v.action, at: new Date() };
    }
    await ad.save();
    await audit(req, "edit", "ad_metrics", { id: ad._id, label: `${ad.name}: ${rows.length} day(s)` });
    res.json({ success: true, data: { item: withVerdict(ad, settings) } });
  })
);

// CSV paste for many ads: ad name or id, date, spend, impressions, views3s, clicks, leads, qualified, frequency
router.post(
  "/metrics/csv",
  requirePage("adeng", "e"),
  h(async (req, res) => {
    const lines = String(req.body.csv || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    let written = 0;
    const errors = [];
    for (const [i, line] of lines.entries()) {
      const [ref, date, ...n] = line.split(/\t|,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((s) => s.replace(/^"|"$/g, "").trim());
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "")) {
        if (i) errors.push(`Line ${i + 1}: date must be YYYY-MM-DD.`);
        continue;
      }
      const ad = /^[a-f0-9]{24}$/i.test(ref) ? await Ad.findById(ref) : await Ad.findOne({ $or: [{ name: ref }, { extId: ref }] });
      if (!ad) {
        errors.push(`Line ${i + 1}: no ad named "${ref}".`);
        continue;
      }
      const [spend, impressions, views3s, clicks, leads, qualified, frequency] = n;
      upsertMetric(ad, { date, spend, impressions, views3s, clicks, leads, qualified, frequency, source: "csv" });
      await ad.save();
      written++;
    }
    await audit(req, "import", "ad_metrics", { label: `CSV ${written} rows` });
    res.json({ success: true, data: { written, errors } });
  })
);

// Day-3 read: snapshot numbers prefilled from metrics.
router.post(
  "/:id/day3",
  requirePage("adeng", "e"),
  h(async (req, res) => {
    const ad = await Ad.findById(req.params.id);
    if (!ad) return res.status(404).json({ success: false, message: "Ad not found." });
    const t = adTotals(ad.metrics.slice(0, 3));
    ad.day3 = { spend: t.spend, leads: t.leads, qualified: t.qualified, cpql: t.cpql, ctr: t.ctr, hookRate: t.hookRate, note: req.body.note, at: new Date() };
    await ad.save();
    await audit(req, "edit", "ad", { id: ad._id, label: `${ad.name}: Day-3 read` });
    res.json({ success: true, data: { item: ad } });
  })
);

// Monday decision (Head): Scale up / Keep running / Iterate / Stop + mandatory one-line learning.
router.post(
  "/:id/decision",
  requirePage("adeng", "e"),
  h(async (req, res) => {
    if (!isBoss(req.user)) return res.status(403).json({ success: false, message: "The Head records the weekly decision." });
    const { decision, learning } = req.body;
    if (!["Scale up", "Keep running", "Iterate", "Stop"].includes(decision)) return res.status(422).json({ success: false, message: "Choose a decision." });
    if (String(learning || "").trim().length < 10) return res.status(422).json({ success: false, message: "The one-line learning is mandatory." });
    const ad = await Ad.findById(req.params.id);
    if (!ad) return res.status(404).json({ success: false, message: "Ad not found." });
    const week = mondayOf(todayIST());
    ad.decision = { week, decision, learning, by: req.user._id, at: new Date() };
    if (decision === "Stop") ad.stage = "Stopped";
    if (decision === "Scale up") ad.stage = "Scaling";
    await ad.save();
    const t = adTotals(ad.metrics);
    await LibraryItem.create({ kind: "adlearning", text: learning, week, variable: ad.variable, decision, cpql: t.cpql ? Math.round(t.cpql) : undefined, notes: ad.name, createdBy: req.user._id });
    let next = null;
    if (decision === "Iterate") {
      const v = (ad.name.match(/v(\d+)\s*$/i) || [])[1];
      next = await Ad.create({
        name: v ? ad.name.replace(/v\d+\s*$/i, `v${Number(v) + 1}`) : `${ad.name} | v2`,
        stage: "Brief", week: addDays(week, 7), segment: ad.segment, angle: ad.angle, format: ad.format, variable: ad.variable,
        hypothesis: ad.hypothesis, budget: ad.budget, targetCpql: ad.targetCpql, parent: ad._id, platform: ad.platform, createdBy: req.user._id,
      });
    }
    await audit(req, "approve", "ad_decision", { id: ad._id, label: `${ad.name}: ${decision}`, after: ad.decision });
    res.json({ success: true, data: { item: ad, next } });
  })
);

// Budget change proposal: Head decides up to the limit, Owner above it.
router.post(
  "/:id/budget-proposal",
  requirePage("adeng", "e"),
  h(async (req, res) => {
    const ad = await Ad.findById(req.params.id).lean();
    if (!ad) return res.status(404).json({ success: false, message: "Ad not found." });
    const settings = await getSettings();
    const amount = Number(req.body.amount) || 0;
    if (String(req.body.reason || "").length < 10) return res.status(422).json({ success: false, message: "Give a reason of at least 10 characters." });
    const p = await Proposal.create({
      title: `Budget change: ${ad.name} → ₹${amount}/day`, kind: "budget", reason: req.body.reason, impact: req.body.impact, risk: req.body.risk, amount,
      needsOwner: Math.abs(amount - (ad.budget || 0)) * 30 > settings.budgetApprovalLimit, ref: { model: "Ad", id: String(ad._id) }, createdBy: req.user._id,
    });
    await audit(req, "create", "proposal", { after: p });
    await raiseAlert({ key: `prop:${p._id}`, type: "approval_waiting", targetRole: p.needsOwner ? "owner" : "head", text: p.title, link: "/approve", severity: "info" });
    res.status(201).json({ success: true, data: { item: p } });
  })
);

export default router;
