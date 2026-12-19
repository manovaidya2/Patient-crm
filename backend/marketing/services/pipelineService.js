import { ROUTES, STEPS } from "../config/seedData.js";
import ContentItem from "../models/ContentItem.js";
import PlaybookRule from "../models/PlaybookRule.js";
import StudioPiece from "../models/StudioPiece.js";
import { addDays, todayIST } from "../utils/dates.js";
import { httpError, isFullUrl, listOf } from "../utils/validators.js";
import { raiseAlert } from "./alertService.js";
import { assertNoClaims } from "./claimScanner.js";

// §7.5 content production pipeline: routes, owners, gates, deadlines, hand-offs.
export const STEP_LABEL = Object.fromEntries(STEPS.map((s) => [s[0], s[1]]));
export const APPROVAL_STEPS = ["sappr", "final"];

export const routeFor = (productionType) => ROUTES[productionType] || ROUTES.text;

export const computeDeadlines = (route, postDate, settings, lane = "plan", from = todayIST()) => {
  const out = {};
  if (lane === "fast") {
    const per = Math.max(Number(settings.fastLaneDays) || 1, 1);
    route.forEach((step, i) => {
      const d = addDays(from, Math.min(i * per, 2 * route.length));
      out[step] = d > postDate ? postDate : d;
    });
    out.posted = postDate;
    return out;
  }
  for (const step of route) out[step] = addDays(postDate, -(settings.stepDays?.[step] ?? STEPS.find((s) => s[0] === step)?.[2] ?? 0));
  return out;
};

// "Stage owner": the only role (plus Owner and Marketing Head) allowed to move a record out of that stage.
export const stepOwner = (item, step, settings) => {
  switch (step) {
    case "topic":
    case "script":
      return "writer";
    case "kw":
      return "seo";
    case "sappr":
      return item.doctorReview && !item.approvals?.med?.at ? "med" : "head";
    case "shoot":
    case "make":
    case "design":
      return "video";
    case "edit":
      return settings.editorSeparate ? "editor" : "video";
    case "final":
      return "head";
    case "sched":
    case "posted":
      return item.platform === "web" ? "seo" : "social";
    default:
      return "head";
  }
};

export const nextStep = (item, step) => {
  const i = item.route.indexOf(step);
  return i >= 0 && i < item.route.length - 1 ? item.route[i + 1] : "done";
};

export const requiredRules = async (item, step) =>
  PlaybookRule.find({
    step,
    active: true,
    status: "approved",
    platform: { $in: ["all", item.platform] },
    $or: [{ formats: { $exists: false } }, { formats: { $size: 0 } }, { formats: item.format === "short" ? "reel" : item.format || "" }],
  }).lean();

const need = (cond, msg) => {
  if (!cond) throw httpError(422, msg);
};
const needUrl = (v, label) => need(isFullUrl(v), `${label} must be a full link starting with http.`);

// Apply the fields a step owner sends, then check the step's "must be saved to complete" list.
export const applyStepFields = (item, step, body = {}) => {
  if (step === "topic") ["title", "pillar", "funnel", "brief", "doctorReview"].forEach((k) => body[k] !== undefined && (item[k] = body[k]));
  if (step === "kw" && body.keyword) {
    const k = body.keyword;
    item.keyword = { ...(item.keyword?.toObject?.() || item.keyword || {}), ...k, secondary: listOf(k.secondary ?? item.keyword?.secondary), hashtags: listOf(k.hashtags ?? item.keyword?.hashtags) };
  }
  if (body.scriptLink !== undefined) item.scriptLink = body.scriptLink;
  if (body.files) item.files = { ...(item.files?.toObject?.() || item.files || {}), ...body.files };
  if (body.work) item.work = { ...(item.work || {}), [step]: { ...(item.work?.[step] || {}), ...body.work } };
  if (body.schedule) item.schedule = { ...(item.schedule?.toObject?.() || item.schedule || {}), ...body.schedule };
  if (body.checklist) item.checklist.set(step, body.checklist.map(String));
  item.markModified("work");
};

export const validateStep = async (item, step) => {
  const w = item.work?.[step] || {};
  const f = item.files || {};
  const k = item.keyword || {};
  const social = ["ig", "fb"].includes(item.platform);
  const searchy = ["yt", "web"].includes(item.platform);
  switch (step) {
    case "topic":
      need(item.title && item.pillar && item.funnel && item.brief, "Title, pillar, funnel and brief are required.");
      await assertNoClaims([item.title, item.brief]);
      break;
    case "kw":
      need(k.primary, "Primary keyword is required.");
      need((k.secondary || []).length >= 1, "Add secondary keywords.");
      need(k.intent, "Intent is required.");
      if (social) need(k.hashtags?.length >= 3 && k.hashtags.length <= 5, "Choose 3 to 5 hashtags for Instagram or Facebook.");
      if (searchy) need(k.searchTitle && k.searchTitle.length < 60, "Search title under 60 characters is required for YouTube and web.");
      break;
    case "script": {
      if (item.studioPiece) {
        const p = await StudioPiece.findById(item.studioPiece).lean();
        need(p && ["In review", "Approved"].includes(p.status) && (p.quality?.score || 0) >= 80, "The Studio piece must be submitted with a quality score of at least 80.");
      } else needUrl(item.scriptLink, "Script link");
      break;
    }
    case "shoot":
      need(w.orientation && w.place && w.lines && w.shotList && w.hookTakes, "Shoot card needs orientation, place, doctor's lines, shot list and hook takes.");
      needUrl(f.raw, "Raw footage link");
      break;
    case "make":
      needUrl(f.final, "Final video link");
      need(w.duration && w.captions, "Duration and captions burned in are required.");
      break;
    case "design":
      needUrl(f.source, "Editable source file link");
      needUrl(f.final, "Final export link");
      need(w.size && w.altText, "Size and alt text are required.");
      break;
    case "edit":
      needUrl(f.final, "Final file link");
      need(w.duration && w.versions && w.captions, "Duration, versions and captions are required.");
      if (item.format === "youtube") {
        needUrl(f.thumbA, "Thumbnail A");
        needUrl(f.thumbB, "Thumbnail B");
      }
      break;
    case "sched": {
      const s = item.schedule || {};
      need(s.date && s.tool && s.caption && s.cover, "Posting date, tool used, caption and cover are required.");
      await assertNoClaims(s.caption);
      break;
    }
    case "posted":
      needUrl(f.live, "Live link");
      need(todayIST() >= item.postDate, `The live link cannot be saved before the posting date (${item.postDate}).`);
      break;
    default:
      break;
  }
  const rules = (await requiredRules(item, step)).filter((r) => r.required);
  const ticked = new Set(item.checklist?.get?.(step) || []);
  const missing = rules.filter((r) => !ticked.has(String(r._id)));
  need(!missing.length, `Tick the required checklist items: ${missing.map((r) => r.text).join("; ")}`);
};

const logLine = (item, step, action, user) => item.log.push({ step, action, by: user._id, byName: user.name, at: new Date() });

const advance = async (item, step, user, settings) => {
  const deadline = item.deadlines.get(step);
  const today = todayIST();
  item.done.set(step, { at: new Date(), by: user._id, deadline, onTime: !deadline || today <= deadline });
  const next = nextStep(item, step);
  item.stage = next;
  logLine(item, step, next === "done" ? "completed (posted)" : `completed, handed to ${STEP_LABEL[next]}`, user);
  if (next !== "done") {
    const owner = stepOwner(item, next, settings);
    if (APPROVAL_STEPS.includes(next))
      await raiseAlert({ key: `appr:${item._id}:${next}:${Date.now()}`, type: "approval_waiting", targetRole: owner, text: `${STEP_LABEL[next]} waiting: ${item.title}`, link: `/cprod?item=${item._id}`, severity: "info" });
  }
};

export const assertCanAct = (item, step, user, settings) => {
  const owner = stepOwner(item, step, settings);
  if (["owner", "head"].includes(user.role) || user.role === owner) return owner;
  throw httpError(403, `Only the ${owner} role (or Owner and Marketing Head) can complete the ${STEP_LABEL[step]} step.`);
};

export const completeStep = async (item, user, body, settings) => {
  const step = item.stage;
  need(step !== "done", "This piece is already posted.");
  need(!APPROVAL_STEPS.includes(step), "Use approve or send back for approval steps.");
  assertCanAct(item, step, user, settings);
  applyStepFields(item, step, body);
  await validateStep(item, step);
  await advance(item, step, user, settings);
  if (step === "posted") item.results = { ...(item.results || {}), at: undefined };
  await item.save();
  return item;
};

// Approve script (Medical first when flagged, then Head) or final (Head, chooses thumbnail A or B).
export const approveStep = async (item, user, body, settings) => {
  const step = item.stage;
  need(APPROVAL_STEPS.includes(step), "This piece is not waiting for approval.");
  if (item.author && String(item.author) === String(user._id)) throw httpError(403, "A person cannot approve a piece they authored.");
  const owner = stepOwner(item, step, settings);
  if (step === "sappr") {
    if (owner === "med") {
      need(user.role === "med", "Medical review comes first for this piece.");
      item.approvals.med = { by: user._id, at: new Date() };
      logLine(item, step, "approved by Medical Reviewer", user);
      await raiseAlert({ key: `appr:${item._id}:sappr-head:${Date.now()}`, type: "approval_waiting", targetRole: "head", text: `Script approval waiting: ${item.title}`, link: `/cprod?item=${item._id}`, severity: "info" });
      await item.save();
      return item;
    }
    need(["head", "owner"].includes(user.role), "Only the Marketing Head approves scripts after medical review.");
    item.approvals.head = { by: user._id, at: new Date() };
  } else {
    need(["head", "owner"].includes(user.role), "Only the Marketing Head gives final approval.");
    if (item.format === "youtube") {
      need(["A", "B"].includes(body.thumbChoice), "Choose thumbnail A or B at final approval.");
      item.thumbChoice = body.thumbChoice;
    }
    item.approvals.final = { by: user._id, at: new Date() };
  }
  await advance(item, step, user, settings);
  await item.save();
  if (step === "sappr" && item.studioPiece) await StudioPiece.findByIdAndUpdate(item.studioPiece, { status: "Approved", approvedAt: new Date() });
  return item;
};

// Send-back resets all later steps, records the reason and notifies the owner of the target step.
export const sendBack = async (item, user, { to, reason }, settings) => {
  need(String(reason || "").trim().length >= 10, "Give a reason of at least 10 characters.");
  const from = item.stage;
  const fromIdx = item.route.indexOf(from);
  const toIdx = item.route.indexOf(to);
  need(toIdx >= 0 && toIdx < fromIdx, "Choose an earlier step to send back to.");
  if (!["owner", "head"].includes(user.role)) {
    need(APPROVAL_STEPS.includes(from) && stepOwner(item, from, settings) === user.role, "Only the approver can send this piece back.");
  }
  item.route.slice(toIdx).forEach((s) => item.done.delete(s));
  if (item.route.includes("script") && toIdx <= item.route.indexOf("script")) {
    item.set("approvals.med", undefined);
    item.set("approvals.head", undefined);
  }
  if (item.route.indexOf("final") >= toIdx) item.set("approvals.final", undefined);
  item.stage = to;
  item.sendBacks.push({ from, to, reason, by: user._id, at: new Date() });
  logLine(item, from, `sent back to ${STEP_LABEL[to]}: ${reason}`, user);
  await item.save();
  if (item.studioPiece && to === "script") await StudioPiece.findByIdAndUpdate(item.studioPiece, { status: "Changes requested", $inc: { rework: 1 }, $push: { reviewNotes: { note: reason, by: user._id, at: new Date() } } });
  await raiseAlert({ key: `sendback:${item._id}:${Date.now()}`, type: "sent_back", targetRole: stepOwner(item, to, settings), text: `Sent back to ${STEP_LABEL[to]}: ${item.title} — ${reason}`, link: `/cprod?item=${item._id}`, severity: "warn" });
  return item;
};

// Queue items (source 4) are views over records: current step owner = this role, fast lane first, then deadline.
export const queueFor = async (role, settings, { all = false } = {}) => {
  const items = await ContentItem.find({ stage: { $ne: "done" } }).sort("postDate").lean();
  const today = todayIST();
  return items
    .map((it) => {
      const owner = stepOwner(it, it.stage, settings);
      const deadline = it.deadlines?.[it.stage] || it.postDate;
      return { ...it, owner, deadline, overdue: deadline < today, stageLabel: STEP_LABEL[it.stage] };
    })
    .filter((it) => all || it.owner === role)
    .sort((a, b) => (a.lane === "fast") !== (b.lane === "fast") ? (a.lane === "fast" ? -1 : 1) : a.deadline < b.deadline ? -1 : 1);
};

export const calendarStatus = (stage) =>
  ({ topic: "Idea", kw: "Idea", script: "Scripted", sappr: "Approval", shoot: "Shoot", make: "Edit", design: "Edit", edit: "Edit", final: "Approval", sched: "Scheduled", posted: "Scheduled", done: "Posted" }[stage] || stage);
