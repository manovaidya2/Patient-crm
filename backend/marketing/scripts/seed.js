// Seeds reference data, task templates and one login per role.
// Usage:  SEED_PASSWORD=YourStrongPass npm run seed          (reference data + users)
//         SEED_PASSWORD=YourStrongPass npm run seed -- --sample   (also 30 days of sample numbers and pieces)
// Safe to run twice: every write is keyed on a natural key.
import "../config/loadEnv.js";
import mongoose from "mongoose";
import { ROLES } from "../config/roles.js";
import { CHANNEL_KEYS, CLAIM_RULES, PLATFORMS, PLAYBOOK_RULES, RECURRING_TASKS, ROUTES, TRACKING_CHECKLIST } from "../config/seedData.js";
import Ad from "../models/Ad.js";
import ClaimRule from "../models/ClaimRule.js";
import ContentItem from "../models/ContentItem.js";
import DailyChannel from "../models/DailyChannel.js";
import Keyword from "../models/Keyword.js";
import LibraryItem from "../models/LibraryItem.js";
import MonthlyPlan from "../models/MonthlyPlan.js";
import PlaybookRule from "../models/PlaybookRule.js";
import TaskTemplate from "../models/TaskTemplate.js";
import Testimonial from "../models/Testimonial.js";
import TrackingItem from "../models/TrackingItem.js";
import User from "../models/User.js";
import { computeDeadlines } from "../services/pipelineService.js";
import { getSettings } from "../services/settingsService.js";
import { keywordScore, timeToRank } from "../services/seoRules.js";
import { addDays, nextMonth, todayIST } from "../utils/dates.js";

const PASSWORD = process.env.SEED_PASSWORD;
const DOMAIN = process.env.SEED_EMAIL_DOMAIN || "manovaidya.local";
const SAMPLE = process.argv.includes("--sample");

if (!PASSWORD || PASSWORD.length < 8) {
  console.error("Set SEED_PASSWORD (at least 8 characters) in backend/.env or the shell before seeding.");
  process.exit(1);
}

const upsert = (Model, filter, doc) => Model.findOneAndUpdate(filter, { $setOnInsert: { ...filter, ...doc } }, { upsert: true, new: true });

const run = async () => {
  await mongoose.connect(process.env.MONGO_URI);
  console.log("Connected. Seeding…");

  // Users: one per role
  const users = {};
  for (const [role, name] of ROLES) {
    const email = `${role}@${DOMAIN}`;
    let u = await User.findOne({ email });
    if (!u) u = await User.create({ name, email, password: PASSWORD, role, title: name });
    users[role] = u;
  }
  console.log(`Users: ${Object.keys(users).length} (login as <role>@${DOMAIN})`);

  // Task templates: platform checklist (source 1) + recurring role tasks (source 2)
  let tpl = 0;
  for (const p of PLATFORMS)
    for (const t of p.tasks) {
      await upsert(TaskTemplate, { text: t.text, ownerRole: t.role, platform: p.key }, { frequency: t.f, source: "platform", group: p.name, proof: t.proof, autoRule: t.auto });
      tpl++;
    }
  for (const t of RECURRING_TASKS) {
    await upsert(TaskTemplate, { text: t.text, ownerRole: t.role, group: t.group }, { frequency: t.f, source: "recurring", proof: t.proof, autoRule: t.auto });
    tpl++;
  }
  console.log(`Task templates: ${tpl}`);

  for (const r of CLAIM_RULES) await upsert(ClaimRule, { label: r.label }, { pattern: r.pattern, severity: r.severity, context: r.context || "all", reason: r.reason });
  for (const r of PLAYBOOK_RULES) await upsert(PlaybookRule, { platform: r.platform, step: r.step, text: r.text }, { required: r.required, status: "approved", source: "Base list" });
  for (const [i, text] of TRACKING_CHECKLIST.entries()) await upsert(TrackingItem, { text }, { order: i });
  await upsert(LibraryItem, { kind: "voice", text: "Do: warm, calm, parent-first, simple words, alongside therapy, phase goals reviewed monthly. Do not: cure, guarantee, timelines, fear, blame, diagnosis language." }, { version: 1 });
  console.log("Claim rules, playbook rules, tracking checklist and brand voice ready.");

  if (SAMPLE) {
    const today = todayIST();
    let seed = 20261009;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 30; i >= 1; i--) {
      const date = addDays(today, -i);
      const L = Math.round(40 + rnd() * 30);
      const q = Math.round(L * (0.5 + rnd() * 0.18));
      const vals = {
        meta: { spend: Math.round(L * (190 + rnd() * 70)), leads: L, qualified: q, fake: Math.round(L * 0.1), appointments: Math.round(q * 0.18), patients: Math.round(q * 0.06) },
        google: { spend: Math.round(1500 + rnd() * 900), leads: 4, qualified: 3, fake: 0, appointments: 1, patients: 0 },
        seo: { spend: 0, leads: Math.round(rnd() * 3), qualified: 1, fake: 0, appointments: 0, patients: 0 },
        social: { spend: 0, leads: Math.round(rnd() * 3), qualified: 1, fake: 0, appointments: 0, patients: 0 },
        ref: { spend: 0, leads: Math.round(rnd() * 2), qualified: 1, fake: 0, appointments: 1, patients: 0 },
        events: { spend: 0, leads: 0, qualified: 0, fake: 0, appointments: 0, patients: 0 },
      };
      for (const ch of CHANNEL_KEYS) await DailyChannel.findOneAndUpdate({ date, channel: ch }, { ...vals[ch], source: "manual", confirmedAt: i > 1 ? new Date() : undefined }, { upsert: true });
    }
    const month = nextMonth(today);
    await upsert(MonthlyPlan, { month }, {
      theme: "Growth that starts from within", focus: "S4 Tried everything", goals: "60 qualified leads per day; 90% ready by day 28",
      slotTemplate: [
        { platform: "ig", format: "reel", productionType: "doctor", weekdays: [1, 3, 5], doctorReview: true },
        { platform: "ig", format: "carousel", productionType: "design", weekdays: [2] },
        { platform: "yt", format: "youtube", productionType: "doctor", weekdays: [6], doctorReview: true },
        { platform: "web", format: "blog", productionType: "text", weekdays: [4] },
      ],
      createdBy: users.head._id,
    });
    const settings = await getSettings();
    const fast = [
      { title: "Why routines calm the nervous system", platform: "ig", format: "reel", productionType: "faceless", pillar: "Parent guidance", funnel: "Awareness", brief: "One routine tip parents can try tonight." },
      { title: "Myths vs facts: diet and attention", platform: "ig", format: "carousel", productionType: "design", pillar: "Myths vs facts", funnel: "Consideration", brief: "Five myths parents hear, with what the doctor says." },
    ];
    for (const [i, f] of fast.entries()) {
      const postDate = addDays(today, 3 + i);
      const route = ROUTES[f.productionType];
      if (!(await ContentItem.exists({ title: f.title })))
        await ContentItem.create({ ...f, month: postDate.slice(0, 7), postDate, lane: "fast", fastReason: "Trend this week", route, stage: "kw", deadlines: computeDeadlines(route, postDate, settings, "fast"), done: { topic: { at: new Date(), by: users.writer._id, onTime: true } }, author: users.writer._id, createdBy: users.head._id });
    }
    for (const k of [
      { keyword: "autism treatment in noida", intent: "Local", volume: 880, difficulty: 22, fit: 3 },
      { keyword: "speech delay in toddlers", intent: "Info", volume: 2400, difficulty: 35, fit: 2 },
      { keyword: "adhd doctor near me", intent: "Commercial", volume: 1300, difficulty: 30, fit: 3 },
    ]) await upsert(Keyword, { keyword: k.keyword }, { ...k, score: keywordScore(k), timeToRank: timeToRank(k, settings.siteAuthority), addedBy: users.seo._id });
    for (const t of ["Parents ask: how long will it take?", "Diet vs therapy: what helps attention", "Signs to notice before age 3"])
      await upsert(LibraryItem, { kind: "idea", text: t }, { impact: 7, confidence: 6, ease: 8, ice: 336, source: "sales calls", createdBy: users.writer._id });
    await upsert(Testimonial, { who: "Priya" }, { type: "Quote", condition: "Speech delay", quote: "We finally have a plan we understand.", source: "Review", consent: "Verify" });
    if (!(await Ad.exists({ name: `${today.slice(0, 7)} | S4 | Hook | v1` }))) {
      const metrics = [];
      for (let i = 7; i >= 1; i--) metrics.push({ date: addDays(today, -i), spend: 900, impressions: 20000, views3s: 5600, clicks: 190, leads: 6, qualified: 3, frequency: 1 + (7 - i) * 0.3, source: "manual" });
      await Ad.create({ name: `${today.slice(0, 7)} | S4 | Hook | v1`, stage: "Testing", segment: "S4", angle: "Tried everything", format: "Doctor reel", variable: "Hook", hypothesis: "Speaking to tired parents first lifts qualified rate", budget: 1000, metrics, launchDate: addDays(today, -7), link: "https://example.com/ad", createdBy: users.perf._id });
    }
    console.log("Sample data added: 30 days of numbers, a plan for next month, two fast-lane pieces, keywords, ideas, one ad.");
  }

  await mongoose.disconnect();
  console.log("Done.");
};

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
