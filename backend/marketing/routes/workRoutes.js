import express from "express";
import { ROLE_KPIS } from "../config/kpis.js";
import { BOSS_ROLES, ROLE_KEYS } from "../config/roles.js";
import { FUNNEL, PILLARS, PLATFORMS, SEGMENTS } from "../config/seedData.js";
import { isBoss, requirePage } from "../middleware/access.js";
import Ad from "../models/Ad.js";
import ContentItem from "../models/ContentItem.js";
import Event from "../models/Event.js";
import Experiment from "../models/Experiment.js";
import Keyword from "../models/Keyword.js";
import KpiLog from "../models/KpiLog.js";
import LibraryItem, { LIBRARY_KINDS } from "../models/LibraryItem.js";
import MonthlyPlan from "../models/MonthlyPlan.js";
import Partner, { PARTNER_STAGES } from "../models/Partner.js";
import PlatformWeek from "../models/PlatformWeek.js";
import PlaybookRule from "../models/PlaybookRule.js";
import PerformanceEntry from "../models/PerformanceEntry.js";
import { prepareRule, weeklyResearch } from "../services/playbookService.js";
import { deskSummary } from "../services/deskService.js";
import Proposal from "../models/Proposal.js";
import SeoItem from "../models/SeoItem.js";
import StudioPiece from "../models/StudioPiece.js";
import Testimonial from "../models/Testimonial.js";
import User from "../models/User.js";
import ClaimRule from "../models/ClaimRule.js";
import { audit } from "../services/auditService.js";
import { canAny } from "../services/accessService.js";
import { askClaude } from "../services/claudeService.js";
import { resetClaimCache, scanClaims } from "../services/claimScanner.js";
import { autoVal, scorecard } from "../services/kpiService.js";
import { organicTargets } from "../services/organicRules.js";
import { stepOwner } from "../services/pipelineService.js";
import { details, validateSetup } from "../services/scoreView.js";
import { getSettings, saveSettings } from "../services/settingsService.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { crudRouter } from "../utils/crudRouter.js";
import { addDays, periodRange, todayIST } from "../utils/dates.js";

const router = express.Router();
const h = asyncHandler;

/* ---------- Reference data for forms ---------- */
router.get("/reference", h(async (req, res) => res.json({ success: true, data: { segments: SEGMENTS, pillars: PILLARS, funnel: FUNNEL, platforms: PLATFORMS.map((p) => ({ key: p.key, name: p.name, owner: p.owner, content: p.content })), partnerStages: PARTNER_STAGES } })));

/* ---------- Claim scanner (any role) and claim rules (Head with Medical's agreement) ---------- */
router.post("/claims/scan", h(async (req, res) => res.json({ success: true, data: await scanClaims(req.body.text, { context: req.body.context === "ad" ? "ad" : "all" }) })));
router.use(
  "/claims/rules",
  crudRouter(ClaimRule, { page: "approve", entity: "claim_rule", viewLevel: "v", editLevel: "a", sort: "severity label", beforeSave: async (req, body) => { new RegExp(body.pattern || "x"); resetClaimCache(); } })
);

/* ---------- Platform Playbook rules: new required rules need Head approval ---------- */
router.use(
  "/playbook",
  crudRouter(PlaybookRule, {
    page: ["pplay", "wdesk"],
    editPage: "pplay",
    entity: "playbook_rule",
    sort: "platform step",
    allow: ["platform", "formats", "step", "text", "required", "source", "active", "status", "finding", "templateIndex"],
    populate: { path: "createdBy", select: "name role" },
    beforeSave: prepareRule,
    canDelete: (req) => isBoss(req.user),
  })
);

/* ---------- Libraries: hooks, swipe file, CTAs, brand voice, idea inbox, VoC, research log, ad learnings, trends, series ---------- */
const libraryPages = {
  voc: ["lab", "intel"],
  idea: ["lab", "rdesk"], research: ["lab", "rdesk", "pplay"],
  adlearning: ["lab", "adeng"], trend: ["lab", "orgeng"], series: ["lab", "orgeng"],
};
const requireLibrary = (level) => (req, res, next) =>
  requirePage(libraryPages[req.params.kind] || "lab", level)(req, res, next);

router.get(
  "/library/:kind",
  requireLibrary("v"),
  h(async (req, res) => {
    if (!LIBRARY_KINDS.includes(req.params.kind)) return res.status(404).json({ success: false, message: "Unknown library." });
    const sort = req.params.kind === "idea" ? "-ice -createdAt" : "-createdAt";
    const q = { kind: req.params.kind };
    if (req.params.kind === "trend" && req.query.all !== "true") q.$or = [{ useBefore: { $gte: todayIST() } }, { useBefore: null }, { useBefore: "" }];
    const items = await LibraryItem.find(q).populate("createdBy", "name role").sort(sort).limit(1000);
    const progress = req.params.kind === "research" ? await weeklyResearch(req.user) : undefined;
    res.json({ success: true, data: { items, progress } });
  })
);

const LIB_EDIT = { voice: ["head", "owner"], cta: ["writer", "head", "owner"], series: ["writer", "head", "owner"] };
router.post(
  "/library/:kind",
  requireLibrary("e"),
  h(async (req, res) => {
    const { kind } = req.params;
    if (!LIBRARY_KINDS.includes(kind)) return res.status(404).json({ success: false, message: "Unknown library." });
    if (LIB_EDIT[kind] && !LIB_EDIT[kind].includes(req.user.role)) return res.status(403).json({ success: false, message: "You cannot add to this library." });
    const body = { ...req.body, kind, createdBy: req.user._id };
    if (!isBoss(req.user) || !["idea", "research"].includes(kind) || !ROLE_KEYS.includes(body.deskRole)) delete body.deskRole;
    delete body._id;
    if (["hook", "cta", "swipe"].includes(kind)) {
      const s = await scanClaims(body.text);
      if (!s.ok) return res.status(422).json({ success: false, message: `Risky claim words: ${s.blocks.map((b) => b.matches.join(", ")).join("; ")}` });
    }
    if (kind === "voice") body.version = ((await LibraryItem.findOne({ kind }).sort("-version").lean())?.version || 0) + 1;
    const item = await LibraryItem.create(body);
    await audit(req, "create", `library_${kind}`, { after: item });
    res.status(201).json({ success: true, data: { item } });
  })
);

router.patch(
  "/library/:kind/:id",
  requireLibrary("e"),
  h(async (req, res) => {
    const roles = LIB_EDIT[req.params.kind];
    if (roles && !roles.includes(req.user.role)) return res.status(403).json({ success: false, message: "You cannot edit this library." });
    const item = await LibraryItem.findOne({ _id: req.params.id, kind: req.params.kind });
    if (!item) return res.status(404).json({ success: false, message: "Not found." });
    if (!isBoss(req.user) && String(item.createdBy) !== String(req.user._id)) return res.status(403).json({ success: false, message: "Only the person who added it, or the Head, can change it." });
    const before = item.toObject();
    const body = { ...req.body };
    ["_id", "kind", "createdBy", "deskRole"].forEach((k) => delete body[k]);
    item.set(body);
    await item.save();
    await audit(req, "edit", `library_${req.params.kind}`, { before, after: item });
    res.json({ success: true, data: { item } });
  })
);

router.delete(
  "/library/:kind/:id",
  requireLibrary("e"),
  h(async (req, res) => {
    const roles = LIB_EDIT[req.params.kind];
    if (roles && !roles.includes(req.user.role)) return res.status(403).json({ success: false, message: "You cannot edit this library." });
    const item = await LibraryItem.findOne({ _id: req.params.id, kind: req.params.kind });
    if (!item) return res.status(404).json({ success: false, message: "Not found." });
    if (!isBoss(req.user) && String(item.createdBy) !== String(req.user._id)) return res.status(403).json({ success: false, message: "Only the person who added it, or the Head, can delete it." });
    await item.deleteOne();
    await audit(req, "delete", `library_${req.params.kind}`, { before: item });
    res.json({ success: true });
  })
);

/* ---------- Trust & Testimonials: consent set by Medical Reviewer only ---------- */
router.use(
  "/testimonials",
  crudRouter(Testimonial, {
    page: "trust",
    entity: "testimonial",
    beforeSave: async (req, body, existing) => {
      delete body.consentBy;
      delete body.consentAt;
      if (body.consent !== undefined && body.consent !== (existing?.consent || "Verify")) {
        if (req.user.role !== "med" || !canAny(req.access, ["trust"], "a")) throw Object.assign(new Error("Consent requires a Medical Reviewer with approval access."), { statusCode: 403 });
        body.consentBy = req.user._id;
        body.consentAt = new Date();
      }
      if (!existing && req.user.role !== "med") body.consent = "Verify";
    },
  })
);
router.patch(
  "/testimonials/:id/consent",
  requirePage("trust", "a"),
  h(async (req, res) => {
    if (req.user.role !== "med") return res.status(403).json({ success: false, message: "Only the Medical Reviewer sets consent." });
    if (!["Yes", "No", "Verify"].includes(req.body.consent)) return res.status(422).json({ success: false, message: "Consent must be Yes, No or Verify." });
    const t = await Testimonial.findById(req.params.id);
    if (!t) return res.status(404).json({ success: false, message: "Not found." });
    const before = t.toObject();
    Object.assign(t, { consent: req.body.consent, consentBy: req.user._id, consentAt: new Date() });
    await t.save();
    await audit(req, "approve", "testimonial_consent", { before, after: t, label: `${t.who}: consent ${t.consent}` });
    res.json({ success: true, data: { item: t } });
  })
);

/* ---------- Partners, events, experiments ---------- */
router.use(
  "/partners",
  crudRouter(Partner, {
    page: "partners",
    entity: "partner",
    sort: "stage name",
    beforeSave: async (req, body, existing) => {
      if (body.stage && body.stage !== existing?.stage) body.stageLog = [...(existing?.stageLog || []), { stage: body.stage, at: new Date() }];
    },
  })
);
router.use(
  "/events",
  crudRouter(Event, {
    page: "partners",
    entity: "event",
    sort: "-date",
    beforeSave: async (req, body, existing) => {
      if (body.status === "Approved" && existing?.status !== "Approved") {
        if (!BOSS_ROLES.includes(req.user.role)) throw Object.assign(new Error("The Head approves the event budget."), { statusCode: 403 });
        body.budgetApproved = { by: req.user._id, at: new Date() };
      }
    },
  })
);
router.use(
  "/experiments",
  crudRouter(Experiment, {
    page: ["lab", "adeng"],
    entity: "experiment",
    beforeSave: async (req, body, existing) => {
      if (body.status === "Concluded" && existing?.status !== "Concluded") body.decidedAt = new Date();
    },
  })
);

/* ---------- Organic Growth Engine ---------- */
router.use("/platform-weeks", crudRouter(PlatformWeek, { page: "orgeng", entity: "platform_week", sort: "-week platform" }));
router.get(
  "/organic/targets",
  requirePage("orgeng", "v"),
  h(async (req, res) => {
    const s = await getSettings();
    const goal = Number(req.query.goal) || s.monthlyQualGoalOrganic;
    res.json({ success: true, data: { goal, rates: s.organicRates, shares: s.platformShare, ...organicTargets(goal, s.organicRates, s.platformShare) } });
  })
);

/* ---------- Proposals and the Approvals inbox ---------- */
router.post(
  "/proposals",
  requirePage(["approve", "adeng", "rdesk"], "e"),
  h(async (req, res) => {
    const { title, kind, reason, impact, risk, amount } = req.body;
    if (!title || String(reason || "").length < 10) return res.status(422).json({ success: false, message: "Title and a reason of at least 10 characters are required." });
    const s = await getSettings();
    const p = await Proposal.create({ title, kind, reason, impact, risk, amount, needsOwner: kind === "budget" && Number(amount) > s.budgetApprovalLimit, createdBy: req.user._id });
    await audit(req, "create", "proposal", { after: p });
    res.status(201).json({ success: true, data: { item: p } });
  })
);

router.post(
  "/proposals/:id/decide",
  requirePage("approve", "a"),
  h(async (req, res) => {
    const p = await Proposal.findById(req.params.id);
    if (!p) return res.status(404).json({ success: false, message: "Not found." });
    if (p.status !== "pending") return res.status(422).json({ success: false, message: "Already decided." });
    if (String(p.createdBy) === String(req.user._id)) return res.status(403).json({ success: false, message: "You cannot decide your own proposal." });
    const allowed = p.needsOwner ? ["owner"] : p.kind === "claim" ? ["med", "head", "owner"] : ["head", "owner"];
    if (!allowed.includes(req.user.role)) return res.status(403).json({ success: false, message: p.needsOwner ? "Above the approval limit: the Owner decides." : "You cannot decide this proposal." });
    const before = p.toObject();
    p.status = req.body.approve ? "approved" : "rejected";
    p.decidedBy = req.user._id;
    p.decidedAt = new Date();
    p.decisionNote = req.body.note;
    await p.save();
    if (p.status === "approved" && p.kind === "budget" && p.ref?.model === "Ad") await Ad.findByIdAndUpdate(p.ref.id, { budget: p.amount });
    await audit(req, "approve", "proposal", { before, after: p });
    res.json({ success: true, data: { item: p } });
  })
);

router.get(
  "/approvals",
  requirePage("approve"),
  h(async (req, res) => {
    const s = await getSettings();
    const role = req.user.role;
    const items = await ContentItem.find({ stage: { $in: ["sappr", "final"] } }).sort("postDate").lean();
    const content = items.filter((i) => stepOwner(i, i.stage, s) === role || (BOSS_ROLES.includes(role) && stepOwner(i, i.stage, s) === "head"));
    const studio = await StudioPiece.find({ status: "In review" }).populate("author", "name").lean();
    const studioMine = studio.filter((p) => (p.brief?.doctorReview && !p.medApproved?.at ? role === "med" : BOSS_ROLES.includes(role)));
    const ads = await Ad.find({ stage: { $in: ["Script", "Creative"] } }).lean();
    const adsMine = ads.filter((a) => (role === "med" ? a.doctorReview && !a.medApproved?.at : BOSS_ROLES.includes(role) && !a.headApproved?.at && (!a.doctorReview || a.medApproved?.at)));
    const proposals = await Proposal.find({ status: "pending" }).populate("createdBy", "name role").sort("-createdAt").lean();
    const propsMine = proposals.filter((p) => (p.needsOwner ? role === "owner" : p.kind === "claim" ? ["med", "head", "owner"].includes(role) : BOSS_ROLES.includes(role)));
    const rules = BOSS_ROLES.includes(role) ? await PlaybookRule.find({ status: "pending" }).lean() : [];
    const articles = await SeoItem.find({ kind: "article", status: { $in: ["Draft", "In review"] } }).lean();
    const articlesMine = role === "med" ? articles.filter((a) => !a.data?.doctorApproved) : BOSS_ROLES.includes(role) ? articles.filter((a) => a.data?.doctorApproved && a.status === "In review") : [];
    const consent = ["med"].includes(role) ? await Testimonial.find({ consent: "Verify" }).lean() : [];
    res.json({ success: true, data: { content, studio: studioMine, ads: adsMine, proposals: propsMine, rules, articles: articlesMine, consent, all: { proposals } } });
  })
);

/* ---------- Scorecards ---------- */
router.get("/scorecards/view",requirePage("score"),h(async(req,res)=>{
  const boss = isBoss(req.user);
  const settings = await getSettings();
  const weight = settings.scoreChecklistWeight ?? 40;
  const { tab, period, person } = req.query;
  if (tab === "setup" || tab === "team") {
    if (!boss) return res.status(403).json({message:"Management access required."});
    if (tab === "setup") return res.json({success:true,data:{weight,roles:{...ROLE_KPIS,...settings.scoreRoles},sources:ROLE_KPIS}});
  }
  const users = await User.find({isActive:true,...(boss ? {role:{$ne:"owner"}} : {_id:req.user._id})}).select("name role createdAt").sort("name").lean();
  if (tab !== "team" && req.user.role === "owner" && person === String(req.user._id)) {
    users.unshift({ _id: req.user._id, name: req.user.name, role: req.user.role, createdAt: req.user.createdAt });
  }
  const allowed = canAny(req.access,["perfos"]);
  const selected = users.find(u=>String(u._id)===person) || users[0];
  const data = {users,weight};
  if(tab==="team"){
    data.cards=[];
    for(const user of users){
      const card = await details(user,period,weight,allowed,false);
      data.cards.push({...card,logs:undefined,history:undefined,reviews:card.reviews.slice(0,1)});
    }
  } else if(selected) data.card = await details(selected,period,weight,allowed,tab==="appraisal");
  res.json({success:true,data});
}));

router.put("/scorecards/setup",requirePage("score","e"),requirePage("settings","e"),h(async(req,res)=>{
  if(req.user.role!=="owner") return res.status(403).json({message:"Owner access required."});
  const patch = validateSetup(req.body);
  await saveSettings(patch,req.user._id);
  await audit(req,"edit","score_setup",{label:req.body.role,after:patch});
  res.json({success:true,data:patch});
}));

router.get(
  "/scorecards/me",
  requirePage("score", "v"),
  h(async (req, res) => res.json({ success: true, data: await scorecard(req.user, ["d", "w", "m"].includes(req.query.period) ? req.query.period : "auto") }))
);

router.get(
  "/scorecards/team",
  requirePage("score", "v"),
  h(async (req, res) => {
    if (!BOSS_ROLES.includes(req.user.role)) return res.status(403).json({ success: false, message: "Team scorecards are for the Owner and Head." });
    const users = await User.find({ isActive: true, role: { $ne: "owner" } }).sort("role name");
    const period = ["d", "w", "m"].includes(req.query.period) ? req.query.period : "auto";
    const cards = [];
    const compare = period === "m" && req.query.compare === "true";
    const reviews = compare && canAny(req.access, ["perfos"], "v")
      ? await PerformanceEntry.aggregate([{ $match: { kind: "review" } }, { $group: { _id: "$person", at: { $max: "$createdAt" } } }]) : [];
    const [from, to] = periodRange("m");
    for (const u of users) {
      const current = await scorecard(u, period);
      if (compare) {
        const previous = await scorecard(u, "m", addDays(from, -1));
        current.previous = previous.score;
        current.reviewedAt = reviews.find(r => String(r._id) === String(u._id))?.at || null;
        current.checklist = await autoVal("chk", { user: u, from, to });
      }
      cards.push(current);
    }
    res.json({ success: true, data: { cards } });
  })
);

router.post(
  "/scorecards/manual",
  requirePage("score", "e"),
  h(async (req, res) => {
    if (!BOSS_ROLES.includes(req.user.role)) return res.status(403).json({ success: false, message: "Only the Head enters manual KPI values." });
    const { userId, kpi, value, note, date } = req.body;
    if (typeof userId !== "string" || !/^[a-f\d]{24}$/i.test(userId) || !["number","string"].includes(typeof value) || !String(value).trim() || !Number.isFinite(+value) || +value<0 || (note!=null && typeof note !== "string")) return res.status(422).json({message:"Enter a valid KPI value."});
    const u = await User.findById(userId);
    if (!u) return res.status(404).json({ success: false, message: "User not found." });
    const cfg = (await getSettings()).scoreRoles?.[u.role] || ROLE_KPIS[u.role];
    const def = (cfg?.kpis || []).find((k) => k.name === kpi && k.key === "manual");
    if (!def) return res.status(422).json({ success: false, message: "That KPI is not a manual KPI for this role." });
    const periodStart = date ?? periodRange(def.period === "d" ? "w" : def.period)[0];
    if (typeof periodStart !== "string" || !/^\d{4}-\d\d-\d\d$/.test(periodStart) || !Number.isFinite(Date.parse(periodStart)) || addDays(periodStart,0)!==periodStart || periodStart>todayIST()) return res.status(422).json({message:"Choose a valid date through today."});
    const row = await KpiLog.findOneAndUpdate({ role: u.role, user: u._id, kpi, periodStart }, { value: Number(value), note, enteredBy: req.user._id }, { upsert: true, new: true });
    await audit(req, "edit", "kpi_manual", { after: row, label: `${u.name}: ${kpi} = ${value}` });
    res.json({ success: true, data: { item: row } });
  })
);

/* ---------- Role desk summary (R.2): queue, today's planned work, sent-back notes, week targets ---------- */
router.get(
  "/desk",
  requirePage("rdesk", "v"),
  h(async (req, res) => {
    const data = await deskSummary(req.user, req.query.role);
    res.json({ success: true, data });
  })
);

/* ---------- AI helpers: fill topics, ad copy ---------- */
router.post(
  "/ai/topics/:month",
  requirePage(["cplan", "wdesk"], "e"),
  h(async (req, res) => {
    const plan = await MonthlyPlan.findOne({ month: req.params.month }).lean();
    const slots = await ContentItem.find({ month: req.params.month, title: "" }).select("postDate platform format").sort("postDate").limit(60).lean();
    if (!slots.length) return res.status(422).json({ success: false, message: "No empty slots to fill." });
    const ideas = await LibraryItem.find({ kind: "idea", status: { $ne: "Used" } }).sort("-ice").limit(30).lean();
    const kws = await Keyword.find({ status: { $in: ["New", "Needs content"] } }).sort("-score").limit(20).lean();
    const used = await ContentItem.find({ title: { $ne: "" } }).sort("-postDate").limit(80).select("title").lean();
    const prompt = `Month theme: ${plan?.theme || "-"}; focus: ${plan?.focus || "-"}; goals: ${plan?.goals || "-"}.
Pillars and target shares: ${PILLARS.map((p) => `${p[0]} ${p[1]}%`).join(", ")}. Funnel stages: ${FUNNEL.join(", ")}.
Idea inbox: ${ideas.map((i) => i.text).join(" | ")}
SEO keywords needing content: ${kws.map((k) => k.keyword).join(", ")}
Topics already used (do not repeat): ${used.map((u) => u.title).join(" | ")}
Slots: ${JSON.stringify(slots.map((s) => ({ id: s._id, date: s.postDate, platform: s.platform, format: s.format })))}
Return a JSON array: [{ "id": slot id, "title": "...", "pillar": one of the pillars, "funnel": one of the funnel stages, "brief": "angle and hook idea" }]`;
    const { data } = await askClaude(req, { purpose: "autopilot_fill_topics", prompt, json: true, maxTokens: 4000 });
    const proposals = [];
    for (const d of Array.isArray(data) ? data : []) {
      const scan = await scanClaims([d.title, d.brief]);
      proposals.push({ ...d, claimOk: scan.ok, claimIssues: scan.blocks });
    }
    res.json({ success: true, data: { proposals, note: "Proposals are not saved. Tick the ones to keep, then save each slot." } });
  })
);

router.post(
  "/ai/adcopy/:id",
  requirePage("adeng", "e"),
  h(async (req, res) => {
    const ad = await Ad.findById(req.params.id).lean();
    if (!ad) return res.status(404).json({ success: false, message: "Ad not found." });
    const seg = SEGMENTS.find((s) => s.code === ad.segment);
    const prompt = `Write Meta ad copy. Segment: ${seg ? `${seg.code} ${seg.name}: ${seg.who}` : ad.segment}. Angle: ${ad.angle}. Format: ${ad.format}. Hypothesis: ${ad.hypothesis}. Doctor input: ${req.body.doctorInput || "none"}.
Never state or imply the viewer's child has a condition. Headline at most 40 characters.
Return JSON: { "hook": "...", "primary": "...", "headline": "...", "button": "...", "script": "..." }`;
    const { data, claims } = await askClaude(req, { purpose: "ad_copy", prompt, json: true, context: "ad" });
    res.json({ success: true, data: { copy: data, claims, note: claims.ok ? "Review, then save to the ad." : "Risky words found: edit before saving." } });
  })
);

export default router;
