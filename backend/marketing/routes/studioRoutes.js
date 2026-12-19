import express from "express";
import { CLINIC_CONTEXT, FORMAT_WORDS, FIVE_PILLARS, SEGMENTS } from "../config/seedData.js";
import { isBoss, requirePage } from "../middleware/access.js";
import ContentItem from "../models/ContentItem.js";
import LibraryItem from "../models/LibraryItem.js";
import { requiredRules } from "../services/pipelineService.js";
import StudioPiece from "../models/StudioPiece.js";
import { raiseAlert } from "../services/alertService.js";
import { audit } from "../services/auditService.js";
import { askClaude } from "../services/claudeService.js";
import { scanClaims } from "../services/claimScanner.js";
import { getSettings } from "../services/settingsService.js";
import { HUMAN_CHECKS, qualityScore, stepGate } from "../services/studioQuality.js";
import { asyncHandler } from "../utils/asyncHandler.js";

const router = express.Router();
const h = asyncHandler;
const scriptRules = (piece, slot) =>
  requiredRules(slot || { platform: "all", format: piece.brief?.format }, "script");
const FIELDS = ["brief", "research", "angle", "hooks", "chosenHook", "structure", "draft", "caption", "hashtags", "meta", "humanChecks", "learning"];

const pastTexts = async (exceptId) => {
  const [pieces, items] = await Promise.all([
    StudioPiece.find({ _id: { $ne: exceptId } }).sort("-createdAt").limit(200).select("brief.title hooks chosenHook").lean(),
    ContentItem.find({ title: { $ne: "" }, studioPiece: { $ne: exceptId } }).sort("-postDate").limit(200).select("title").lean(),
  ]);
  return [...pieces.map((p) => `${p.brief?.title || ""} ${p.hooks?.[p.chosenHook] || ""}`), ...items.map((i) => i.title)];
};

const refreshQuality = async (p) => {
  const claims = await scanClaims([p.brief?.title, ...(p.hooks || []), p.draft, p.caption]);
  p.claimIssues = claims.issues;
  p.quality = { ...qualityScore(p, { pastTexts: await pastTexts(p._id), claimOk: claims.ok }), at: new Date() };
  return p;
};

const canEdit = (req, p) => isBoss(req.user) || String(p.author) === String(req.user._id);

router.get(
  "/",
  requirePage(["wdesk", "approve"], "v"),
  h(async (req, res) => {
    const q = {};
    if (typeof req.query.status === "string") q.status = req.query.status;
    if (req.query.mine === "true") q.author = req.user._id;
    const items = await StudioPiece.find(q).populate("author", "name").sort("-updatedAt").limit(300);
    res.json({ success: true, data: { items, humanChecks: HUMAN_CHECKS, formatWords: FORMAT_WORDS, segments: SEGMENTS, pillars: FIVE_PILLARS } });
  })
);

router.get(
  "/:id",
  requirePage(["wdesk", "approve", "cprod"], "v"),
  h(async (req, res) => {
    const p = await StudioPiece.findById(req.params.id).populate("author", "name").populate("reviewNotes.by", "name role");
    if (!p) return res.status(404).json({ success: false, message: "Piece not found." });
    const slot = p.contentItem ? await ContentItem.findById(p.contentItem).select("platform format").lean() : null;
    const rules = await scriptRules(p, slot);
    res.json({ success: true, data: { item: p, humanChecks: HUMAN_CHECKS, rules } });
  })
);

// Create a piece, optionally prefilled from a plan slot.
router.post(
  "/",
  requirePage("wdesk", "e"),
  h(async (req, res) => {
    const brief = { ...(req.body.brief || {}) };
    let contentItem;
    if (req.body.contentItem) {
      contentItem = await ContentItem.findById(req.body.contentItem);
      if (!contentItem) return res.status(404).json({ success: false, message: "Plan slot not found." });
      if (contentItem.studioPiece) return res.status(409).json({ success: false, message: "This slot already has a Studio piece." });
      Object.assign(brief, { title: brief.title || contentItem.title, pillar: brief.pillar || contentItem.pillar, funnel: brief.funnel || contentItem.funnel, doctorReview: contentItem.doctorReview, primaryKeyword: brief.primaryKeyword || contentItem.keyword?.primary, due: contentItem.deadlines.get("script") });
      const fmtMap = { reel: "reel", short: "reel", carousel: "carousel", youtube: "youtube", blog: "blog", post: "post", whatsapp: "whatsapp", story: "story", gbp: "gbp" };
      brief.format = brief.format || fmtMap[contentItem.format] || "post";
    }
    const p = await StudioPiece.create({ brief, author: req.user._id, contentItem: contentItem?._id });
    if (contentItem) {
      contentItem.studioPiece = p._id;
      await contentItem.save();
    }
    await audit(req, "create", "studio_piece", { after: p, label: brief.title });
    res.status(201).json({ success: true, data: { item: p } });
  })
);

router.patch(
  "/:id",
  requirePage("wdesk", "e"),
  h(async (req, res) => {
    const p = await StudioPiece.findById(req.params.id);
    if (!p) return res.status(404).json({ success: false, message: "Piece not found." });
    if (!canEdit(req, p)) return res.status(403).json({ success: false, message: "Only the author can edit this piece." });
    if (["In review", "Approved"].includes(p.status) && !isBoss(req.user)) return res.status(422).json({ success: false, message: "This piece is in review." });
    const before = p.toObject();
    FIELDS.forEach((k) => req.body[k] !== undefined && p.set(k, req.body[k]));
    if (req.body.humanChecks) p.systemTicked = false;
    await refreshQuality(p);
    await p.save();
    await audit(req, "edit", "studio_piece", { before, after: p });
    res.json({ success: true, data: { item: p } });
  })
);

// Move to the next step only when the current step's gate passes (§7.3).
router.post(
  "/:id/step",
  requirePage("wdesk", "e"),
  h(async (req, res) => {
    const p = await StudioPiece.findById(req.params.id);
    if (!p) return res.status(404).json({ success: false, message: "Piece not found." });
    if (!canEdit(req, p)) return res.status(403).json({ success: false, message: "Only the author can move this piece." });
    const to = Number(req.body.to);
    if (!(to >= 1 && to <= 8)) return res.status(422).json({ success: false, message: "Step must be 1 to 8." });
    await refreshQuality(p);
    if (to > p.step) {
      for (let s = p.step; s < to; s++) {
        const err = stepGate(p, s);
        if (err) {
          await p.save();
          return res.status(422).json({ success: false, message: `Step ${s}: ${err}`, data: { item: p } });
        }
      }
    }
    p.step = to;
    await p.save();
    res.json({ success: true, data: { item: p } });
  })
);

// Step 8 submit: quality ≥ 80, no risky words, platform script checklist ticked.
router.post(
  "/:id/submit",
  requirePage("wdesk", "e"),
  h(async (req, res) => {
    const p = await StudioPiece.findById(req.params.id);
    if (!p) return res.status(404).json({ success: false, message: "Piece not found." });
    if (!canEdit(req, p)) return res.status(403).json({ success: false, message: "Only the author can submit this piece." });
    await refreshQuality(p);
    for (let s = 1; s <= 7; s++) {
      const err = stepGate(p, s);
      if (err) return res.status(422).json({ success: false, message: `Step ${s}: ${err}` });
    }
    const it = p.contentItem ? await ContentItem.findById(p.contentItem) : null;
    const required = (await scriptRules(p, it)).filter((r) => r.required);
    const ticked = new Set((req.body.checklist || []).map(String));
    const missing = required.filter((r) => !ticked.has(String(r._id)));
    if (missing.length) return res.status(422).json({ success: false, message: `Tick the script checklist: ${missing.map((m) => m.text).join("; ")}` });
    const before = p.toObject();
    p.status = "In review";
    p.step = 8;
    p.submittedAt = new Date();
    await p.save();
    if (it?.stage === "script") {
      it.checklist.set("script", [...ticked]);
      it.author = p.author;
      await it.save();
    }
    await raiseAlert({ key: `studio:${p._id}:${p.submittedAt.getTime()}`, type: "approval_waiting", targetRole: p.brief?.doctorReview ? "med" : "head", text: `Studio piece in review: ${p.brief?.title}`, link: `/wdesk?piece=${p._id}`, severity: "info" });
    await audit(req, "edit", "studio_piece", { before, after: p, label: `${p.brief?.title}: submitted` });
    res.json({ success: true, data: { item: p } });
  })
);

// Review: Head (and Medical first when marked) approves or sends back with notes of at least 10 characters.
router.post(
  "/:id/review",
  requirePage(["wdesk", "approve"], "a"),
  h(async (req, res) => {
    const p = await StudioPiece.findById(req.params.id);
    if (!p) return res.status(404).json({ success: false, message: "Piece not found." });
    if (p.status !== "In review") return res.status(422).json({ success: false, message: "This piece is not in review." });
    if (String(p.author) === String(req.user._id)) return res.status(403).json({ success: false, message: "A person cannot approve a piece they authored." });
    const { decision, note } = req.body;
    const before = p.toObject();
    if (decision === "changes") {
      if (String(note || "").trim().length < 10) return res.status(422).json({ success: false, message: "Notes of at least 10 characters are required." });
      if (!isBoss(req.user) && req.user.role !== "med") return res.status(403).json({ success: false, message: "Only the Head or Medical Reviewer reviews pieces." });
      p.status = "Changes requested";
      p.rework += 1;
      p.step = 6;
      p.reviewNotes.push({ note, by: req.user._id, at: new Date() });
      await raiseAlert({ key: `studioback:${p._id}:${Date.now()}`, type: "sent_back", targetUser: p.author, text: `Changes requested: ${p.brief?.title} — ${note}`, link: `/wdesk?piece=${p._id}` });
    } else if (decision === "approve") {
      if (p.brief?.doctorReview && !p.medApproved?.at) {
        if (req.user.role !== "med") return res.status(422).json({ success: false, message: "Medical review comes first." });
        p.medApproved = { by: req.user._id, at: new Date() };
        await raiseAlert({ key: `studio-head:${p._id}`, type: "approval_waiting", targetRole: "head", text: `Studio piece ready for Head review: ${p.brief?.title}`, link: `/wdesk?piece=${p._id}`, severity: "info" });
      } else {
        if (!isBoss(req.user)) return res.status(403).json({ success: false, message: "The Head gives the final approval." });
        p.status = "Approved";
        p.approvedAt = new Date();
        p.reviewer = req.user._id;
        p.firstPass = p.rework === 0;
        if (note) p.reviewNotes.push({ note, by: req.user._id, at: new Date() });
      }
    } else return res.status(422).json({ success: false, message: "Decision must be approve or changes." });
    await p.save();
    await audit(req, decision === "approve" ? "approve" : "send_back", "studio_piece", { before, after: p, label: p.brief?.title });
    res.json({ success: true, data: { item: p } });
  })
);

// Content Autopilot "Write piece" (§7.4). Output goes into Studio fields, marked AI-written; claim scan runs.
router.post(
  "/:id/ai",
  requirePage("wdesk", "e"),
  h(async (req, res) => {
    const p = await StudioPiece.findById(req.params.id);
    if (!p) return res.status(404).json({ success: false, message: "Piece not found." });
    const settings = await getSettings();
    const it = p.contentItem ? await ContentItem.findById(p.contentItem).lean() : null;
    const rules = await scriptRules(p, it);
    const voc = await LibraryItem.find({ kind: "voc" }).sort("-timesHeard").limit(8).lean();
    const voice = await LibraryItem.findOne({ kind: "voice" }).sort("-version").lean();
    const seg = SEGMENTS.find((s) => s.code === p.brief?.segment);
    const [min, max] = FORMAT_WORDS[p.brief?.format] || [80, 150];
    const prompt = `${CLINIC_CONTEXT}
Brand voice: ${voice?.text || "warm, calm, parent-first, simple words"}.
Piece brief: ${JSON.stringify(p.brief)}
Segment: ${seg ? `${seg.code} ${seg.name}: ${seg.who}` : "not set"}
Keyword card: ${JSON.stringify(it?.keyword || {})}
Platform rules for the script step: ${rules.map((r) => r.text).join("; ")}
Top real parent questions: ${voc.map((v) => v.text).join(" | ")}
Format length: ${min} to ${max} words.
Existing research from the writer: ${JSON.stringify(p.research || {})}
Return JSON with keys: pains (array of 3+), keywords (array 3+), facts (array of "fact | source", only from the given research; else empty), insight, gap, pov, promise, hooks (array of 5, each under 12 words), structure (object of section name -> text), draft (string), caption (string), hashtags (array).`;
    const { data, claims } = await askClaude(req, { purpose: "studio_write_piece", prompt, json: true, maxTokens: 3000 });
    const before = p.toObject();
    p.research = { ...p.research, pains: data.pains || p.research?.pains, keywords: data.keywords || p.research?.keywords, facts: (data.facts || []).length ? data.facts : p.research?.facts };
    p.angle = { insight: data.insight, gap: data.gap, pov: data.pov, promise: data.promise };
    p.hooks = data.hooks || p.hooks;
    p.structure = data.structure || p.structure;
    p.draft = data.draft || p.draft;
    p.caption = data.caption || p.caption;
    p.hashtags = data.hashtags || p.hashtags;
    p.aiWritten = true;
    await refreshQuality(p);
    if (settings.aiMode === "no_writer" && claims.ok) {
      HUMAN_CHECKS.forEach((c) => (p.humanChecks = { ...(p.humanChecks || {}), [c]: true }));
      p.systemTicked = true;
      p.chosenHook = 0;
      await refreshQuality(p);
      if (p.quality.score >= 80) {
        p.status = "In review";
        p.submittedAt = new Date();
      }
    }
    p.markModified("humanChecks");
    await p.save();
    await audit(req, "ai_draft", "studio_piece", { before, after: p, label: p.brief?.title });
    res.json({ success: true, data: { item: p, claims } });
  })
);

export default router;
