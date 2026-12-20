import "../config/loadEnv.js";
import mongoose from "mongoose";
import { Segment, Competitor } from "../models/Strategy.js";
import LibraryItem from "../models/LibraryItem.js";
import Experiment from "../models/Experiment.js";
import Setting from "../models/Setting.js";
import { strategyGuide } from "../config/strategyGuide.js";
import { todayIST, addDays } from "../utils/dates.js";
const sample = {
  segments: [
    {
      name: "Child Health: Autism, ADHD, Speech, Learning",
      status: "Active",
      goal: 120,
      who: "Parents of children 2 to 12",
      pain: "Delayed speech, tantrums, no eye contact, focus problems. Fear and confusion after a diagnosis.",
      trigger: "A pediatrician or school flags a concern; a relative notices; a diagnosis is received.",
      objections: "Is it safe? Will it work for my child? Why Ayurveda? I already do therapy.",
      message: "Personalised Neuro-Ayurveda: root cause, structured plan, family guidance.",
      proof: "Dr. Garg consultation videos, parent stories, progress tracking, 5-pillar approach",
      channels: "Meta (WhatsApp), Instagram, YouTube, Google search",
      order: 0,
    },
    {
      name: "Adult Mental Health",
      status: "Launching",
      goal: 30,
      who: "Adults 22 to 55: anxiety, low mood, burnout, sleep",
      pain: "Stress, overthinking, poor sleep; stigma; medicines they want to avoid.",
      trigger: "Burnout, relationship stress, panic episode, sleepless nights.",
      objections: "Privacy; do I need medicines; online or in person.",
      message: "Calm, private, root-cause care that includes sleep and gut.",
      proof: "Adult stories (with consent), doctor explainers, online consult option",
      channels: "Google search, Instagram, YouTube, LinkedIn later",
      order: 1,
    },
    {
      name: "Teen Mental Wellness",
      status: "Planned",
      goal: 15,
      who: "Parents of teens 13 to 19",
      pain: "Exam pressure, screen addiction, mood swings, withdrawal.",
      trigger: "Board exam season; a bad report card; behaviour change.",
      objections: "My teen will not agree to treatment; will it affect studies.",
      message: "Parent-teen support plan, not a label.",
      proof: "Parent guidance content, school partnerships",
      channels: "Meta, Instagram, school talks",
      order: 2,
    },
    {
      name: "Women Mental Health",
      status: "Planned",
      goal: 15,
      who: "Women 20 to 50: postpartum, PCOS, mood, perimenopause",
      pain: "Mood swings, hormonal imbalance, postpartum low mood.",
      trigger: "Pregnancy and postpartum, hormonal changes.",
      objections: "Is this normal; will medicines affect baby.",
      message: "Gentle, hormone-aware care.",
      proof: "Women health explainers, partner gynecologists",
      channels: "Instagram, Google search, gynecologist referrals",
      order: 3,
    },
    {
      name: "Senior Mind & Memory Care",
      status: "Planned",
      goal: 10,
      who: "Adult children of seniors 60+",
      pain: "Forgetfulness, confusion, sleep problems, caregiver burden.",
      trigger: "A fall, getting lost, personality change.",
      objections: "Is it too late; side effects.",
      message: "Support for memory, sleep and wellbeing, with family guidance.",
      proof: "Caregiver guides, doctor videos",
      channels: "Google search, Facebook, WhatsApp",
      order: 4,
    },
    {
      name: "Mind & Body: migraine, sleep, gut-brain",
      status: "Planned",
      goal: 10,
      who: "Adults with stress-linked physical symptoms",
      pain: "Headaches, IBS, acidity, fatigue with no clear cause.",
      trigger: "Repeated tests are normal but symptoms stay.",
      objections: "Is it really connected to stress.",
      message: "Treat the gut-brain-stress connection.",
      proof: "Educational content, case studies",
      channels: "Google search, YouTube, Instagram",
      order: 5,
    },
  ],
  competitors: [
    { name: "To identify: Ayurvedic clinics treating autism and ADHD", category: "Direct", threat: "Medium", order: 0 },
    {
      name: "To identify: therapy-led autism centres (ABA, OT, speech)",
      category: "Adjacent",
      threat: "Medium",
      order: 1,
    },
    { name: "To identify: parenting and special-needs creators", category: "Attention", threat: "Low", order: 2 },
    { name: "To identify: online mental health platforms (adults)", category: "Adjacent", threat: "Medium", order: 3 },
  ],
  ideas: [
    {
      text: 'Weekly series "Ask Dr. Garg": one parent question answered in 45 seconds',
      source: "Instagram",
      impact: 8,
      confidence: 8,
      ease: 7,
      kind: "idea",
    },
    {
      text: "Turn the 20 most common objections from sales calls into reels",
      source: "Sales calls",
      impact: 9,
      confidence: 8,
      ease: 8,
      kind: "idea",
    },
    {
      text: "Parent voice-note testimonials as audiograms (low production cost)",
      source: "Parents",
      impact: 7,
      confidence: 7,
      ease: 8,
      kind: "idea",
    },
    {
      text: "School talk for teachers: spotting early signs of neurodevelopment concerns",
      source: "Partnerships",
      impact: 8,
      confidence: 6,
      ease: 5,
      kind: "idea",
    },
    {
      text: "Shareable free-assessment result card for stories",
      source: "Website",
      impact: 6,
      confidence: 5,
      ease: 5,
      kind: "idea",
    },
    {
      text: "Two-minute animated explainer of the 5 pillars",
      source: "Brand",
      impact: 7,
      confidence: 7,
      ease: 4,
      kind: "idea",
    },
  ],
  experiments: [
    {
      title: "Click-to-WhatsApp vs Instant Form",
      hypothesis: "WhatsApp-click ads will cut the fake-lead rate by about half",
      platform: "meta",
      metric: "Fake-lead rate and cost per qualified lead",
      status: "Running",
      start: -5,
      end: 9,
    },
    {
      title: "Doctor-face hook vs text hook",
      hypothesis: "Reels that open on Dr. Garg's face keep 20% more viewers past 3 seconds",
      platform: "ig",
      metric: "3-second hold and saves",
      status: "Planned",
      start: "",
      end: "",
    },
    {
      title: "Evening ad schedule (6 to 9 PM)",
      hypothesis: "Parents reply more in the evening; more calls get connected",
      platform: "meta",
      metric: "Connect rate and cost per qualified lead",
      status: "Planned",
      start: "",
      end: "",
    },
    {
      title: "Parent-story reel vs expert explainer",
      hypothesis: "Parent stories lead to more consultations from the same reach",
      platform: "ig",
      metric: "Profile visits and enquiries",
      status: "Planned",
      start: "",
      end: "",
    },
  ],
};
async function insert(Model, rows, key) {
  let added = 0;
  for (const row of rows) {
    const query = { [key]: row[key] };
    if (row.kind) query.kind = row.kind;
    if (await Model.exists(query)) continue;
    await Model.create(row);
    added++;
  }
  console.log(Model.modelName, added, "inserted");
}
if (process.env.NODE_ENV !== "development") throw Error("Use the development database for sample records.");
try {
  await mongoose.connect(process.env.MONGO_URI, {
    autoCreate: false,
    autoIndex: false,
    serverSelectionTimeoutMS: 6500,
  });
  await Setting.updateOne(
    { key: "strategyGuide" },
    { $setOnInsert: { data: strategyGuide, createdAt: new Date(), updatedAt: new Date() } },
    { upsert: true, timestamps: false },
  );
  await insert(Segment, sample.segments, "name");
  await insert(Competitor, sample.competitors, "name");
  await insert(LibraryItem, sample.ideas, "text");
  const date = (d) => (typeof d === "number" ? addDays(todayIST(), d) : "");
  await insert(
    Experiment,
    sample.experiments.map((e) => ({ ...e, start: date(e.start), end: date(e.end) })),
    "title",
  );
} finally {
  await mongoose.disconnect();
}
