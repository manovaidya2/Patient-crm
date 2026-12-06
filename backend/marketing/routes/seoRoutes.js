import express from "express";
import { requirePage } from "../middleware/access.js";
import Keyword from "../models/Keyword.js";
import SeoItem, { SEO_KINDS } from "../models/SeoItem.js";
import { audit } from "../services/auditService.js";
import { canAny } from "../services/accessService.js";
import { askClaude } from "../services/claudeService.js";
import { scanClaims } from "../services/claimScanner.js";
import { classifyQuery, keywordScore, onPageCheck, PAGE_REVIEW_CHECKS, pageReviewScore, timeToRank } from "../services/seoRules.js";
import { getSettings } from "../services/settingsService.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { mondayOf, todayIST } from "../utils/dates.js";
import { httpError, isFullUrl } from "../utils/validators.js";

const router = express.Router();
const h = asyncHandler;
const KW_FIELDS = ["keyword", "cluster", "intent", "targetPage", "priority", "volume", "difficulty", "fit", "status", "source"];

const scoreKw = (k, authority) => {
  k.score = keywordScore(k);
  k.timeToRank = timeToRank(k, authority);
  return k;
};

/* ---------- Keyword bank ---------- */
router.get(
  "/keywords",
  requirePage("seo", "v"),
  h(async (req, res) => {
    const items = await Keyword.find().sort("-score").limit(2000);
    res.json({ success: true, data: { items } });
  })
);

router.post(
  "/keywords",
  requirePage("seo", "e"),
  h(async (req, res) => {
    const settings = await getSettings();
    const list = Array.isArray(req.body.items) ? req.body.items : [req.body];
    const out = [];
    for (const raw of list) {
      const body = Object.fromEntries(KW_FIELDS.filter((k) => raw[k] !== undefined).map((k) => [k, raw[k]]));
      if (!body.keyword) continue;
      if (await Keyword.exists({ keyword: String(body.keyword).toLowerCase().trim() })) continue;
      const k = new Keyword({ ...body, addedBy: req.user._id });
      scoreKw(k, settings.siteAuthority);
      await k.save();
      out.push(k);
    }
    await audit(req, "create", "keyword", { label: `${out.length} keyword(s)`, after: out.map((k) => k.keyword) });
    res.status(201).json({ success: true, data: { items: out } });
  })
);

router.patch(
  "/keywords/:id",
  requirePage("seo", "e"),
  h(async (req, res) => {
    const k = await Keyword.findById(req.params.id);
    if (!k) return res.status(404).json({ success: false, message: "Keyword not found." });
    const before = k.toObject();
    KW_FIELDS.forEach((f) => req.body[f] !== undefined && (k[f] = req.body[f]));
    if (req.body.rank) {
      const week = req.body.rank.week || mondayOf(todayIST());
      k.ranks = [...k.ranks.filter((r) => r.week !== week), { week, position: Number(req.body.rank.position) }].sort((a, b) => (a.week < b.week ? -1 : 1));
    }
    scoreKw(k, (await getSettings()).siteAuthority);
    await k.save();
    await audit(req, "edit", "keyword", { before, after: k });
    res.json({ success: true, data: { item: k } });
  })
);

router.delete(
  "/keywords/:id",
  requirePage("seo", "e"),
  h(async (req, res) => {
    const k = await Keyword.findByIdAndDelete(req.params.id);
    if (k) await audit(req, "delete", "keyword", { before: k });
    res.json({ success: true });
  })
);

/* ---------- Search Console CSV (fallback until the API job runs): query, clicks, impressions, ctr, position ---------- */
router.post(
  "/gsc/import",
  requirePage("seo", "e"),
  h(async (req, res) => {
    const week = req.body.week || mondayOf(todayIST());
    const lines = String(req.body.csv || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const mapped = new Set((await Keyword.find().select("keyword").lean()).map((k) => k.keyword));
    let written = 0;
    let clicks = 0;
    let impressions = 0;
    let posSum = 0;
    for (const [i, line] of lines.entries()) {
      const c = line.split(/\t|,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((s) => s.replace(/^"|"$/g, "").trim());
      if (i === 0 && Number.isNaN(Number(c[1]))) continue;
      const [query, cl, imp, , pos] = c;
      const row = { query, clicks: Number(cl) || 0, impressions: Number(imp) || 0, position: Number(pos) || 0 };
      if (!query) continue;
      clicks += row.clicks;
      impressions += row.impressions;
      posSum += row.position * row.impressions;
      const cls = classifyQuery(row, { mapped: mapped.has(query.toLowerCase()) });
      await SeoItem.findOneAndUpdate(
        { kind: "query", key: `${week}|${query.toLowerCase()}` },
        { week, title: query, status: cls?.cls || "none", data: { ...row, ctr: row.impressions ? (row.clicks / row.impressions) * 100 : 0, action: cls?.action } },
        { upsert: true }
      );
      const kw = await Keyword.findOne({ keyword: query.toLowerCase() });
      if (kw) {
        kw.ranks = [...kw.ranks.filter((r) => r.week !== week), { week, position: row.position }];
        await kw.save();
      }
      written++;
    }
    const summary = { clicks, impressions, avgPosition: impressions ? Math.round((posSum / impressions) * 10) / 10 : 0, pagesIndexed: Number(req.body.pagesIndexed) || undefined, pagesWithErrors: Number(req.body.pagesWithErrors) || undefined };
    await SeoItem.findOneAndUpdate({ kind: "gsc_week", key: week }, { week, data: summary, createdBy: req.user._id }, { upsert: true });
    await audit(req, "import", "gsc", { label: `${written} queries for ${week}` });
    res.json({ success: true, data: { written, week, summary } });
  })
);

router.get(
  "/opportunities",
  requirePage("seo", "v"),
  h(async (req, res) => {
    const last = await SeoItem.findOne({ kind: "gsc_week" }).sort("-week").lean();
    const items = last ? await SeoItem.find({ kind: "query", week: last.week, status: { $ne: "none" } }).sort("-data.impressions").lean() : [];
    const weeks = await SeoItem.find({ kind: "gsc_week" }).sort("-week").limit(12).lean();
    res.json({ success: true, data: { week: last?.week, items, weeks } });
  })
);

/* ---------- On-page check for an article draft (publish at 85% or more) ---------- */
router.post(
  "/onpage",
  requirePage("seo", "v"),
  h(async (req, res) => {
    const claims = await scanClaims([req.body.title, req.body.meta, req.body.markdown]);
    res.json({ success: true, data: { ...onPageCheck(req.body, claims.ok), claims } });
  })
);

/* ---------- Page reviews, backlinks, Google Business actions, competitors, reports, articles, tech items ---------- */
router.get(
  "/items/:kind",
  requirePage("seo", "v"),
  h(async (req, res) => {
    if (!SEO_KINDS.includes(req.params.kind)) return res.status(404).json({ success: false, message: "Unknown list." });
    const items = await SeoItem.find({ kind: req.params.kind }).sort("-updatedAt").limit(1000);
    res.json({ success: true, data: { items, pageChecks: PAGE_REVIEW_CHECKS } });
  })
);

const prepare = async (kind, body) => {
  const out = { ...body };
  if (kind === "page_review") {
    out.key = out.url;
    out.score = pageReviewScore(out.data?.checks || {});
    out.date = todayIST();
  }
  if (kind === "backlink") {
    if (out.url && !isFullUrl(out.url)) throw Object.assign(new Error("Link must be a full URL."), { statusCode: 422 });
    out.key = out.data?.site || out.title;
  }
  if (kind === "article") {
    const claims = await scanClaims([out.title, out.data?.meta, out.data?.markdown]);
    const r = onPageCheck({ keyword: out.data?.keyword, title: out.title, meta: out.data?.meta, markdown: out.data?.markdown, faqs: out.data?.faqs || [] }, claims.ok);
    out.score = r.score;
    out.data = { ...(out.data || {}), onPage: r.checks, claims: claims.issues };
    if (out.status === "Published" && (r.score < 85 || !out.data?.doctorApproved)) throw Object.assign(new Error("An article needs an on-page score of at least 85 and doctor review before publishing."), { statusCode: 422 });
  }
  return out;
};

const checkArticleAccess = (req, existing) => {
  const { data, status } = req.body;
  const approval = canAny(req.access, ["seo", "approve"], "a");
  if (data?.doctorApproved !== undefined && Boolean(data.doctorApproved) !== Boolean(existing?.data?.doctorApproved) &&
    (req.user.role !== "med" || !approval)) throw httpError(403, "Article consent requires Medical Reviewer approval.");
  if (status === "Published" && existing?.status !== "Published" && !approval)
    throw httpError(403, "Publishing requires approval access.");
};

router.post(
  "/items/:kind",
  requirePage("seo", "e"),
  h(async (req, res) => {
    const { kind } = req.params;
    if (!SEO_KINDS.includes(kind)) return res.status(404).json({ success: false, message: "Unknown list." });
    if (kind === "article") checkArticleAccess(req, null);
    const body = await prepare(kind, { title: req.body.title, url: req.body.url, status: req.body.status, week: req.body.week, date: req.body.date || todayIST(), data: req.body.data || {} });
    const item = body.key ? await SeoItem.findOneAndUpdate({ kind, key: body.key }, { ...body, kind, createdBy: req.user._id }, { upsert: true, new: true }) : await SeoItem.create({ ...body, kind, createdBy: req.user._id });
    await audit(req, "create", `seo_${kind}`, { after: item });
    res.status(201).json({ success: true, data: { item } });
  })
);

router.patch(
  "/items/:kind/:id",
  requirePage("seo", "e"),
  h(async (req, res) => {
    const item = await SeoItem.findOne({ _id: req.params.id, kind: req.params.kind });
    if (!item) return res.status(404).json({ success: false, message: "Not found." });
    const before = item.toObject();
    if (req.params.kind === "article") checkArticleAccess(req, item);
    const body = await prepare(req.params.kind, { title: req.body.title ?? item.title, url: req.body.url ?? item.url, status: req.body.status ?? item.status, data: { ...item.data, ...(req.body.data || {}) } });
    item.set(body);
    item.markModified("data");
    await item.save();
    await audit(req, "edit", `seo_${req.params.kind}`, { before, after: item });
    res.json({ success: true, data: { item } });
  })
);

router.delete(
  "/items/:kind/:id",
  requirePage("seo", "e"),
  h(async (req, res) => {
    const item = await SeoItem.findOneAndDelete({ _id: req.params.id, kind: req.params.kind });
    if (item) await audit(req, "delete", `seo_${req.params.kind}`, { before: item });
    res.json({ success: true });
  })
);

// SEO article draft with Claude (§7.4): title, meta, markdown; scanned; never published by itself.
router.post(
  "/article/ai",
  requirePage("seo", "e"),
  h(async (req, res) => {
    const { keyword, intent, outline, faqs, links } = req.body;
    if (!keyword) return res.status(422).json({ success: false, message: "Choose a keyword." });
    const prompt = `Write an SEO blog article for parents.
Keyword: ${keyword}. Intent: ${intent || "Info"}. Outline: ${outline || "choose a helpful outline"}.
FAQ questions to answer: ${(faqs || []).join(" | ")}. Internal link targets (use as markdown links): ${(links || []).join(", ")}.
Tone: calm, warm, simple; average sentence under 20 words; at least 1,000 words; 5+ H2 sections; FAQ section with 3+ questions as H3 ending in "?".
Return JSON: { "title": "under 60 characters with the keyword", "meta": "120 to 155 characters", "markdown": "# H1 with keyword ..." }`;
    const { data, claims } = await askClaude(req, { purpose: "seo_article", prompt, json: true, maxTokens: 4000 });
    const r = onPageCheck({ keyword, title: data.title || "", meta: data.meta || "", markdown: data.markdown || "", faqs: faqs || [] }, claims.ok);
    const item = await SeoItem.create({ kind: "article", title: data.title, status: claims.ok ? "Draft" : "Draft (claim issues)", score: r.score, data: { keyword, meta: data.meta, markdown: data.markdown, faqs, aiWritten: true, onPage: r.checks, claims: claims.issues }, createdBy: req.user._id });
    await audit(req, "ai_draft", "seo_article", { after: item });
    res.status(201).json({ success: true, data: { item } });
  })
);

export default router;
