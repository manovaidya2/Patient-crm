import "../config/loadEnv.js";
import mongoose from "mongoose";
import Campaign from "../models/Campaign.js";
import Proposal from "../models/Proposal.js";
import DailyChannel from "../models/DailyChannel.js";
import Ad from "../models/Ad.js";
import LibraryItem from "../models/LibraryItem.js";
import { Creative, Context, Communication, Source, Cohort } from "../models/LeadWorkspace.js";
import { todayIST, mondayOf, addDays } from "../utils/dates.js";
const campaigns = [
  {
    n: "Autism | Parents 28-40 | Click to WhatsApp",
    pl: "meta",
    obj: "Messages",
    stg: "Decision",
    seg: "Autism/ADHD",
    st: "Active",
    bud: 6000,
    sp: 38400,
    l: 196,
    q: 128,
    ap: 25,
    pa: 9,
    s: 1,
  },
  {
    n: "ADHD | Parents | Instant form",
    pl: "meta",
    obj: "Leads",
    stg: "Consideration",
    seg: "Autism/ADHD",
    st: "Active",
    bud: 3500,
    sp: 21800,
    l: 118,
    q: 54,
    ap: 9,
    pa: 3,
    s: 1,
  },
  {
    n: "Retargeting | Video viewers 50%",
    pl: "meta",
    obj: "Messages",
    stg: "Engagement",
    seg: "Autism/ADHD",
    st: "Active",
    bud: 1200,
    sp: 7400,
    l: 21,
    q: 15,
    ap: 4,
    pa: 2,
    s: 1,
  },
  {
    n: "Speech delay | Parents | Awareness video",
    pl: "meta",
    obj: "Video views",
    stg: "Awareness",
    seg: "Autism/ADHD",
    st: "Learning",
    bud: 2000,
    sp: 12800,
    l: 44,
    q: 17,
    ap: 2,
    pa: 0,
    s: 1,
  },
  {
    n: "Teen stress | Parents 35-50",
    pl: "meta",
    obj: "Leads",
    stg: "Consideration",
    seg: "Teen",
    st: "Paused",
    bud: 1500,
    sp: 4200,
    l: 9,
    q: 3,
    ap: 0,
    pa: 0,
    s: 1,
  },
  {
    n: "Search | autism treatment Noida",
    pl: "google",
    obj: "Calls + WhatsApp",
    stg: "Decision",
    seg: "Autism/ADHD",
    st: "Active",
    bud: 1500,
    sp: 10300,
    l: 24,
    q: 17,
    ap: 5,
    pa: 2,
    s: 1,
  },
  {
    n: "Search | ADHD ayurvedic",
    pl: "google",
    obj: "Calls + WhatsApp",
    stg: "Consideration",
    seg: "Autism/ADHD",
    st: "Active",
    bud: 900,
    sp: 6100,
    l: 12,
    q: 8,
    ap: 2,
    pa: 1,
    s: 1,
  },
];
const suggestions = [
  {
    t: 'Pause "Teen stress" ad set (₹4,200 spent, 3 qualified leads in 7 days)',
    why: "Cost per qualified lead is more than 3x target and the segment is not launched yet.",
    imp: "Saves about ₹600 per day",
    risk: "Low",
    st: "pending",
    s: 1,
  },
  {
    t: 'Raise "Autism | Click to WhatsApp" daily budget from ₹6,000 to ₹7,200 (+20%)',
    why: "Best cost per qualified lead and 9 patients in 7 days. Increase stays within the 20% daily change limit.",
    imp: "About +20 qualified leads per week",
    risk: "Medium",
    st: "pending",
    s: 1,
  },
  {
    t: 'Add 12 negative keywords to "Search | ADHD ayurvedic"',
    why: "Search terms show job, course and medicine-shop queries wasting spend.",
    imp: "About 15% lower cost per click",
    risk: "Low",
    st: "pending",
    s: 1,
  },
  {
    t: 'Replace 3 tired creatives in "ADHD | Instant form"',
    why: "Frequency above 3 and falling click rate for 5 days.",
    imp: "Recovers lead volume",
    risk: "Low",
    st: "pending",
    s: 1,
  },
];
const today = todayIST(),
  week = mondayOf(today),
  next = addDays(week, 7);
async function insert(Model, key, data) {
  const doc = new Model({ ...key, ...data });
  await doc.validate();
  const record = doc.toObject();
  record.createdAt = record.updatedAt = new Date();
  return Model.findOneAndUpdate(key, { $setOnInsert: record }, { upsert: true, new: true, timestamps: false });
}
async function seed() {
  for (const [i, c] of campaigns.entries()) {
    const campaign = await insert(
      Campaign,
      { name: c.n, platform: c.pl },
      {
        extId: "demo-lead-hub-" + i,
        objective: c.obj,
        funnel: c.stg,
        audience: c.seg,
        status: c.st,
        dailyBudget: c.bud,
        spend: c.sp,
        leads: c.l,
        qualified: c.q,
        appointments: c.ap,
        patients: c.pa,
      },
    );
    if (!campaign.extId?.startsWith("demo-lead-hub-")) continue;
    const name =
      "[DEMO] " +
      [
        "Parent checklist",
        "Short form",
        "Follow-up video",
        "Speech video",
        "Parent guide",
        "Noida search",
        "ADHD search",
      ][i];
    await insert(
      Creative,
      { name },
      {
        platform: c.pl,
        campaign: c.n,
        format: i > 4 ? "Search" : i % 2 ? "Static" : "Video",
        spend: c.sp,
        impressions: c.l * (420 + i * 20),
        clicks: c.l * (8 - i),
        views: i > 4 || i % 2 ? 0 : c.l * 110,
        leads: c.l,
        qualified: c.q,
        appointments: c.ap,
        patients: c.pa,
        sample: true,
      },
    );
    if (i < 3) {
      await insert(
        Context,
        { campaign: c.n },
        {
          message: "[DEMO] Guidance for parents",
          offer: "Consultation",
          opening: "What would you like to discuss today?",
          faq: "How does the first consultation work?",
          date: today,
          sample: true,
        },
      );
      await insert(
        Ad,
        { name: "[DEMO] " + next + " | " + c.seg + " | " + ["Hook", "Format", "Audience"][i] + " | v1" },
        {
          week: next,
          stage: ["Brief", "Script", "Creative"][i],
          budget: c.bud,
          segment: "S1",
          variable: ["Hook", "Format", "Audience"][i],
          format: i === 1 ? "Static" : "Video",
          hypothesis: "A clearer first step increases qualified enquiries",
          targetCpql: 400,
        },
      );
    }
  }
  for (const [i, p] of suggestions.entries())
    await insert(
      Proposal,
      { title: p.t },
      {
        reason: p.why,
        impact: p.imp,
        risk: p.risk,
        kind: "strategy",
        ref: { model: "Campaign", id: "demo-lead-hub-" + i },
      },
    );
  await insert(
    Communication,
    { topic: "[DEMO] Weekly lead quality review" },
    { date: today, from: "Sales", decision: "Compare form leads with WhatsApp enquiries", owner: "head", sample: true },
  );
  await insert(
    LibraryItem,
    { kind: "adlearning", text: "[DEMO] Compare qualified enquiries before increasing spend." },
    { week: addDays(week, -7), notes: campaigns[0].n, decision: "Keep running", variable: "Hook", cpql: 300 },
  );
  const sources = [
    "Meta: click to WhatsApp",
    "Meta: instant form",
    "Google: search",
    "Organic and website",
    "Referral and partners",
  ];
  for (const [i, source] of sources.entries()) {
    const c = campaigns[[0, 1, 5, 3, 2][i]];
    await insert(
      Source,
      { source },
      {
        spend: i < 3 ? c.sp : 0,
        leads: c.l,
        contacted: Math.round(c.l * 0.9),
        connected: Math.round(c.l * 0.8),
        appointments: c.ap,
        attended: Math.ceil(c.ap * 0.7),
        patients: c.pa,
        sample: true,
      },
    );
  }
  await insert(
    Ad,
    { name: "[DEMO] First visit questions | Parent voice" },
    {
      stage: "Idea",
      segment: "S4",
      angle: "Structured system",
      format: "Doctor talking head",
      variable: "Hook",
      impact: 8,
      confidence: 7,
      ease: 8,
    },
  );
  const metrics = [];
  for (let d = week; d <= today; d = addDays(d, 1)) {
    const i = metrics.length;
    metrics.push({
      date: d,
      spend: 1700 + i * 80,
      impressions: 6000 + i * 300,
      clicks: 98 + i * 2,
      views3s: 1800 + i * 80,
      leads: 10 + i,
      qualified: 6 + i,
      frequency: 1.4,
      source: "demo",
    });
  }
  await insert(
    Ad,
    { name: "[DEMO] " + week + " | Parent checklist | Hook | v1" },
    {
      week,
      stage: "Testing",
      platform: "meta",
      segment: "S4",
      format: "Doctor talking head",
      variable: "Hook",
      budget: 2500,
      targetCpql: 400,
      launchDate: week,
      metrics,
      hypothesis: "A parent question improves qualified enquiries.",
      copy: {
        hook: "What should we ask at a first visit?",
        script: "Bring your questions and any previous assessments to discuss with the team.",
      },
    },
  );
  const rows = await DailyChannel.find({ date: { $gte: addDays(today, -89) }, sample: true, leads: { $gt: 0 } }).lean();
  if (rows.length)
    await Cohort.bulkWrite(
      rows.map((r, i) => {
        const n = Number(r.date.slice(-2)),
          c = campaigns[r.channel === "google" ? 5 + (n % 2) : n % 5];
        const ad = ["google", "meta"].includes(r.channel);
        const data = {
          daily: r._id,
          campaign: ad ? c.n : r.channel,
          disease: ["ADHD", "Autism", "Speech delay"][n % 3],
          concern: ["Attention", "Communication", "Development"][n % 3],
          city: ["Noida", "Delhi", "Online"][i % 3],
          ad: ad ? c.obj : "Organic",
          contacted: r.leads - (r.stages?.unreached || 0),
          consulted: Math.max(r.patients, Math.floor(r.appointments * 0.75)),
          firstCall: 2 + (n % 9),
          qualification: 0.1 + (n % 3),
          booking: 1 + (n % 4),
          consultation: 2 + (n % 5),
          purchase: 1 + (n % 17),
          touches: 2 + (n % 6),
          sample: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        return {
          updateOne: { filter: { daily: r._id }, update: { $setOnInsert: data }, upsert: true, timestamps: false },
        };
      }),
    );
  console.log("Demo lead workspace ready. Eligible daily cohorts:", rows.length);
}
if (process.env.NODE_ENV !== "development") throw Error("Only run against the development database.");
try {
  await mongoose.connect(process.env.MONGO_URI, {
    autoIndex: false,
    autoCreate: false,
    serverSelectionTimeoutMS: 7000,
  });
  await seed();
} finally {
  await mongoose.disconnect();
}
