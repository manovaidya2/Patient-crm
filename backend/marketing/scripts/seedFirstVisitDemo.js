import "../config/loadEnv.js";
import mongoose from "mongoose";
import { CHANNEL_KEYS, CLAIM_RULES, PLATFORMS, PLAYBOOK_RULES, RECURRING_TASKS } from "../config/seedData.js";
import { initializeTracking } from "../services/trackingService.js";
import Ad from "../models/Ad.js";
import Alert from "../models/Alert.js";
import AuditLog from "../models/AuditLog.js";
import Campaign from "../models/Campaign.js";
import ClaimRule from "../models/ClaimRule.js";
import ContentItem from "../models/ContentItem.js";
import DailyChannel from "../models/DailyChannel.js";
import EodReport from "../models/EodReport.js";
import Event from "../models/Event.js";
import Experiment from "../models/Experiment.js";
import Keyword from "../models/Keyword.js";
import LibraryItem from "../models/LibraryItem.js";
import MonthlyPlan from "../models/MonthlyPlan.js";
import Partner from "../models/Partner.js";
import PlatformWeek from "../models/PlatformWeek.js";
import PlaybookRule from "../models/PlaybookRule.js";
import Proposal from "../models/Proposal.js";
import SeoItem from "../models/SeoItem.js";
import StudioPiece from "../models/StudioPiece.js";
import TaskAssigned from "../models/TaskAssigned.js";
import TaskCheck from "../models/TaskCheck.js";
import TaskTemplate from "../models/TaskTemplate.js";
import Testimonial from "../models/Testimonial.js";
import TrackingItem from "../models/TrackingItem.js";
import User from "../models/User.js";
import { adVerdict } from "../services/adVerdict.js";
import { postVerdict } from "../services/organicRules.js";
import { computeDeadlines, routeFor } from "../services/pipelineService.js";
import { classifyQuery, keywordScore, timeToRank } from "../services/seoRules.js";
import { getSettings } from "../services/settingsService.js";
import { addDays, mondayOf, nextMonth, periodKey, todayIST } from "../utils/dates.js";

const demo = "[DEMO] First Visit";
const demoUrl = "https://example.com/first-visit-demo";
const today = todayIST();
const week = mondayOf(today);
const month = nextMonth(today);
const date = (days) => addDays(today, days);
const now = new Date();
const title = (text) => `${demo} | ${text}`;

// Keep records and their timestamps intact when the demo is rerun.
async function insert(Model, key, fields) {
  const doc = new Model({ ...fields, ...key });
  await doc.validate();
  const fieldsToInsert = doc.toObject({ flattenMaps: true });
  if (Model.schema.options.timestamps) {
    fieldsToInsert.createdAt = now;
    fieldsToInsert.updatedAt = now;
  }
  return Model.findOneAndUpdate(key, { $setOnInsert: fieldsToInsert }, { upsert: true, new: true, timestamps: false });
}

async function seedReferenceData() {
  const templates = PLATFORMS.flatMap((p) => p.tasks.map((t) => ({
    key: { text: t.text, ownerRole: t.role, platform: p.key },
    fields: { frequency: t.f, source: "platform", group: p.name, proof: t.proof, autoRule: t.auto },
  })));
  for (const t of RECURRING_TASKS) templates.push({
    key: { text: t.text, ownerRole: t.role, group: t.group },
    fields: { frequency: t.f, source: "recurring", proof: t.proof, autoRule: t.auto },
  });
  await TaskTemplate.bulkWrite(templates.map(({ key, fields }) => ({
    updateOne: { filter: key, update: { $setOnInsert: { ...key, ...fields, createdAt: now, updatedAt: now } }, upsert: true, timestamps: false },
  })));
  await Promise.all([
    ...CLAIM_RULES.map(({ label, ...fields }) => insert(ClaimRule, { label }, fields)),
    ...PLAYBOOK_RULES.map(({ platform, step, text, required }) => insert(PlaybookRule, { platform, step, text }, { required, status: "approved", source: "Base list" })),
    initializeTracking(),
  ]);
}

function demoStages({ leads, qualified, fake, appointments, patients }) {
  const remaining = leads - qualified - fake;
  const unreached = Math.floor(remaining * 0.6);
  const nurturing = Math.floor((qualified - appointments) / 3);
  const declined = Math.floor((appointments - patients) / 2);
  return {
    unreached, talking: qualified - appointments - nurturing, nurturing,
    appointment: appointments - patients - declined, purchased: patients,
    declined, lost: remaining - unreached + fake,
  };
}

async function seedLeadTracking(owner) {
  // Older First Visit batches used one timestamp for their campaigns and CSV rows.
  // Tag only rows that still match that batch's exact generated values.
  const batches = await Campaign.distinct("createdAt", { extId: { $in: ["demo-first-visit-meta", "demo-first-visit-google"] } });
  const summaries = { meta: {}, google: {} };
  const rows = [];
  for (let ago = 30; ago >= 1; ago--) {
    const day = date(-ago);
    const daysRecent = 30 - ago;
    const counts = {
      meta: [9200 + daysRecent * 85, 36 + daysRecent % 8 + Math.floor(daysRecent / 3), 22 + daysRecent % 5 + Math.floor(daysRecent / 5), 4, 7, 2],
      google: [2200 + daysRecent * 20, 10 + daysRecent % 4, 7 + daysRecent % 3, 1, 3, 1],
      seo: [0, 5 + daysRecent % 3, 4, 0, 2, 1],
      social: [0, 4 + daysRecent % 4, 3, 1, 1, 0],
      ref: [0, 3, 2, 0, 1, 1],
      events: ago === 9 ? [5400, 38, 22, 0, 9, 3] : [0, 0, 0, 0, 0, 0],
    };
    for (const channel of CHANNEL_KEYS) {
      const [spend, leads, qualified, fake, appointments, patients] = counts[channel];
      const totals = { spend, leads, qualified, fake, appointments, patients };
      const stages = demoStages(totals);
      for (const createdAt of batches) {
        rows.push({ updateOne: {
          filter: { createdAt, date: addDays(todayIST(createdAt), -ago), channel, source: "csv", ...totals,
            sample: { $ne: false }, stages: { $exists: false }, "corrections.0": { $exists: false } },
          update: { $set: { sample: true, stages } }, timestamps: false,
        } });
      }
      const confirmation = ago > 2 ? { confirmedBy: owner._id, confirmedAt: new Date(`${day}T19:00:00+05:30`) } : {};
      rows.push({
        updateOne: {
          filter: { date: day, channel },
          update: { $setOnInsert: { date: day, channel, ...totals, ...confirmation, source: "csv", sample: true, stages, createdAt: now, updatedAt: now } },
          upsert: true, timestamps: false,
        },
      });
      if (summaries[channel]) {
        for (const [key, value] of Object.entries(totals)) summaries[channel][key] = (summaries[channel][key] || 0) + value;
      }
    }
  }
  const result = await DailyChannel.bulkWrite(rows);
  console.log("Tracking rows inserted:", result.upsertedCount, "Existing demo rows tagged:", result.modifiedCount);
  for (const [platform, totals] of Object.entries(summaries)) {
    const name = title(platform === "meta" ? "Meta parent checklist" : "Google first appointment");
    await insert(Campaign, { name, platform }, {
      ...totals, extId: `demo-first-visit-${platform}`, objective: "Lead form", funnel: "Consideration", segment: "S1",
      dailyBudget: platform === "meta" ? 12000 : 3000, impressions: totals.leads * 125, clicks: totals.leads * 12,
    });
  }
}

async function seedContent(owner, editor, settings) {
  await insert(MonthlyPlan, { month }, {
    theme: title("What to expect at your first visit"), focus: "Help families prepare questions for an introductory visit",
    goals: "Publish four educational pieces and track checklist downloads and enquiries", campaigns: demo,
    slotTemplate: [
      { platform: "ig", format: "reel", productionType: "doctor", weekdays: [1], doctorReview: true },
      { platform: "web", format: "blog", productionType: "text", weekdays: [4] },
    ],
    status: "Slots created", createdBy: owner._id,
  });
  const fixtures = [
    { label: "Questions to bring to your first visit", postDate: date(-3), platform: "ig", format: "carousel", productionType: "design", stage: "done" },
    { label: "First visit checklist video", postDate: date(3), platform: "ig", format: "reel", productionType: "repurpose", stage: "final" },
    { label: "What the introductory call covers", postDate: date(6), platform: "ig", format: "reel", productionType: "doctor", stage: "sappr", doctorReview: true },
    { label: "Three questions parents often ask", postDate: date(8), platform: "yt", format: "youtube", productionType: "doctor", stage: "edit", doctorReview: true },
    { label: "Preparing a short routine diary", postDate: `${month}-08`, platform: "web", format: "blog", productionType: "text", stage: "script" },
    { label: "Keep a note of your questions", postDate: `${month}-12`, platform: "ig", format: "carousel", productionType: "design", stage: "sched" },
    { label: "First appointment FAQ", postDate: `${month}-15`, platform: "web", format: "blog", productionType: "text", stage: "topic" },
  ];
  const items = {};
  const checklists = await PlaybookRule.find({ status: "approved", active: true, required: true }).lean();
  for (const { label, postDate, platform, format, productionType, stage, doctorReview } of fixtures) {
    const route = routeFor(productionType);
    const deadlines = computeDeadlines(route, postDate, settings);
    const completed = stage === "done" ? route : route.slice(0, route.indexOf(stage));
    const done = Object.fromEntries(completed.map((step) => [step, {
      at: new Date(`${deadlines[step] > today ? today : deadlines[step]}T10:00:00+05:30`), by: editor._id, deadline: deadlines[step], onTime: true,
    }]));
    const files = { script: `${demoUrl}/script`, raw: `${demoUrl}/raw`, source: `${demoUrl}/source`, final: `${demoUrl}/preview`, thumbA: `${demoUrl}/cover-a`, thumbB: `${demoUrl}/cover-b` };
    if (stage === "done") files.live = `${demoUrl}/published-checklist`;
    const checklist = Object.fromEntries(completed.map((step) => [step, checklists
      .filter((rule) => rule.step === step && ["all", platform].includes(rule.platform) && (!rule.formats?.length || rule.formats.includes(format)))
      .map((rule) => String(rule._id))]));
    const results = stage === "done" ? { reach: 12480, saves: 316, shares: 142, comments: 36, likes: 625, follows: 91, leads: 18, dms: 24, at: now } : undefined;
    items[stage] = await insert(ContentItem, { title: title(label) }, {
      month: postDate.slice(0, 7), postDate, platform, format, productionType, stage, doctorReview, route, deadlines, done, checklist,
      pillar: "Parent guidance", funnel: "Consideration", brief: "Fictional educational campaign. Share practical first-visit preparation and invite parents to save the checklist.",
      keyword: { primary: "first clinic visit checklist", secondary: ["first appointment questions"], intent: "Info", hashtags: ["#FirstVisit", "#ParentChecklist", "#Noida"], searchTitle: label },
      scriptLink: files.script, files, author: editor._id, assignee: editor._id, createdBy: owner._id,
      work: { shoot: { orientation: "Vertical", place: "Studio", lines: "Bring a short list of your questions.", shotList: "Intro, checklist, closing", hookTakes: "Two takes" }, edit: { duration: "45 seconds", versions: "Main and short cut", captions: true } },
      approvals: Object.fromEntries(["sappr", "final"].filter((step) => done[step]).map((step) => [step === "sappr" ? "head" : "final", { by: owner._id, at: done[step].at }])),
      log: completed.map((step) => ({ step, action: "Completed in demo", by: editor._id, byName: "Demo production", at: done[step].at })),
      schedule: done.sched ? { tool: "Demo scheduler", date: postDate, caption: "Save the first visit checklist and bring the questions that matter to you.", cover: files.thumbA } : undefined,
      results, verdict: results ? postVerdict(results, 8000) : undefined,
    });
  }
  for (const [stage, status] of [["script", "Writing"], ["sappr", "In review"], ["done", "Approved"], ["final", "In review"]]) {
    const item = items[stage];
    const piece = await insert(StudioPiece, { contentItem: item._id }, {
      author: editor._id, reviewer: owner._id, status, step: status === "Writing" ? 4 : 8,
      brief: { title: item.title, format: item.format, doctorReview: stage === "sappr", pillar: "Parent guidance", funnel: "Consideration", goal: "Explain first-visit preparation", cta: "Save this checklist", due: item.postDate, primaryKeyword: "first clinic visit checklist" },
      hooks: ["Three things you can bring to your first appointment"], chosenHook: 0,
      research: { pains: ["Unsure what to bring"], keywords: ["first clinic visit checklist"], refs: [{ text: "Fictional campaign brief", link: demoUrl }] },
      draft: "Start with your questions. Bring any records you choose to share, along with a short note about daily routines and your goals. Save this checklist for the day of your visit.",
      quality: status === "Writing" ? undefined : { score: 92, at: now },
      submittedAt: status === "Writing" ? undefined : now,
      approvedAt: status === "Approved" ? now : undefined,
    });
    await ContentItem.updateOne({ _id: item._id, studioPiece: null }, { $set: { studioPiece: piece._id } });
  }
  return items;
}

async function seedAds(owner, items, settings) {
  const metrics = Array.from({ length: 7 }, (_, i) => ({
    date: date(i - 7), spend: 880 + 40 * i, impressions: 15000 + 900 * i, views3s: 5400 + 400 * i,
    clicks: 245 + 10 * i, leads: 9 + i % 3, qualified: 5 + i % 2, frequency: 1.6 + i * 0.12, source: "manual",
  }));
  const ad = await insert(Ad, { name: title("S1 | Checklist hook | v1") }, {
    stage: "Testing", week, platform: "meta", segment: "S1", angle: "Help families prepare", format: "Reel", variable: "Hook",
    hypothesis: "A checklist hook earns more qualified enquiries than a general invitation.", budget: 1100, targetCpql: 350,
    launchDate: date(-7), link: demoUrl, contentItem: items.done._id, metrics,
    verdict: { ...adVerdict({ metrics, targetCpql: 350, launchDate: date(-7) }, settings), at: now }, createdBy: owner._id,
  });
  await ContentItem.updateOne({ _id: items.done._id, ad: null }, { $set: { ad: ad._id } });
  await insert(Ad, { name: title("S1 | Questions hook | v2") }, {
    stage: "Script", week: addDays(week, 7), platform: "meta", segment: "S1", angle: "Make the introductory visit easier to plan", format: "Reel",
    variable: "Hook", hypothesis: "Opening with a question will lift the 3-second hold rate.", budget: 850, parent: ad._id,
    copy: { hook: "Planning your first clinic visit?", headline: "Get the first visit checklist", primary: "A short list to help you prepare your questions.", button: "Learn more" },
    createdBy: owner._id,
  });
  await insert(Proposal, { title: title("Increase winning creative budget") }, {
    kind: "budget", reason: "Compare the cost per qualified enquiry after a small increase.", impact: "More traffic to the same checklist", risk: "Cost per qualified lead may rise",
    amount: 1400, needsOwner: true, ref: { model: "Ad", id: String(ad._id) }, createdBy: owner._id,
  });
  return ad;
}

async function seedSeo(owner, settings) {
  const query = "first clinic visit checklist";
  const other = "what to bring to a first clinic visit";
  const url = `${demoUrl}/checklist`;
  for (const [keyword, volume, position] of [[query, 720, 12], [other, 390, 19]]) {
    const data = { keyword, cluster: demo, intent: "Info", volume, difficulty: 24, fit: 3, targetPage: url };
    await insert(Keyword, { keyword }, { ...data, status: "Ranking", score: keywordScore(data), timeToRank: timeToRank(data, settings.siteAuthority), ranks: [{ week, position }], addedBy: owner._id });
  }
  const queries = [
    { query, clicks: 42, impressions: 1200, position: 12 },
    { query: other, clicks: 19, impressions: 660, position: 19 },
    { query: "questions for an introductory clinic appointment", clicks: 8, impressions: 410, position: 28 },
  ];
  const clicks = queries.reduce((sum, q) => sum + q.clicks, 0);
  const impressions = queries.reduce((sum, q) => sum + q.impressions, 0);
  const avgPosition = Number((queries.reduce((sum, q) => sum + q.position * q.impressions, 0) / impressions).toFixed(1));
  const seo = (kind, key, fields) => insert(SeoItem, { kind, key }, { createdBy: owner._id, ...fields });
  await seo("gsc_week", week, { week, title: demo, data: { clicks, impressions, avgPosition, pagesIndexed: 14, pagesWithErrors: 1 } });
  for (const row of queries) {
    const classification = classifyQuery(row, { mapped: row.query === query || row.query === other });
    await seo("query", `${week}|${row.query}`, {
      week, title: row.query, url, status: classification?.cls || "none",
      data: { ...row, ctr: 100 * row.clicks / row.impressions, action: classification?.action },
    });
  }
  for (const [kind, label, status, data] of [
    ["article", "First clinic visit checklist", "In review", { keyword: query, meta: "A short checklist to help families prepare for an introductory clinic visit.", markdown: "# First clinic visit checklist\n\nBring your questions, any notes you want to share, and a short list of your goals.", doctorApproved: true }],
    ["page_review", "Checklist landing page", "Reviewed", { keyword: query, pagespeed: 91, notes: "Demo finding: move the checklist link above the fold." }],
    ["backlink", "Sample parenting resource list", "outreach sent", { type: "Parenting site", authority: 28, follow: true }],
    ["gbp_action", "Q and A", "Draft", { note: "Sample FAQ: what can families bring to the first visit?" }],
    ["gbp_week", "Business profile summary", "Sample", { views: 640, calls: 14, websiteClicks: 38 }],
    ["competitor", "Fictional clinic example", "Reviewed", { strength: "Clear visit FAQ", gap: "No downloadable checklist", keywords: query }],
    ["report", "Search visibility recap", "Draft", { wins: "Checklist appears near page one", problems: "Low CTR on the visit FAQ", next: "Test a clearer search title" }],
    ["tech_item", "Check checklist indexability", "Open", { note: "Sample issue for the technical backlog" }],
  ]) await seo(kind, `demo-first-visit-${kind}`, { week, date: today, title: title(label), url, status, data });
}

async function seedWork(owner, editor, items, ad) {
  const [published, review] = [items.done, items.final];
  const template = await insert(TaskTemplate, { text: title("Verify captions against the preview"), ownerRole: editor.role }, {
    frequency: "d", proof: "link", group: demo, createdBy: owner._id,
  });
  await Promise.all([
    insert(TaskAssigned, { text: title("Review campaign results"), ownerUser: owner._id }, { dueDate: today, priority: "high", createdBy: owner._id }),
    insert(TaskAssigned, { text: title("Check mobile preview before hand-off"), ownerUser: editor._id }, { dueDate: today, link: `${demoUrl}/preview`, createdBy: owner._id }),
    insert(TaskCheck, { template: template._id, user: editor._id, periodKey: periodKey("d") }, { role: editor.role, date: today, proofType: "link", proofValue: `${demoUrl}/preview`, verification: "pending" }),
    insert(EodReport, { user: editor._id, date: today }, { role: editor.role, done: title("Exported two previews and checked subtitles"), blockers: "Awaiting final approval on the checklist video.", plan: "Apply review notes, check mobile crop and hand off.", late: false }),
    insert(Partner, { name: title("Noida Learning Circle") }, { type: "School", city: "Noida", stage: "active", referrals: 12, nextStep: "Review anonymized feedback from the demo workshop", nextDate: date(5), notes: "Fictional partner used only in this sample.", createdBy: owner._id }),
    insert(Partner, { name: title("Family Resource Collective") }, { type: "Parent group", city: "Greater Noida", stage: "meeting", nextStep: "Agree on workshop outline", nextDate: date(3), createdBy: owner._id }),
    insert(Event, { name: title("First appointment preparation workshop") }, { type: "Workshop", city: "Noida", date: date(-9), goal: "Explain what to prepare before a visit", status: "Done", budget: 6000, cost: 5400, registrations: 62, attended: 38, appointments: 9, patients: 3, createdBy: owner._id }),
    insert(Event, { name: title("Introductory visit Q&A") }, { type: "Webinar", city: "Online", date: date(10), goal: "Explain the visit format and answer common questions", status: "Planned", budget: 2500, registrations: 24, createdBy: owner._id }),
    insert(Experiment, { title: title("Checklist hook vs question hook") }, { hypothesis: "A concrete checklist earns more saves than an open question.", platform: "ig", metric: "Saves per 1,000 reached", status: "Running", createdBy: owner._id }),
    insert(Testimonial, { who: "Demo Parent A" }, { type: "Quote", source: "Fictional sample", funnel: "Consideration", quote: "The checklist helped us organize the questions we wanted to ask.", consent: "Verify", createdBy: owner._id }),
    insert(Testimonial, { who: "Demo Parent B" }, { type: "Story", source: "Fictional sample", quote: "We wrote down what to ask during our introductory call.", consent: "No", createdBy: owner._id }),
    insert(PlaybookRule, { platform: "ig", step: "edit", text: title("Check subtitle placement on a narrow screen") }, { status: "pending", required: false, source: "Demo production review" }),
    insert(TrackingItem, { text: title("Validate sample CSV date and channel columns") }, { order: 100, done: true }),
    insert(Alert, { key: "demo-first-visit-final-approval" }, { type: "approval_waiting", severity: "info", targetUser: owner._id, text: title("Checklist video is ready for review"), link: `/cprod?item=${review._id}` }),
  ]);
  for (const [platform, reach, followers, engagements, dms, organicLeads] of [["ig", 26400, 2140, 1540, 48, 27], ["yt", 9300, 680, 370, 8, 5], ["fb", 8160, 1320, 408, 14, 9]]) {
    await insert(PlatformWeek, { week, platform }, { reach, followers, engagements, dms, organicLeads, source: "manual", createdBy: owner._id });
  }
  for (const [kind, text, fields] of [
    ["idea", "Turn the appointment checklist into a parent-friendly carousel", { impact: 8, confidence: 7, ease: 8, ice: 448, status: "Used", link: `${demoUrl}/published-checklist` }],
    ["hook", "Three things to bring to your first appointment", { formula: "Number + practical action", pillar: "Parent guidance", source: "own" }],
    ["swipe", "Single-question carousel cover", { platform: "ig", format: "carousel", link: demoUrl, why: "One clear question sets up the rest of the carousel." }],
    ["cta", "Save this checklist for your visit", { funnel: "Consideration" }],
    ["voice", "Use calm language, explain what to expect, and avoid claims about outcomes.", { version: 1 }],
    ["voc", "What should I bring to the first visit?", { heardFrom: "Parents", timesHeard: 9, contentMade: true }],
    ["research", "Parents commonly ask for preparation steps before booking", { type: "insight", action: "Draft a checklist", source: "Fictional interviews" }],
    ["adlearning", "Keep the checklist hook for the next comparison", { week, variable: ad.variable, decision: "Keep running", cpql: 175 }],
    ["trend", "Question-led checklist cards", { platform: "ig", useBefore: date(7), action: "Test as a carousel" }],
    ["series", "First Visit FAQ series", { platform: "yt", format: "youtube", notes: published.title }],
  ]) await insert(LibraryItem, { kind, text: title(text) }, { ...fields, createdBy: editor._id });
  const auditKey = { action: "create", entity: "demo", entityId: "first-visit" };
  if (!(await AuditLog.exists(auditKey))) await AuditLog.create({ ...auditKey, label: title("Campaign demo records loaded") });
}

try {
  await mongoose.connect(process.env.MONGO_URI, { autoCreate: false, autoIndex: false, serverSelectionTimeoutMS: 7000 });
  const [owner, editor] = await Promise.all([
    User.findOne({ role: "owner", isActive: true }).sort("_id"),
    User.findOne({ role: "editor", isActive: true }).sort("_id"),
  ]);
  if (process.argv.includes("--tracking-only")) {
    if (process.env.NODE_ENV === "production" || !owner) throw new Error("Tracking demo requires a non-production database and an active owner.");
    await seedLeadTracking(owner);
  } else {
    if (!owner || !editor) throw new Error("The Marketing CRM needs an active owner and editor for the demo assignments.");
    const settings = await getSettings();
    await seedReferenceData();
    await seedLeadTracking(owner);
    const items = await seedContent(owner, editor, settings);
    const ad = await seedAds(owner, items, settings);
    await seedSeo(owner, settings);
    await seedWork(owner, editor, items, ad);
    console.log(`${demo} is ready. Lead dates: ${date(-30)} to ${date(-1)}. Content plan: ${month}.`);
  }
} catch (error) {
  console.error("Marketing demo seed failed:", error.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
