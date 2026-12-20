// Sample numbers for the Owner Dashboard. Pure data and generators: nothing here touches the database.
// `npm run seed -- --sample` writes sampleChannelDays() into DailyChannel, and the read-only owner sample API
// (services/ownerSampleService.js) builds the page from the same values, so both show the same 30 days.
import { addDays } from "../utils/dates.js";
import { CHANNEL_KEYS } from "./seedData.js";

export const SAMPLE_SEED = 20261009;

// Same generator and the same order of random draws as the original --sample seed, so the numbers stay identical.
export function sampleChannelDays(today) {
  let seed = SAMPLE_SEED;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const rows = [];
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
    for (const channel of CHANNEL_KEYS) rows.push({ date, channel, ...vals[channel] });
  }
  return rows;
}

// Phases from the Business OS prototype (the first one is active in the sample).
export const SAMPLE_PHASES = [
  { n: "Phase 1: Stabilise", t: 60, w: "Months 1 to 2", note: "Tracking live, content system running, Meta pacing steady, SEO indexing fixed" },
  { n: "Phase 2: Diversify", t: 120, w: "Months 3 to 4", note: "Google Ads, SEO and YouTube growing; partners active; Meta below 60%" },
  { n: "Phase 3: Scale", t: 200, w: "Months 5 to 6", note: "All channels at target; second segment live; events every month" },
];
export const SAMPLE_PHASE_INDEX = 0;

// TeleCRM stage counts from the prototype snapshot (9 Oct 2026). Used only as sample data.
export const TELECRM_FUNNEL = [
  ["New Lead", 41], ["Contact Attempted", 1221], ["Contact Attempted but switch off", 108], ["Incomplete Calls", 25], ["Reassign", 33],
  ["Connected But Appointment Not Booked", 532], ["Discuss and Confirm", 518], ["Hot Leads", 2],
  ["Appointment booked", 21], ["Appointment Rescheduled", 18], ["Appointment Attended", 107], ["Appointment not Attended", 32],
  ["Package Purchased", 87], ["Package not Purchased", 31], ["Long Term Nurturing", 1193], ["Lost", 1092],
];

// Content calendar sample. `offset` is days from today; `stage` uses the Content Studio stage labels.
export const SAMPLE_CONTENT = [
  { offset: -6, title: "5 early signs of autism parents often miss (age 1 to 3)", platform: "ig", format: "Reel", stage: "Posted" },
  { offset: -4, title: "Autism or speech delay? How to tell the difference", platform: "ig", format: "Carousel", stage: "Posted" },
  { offset: -2, title: "Dr. Garg: Neuro-Ayurveda in 60 seconds", platform: "ig", format: "Reel", stage: "Posted" },
  { offset: -1, title: "Gut and brain: why tummy troubles affect behaviour", platform: "fb", format: "Post", stage: "Posted" },
  { offset: 0, title: "GBP post: how to book a consultation", platform: "gbp", format: "GBP post", stage: "Scheduled" },
  { offset: 1, title: "World Mental Health Day: 3 signs a family needs support", platform: "ig", format: "Reel", stage: "Approval" },
  { offset: 2, title: "Does my child have ADHD? A simple home checklist", platform: "yt", format: "Long video", stage: "Shoot" },
  { offset: 2, title: "Myth: autism is caused by parenting", platform: "ig", format: "Short", stage: "Scripted" },
  { offset: 3, title: "What happens in the first consultation (walkthrough)", platform: "ig", format: "Reel", stage: "Edit" },
];
export const SAMPLE_READY_STAGES = ["Scheduled", "Approval", "Edit"];

// Tracking setup done (of the checklist in seedData.TRACKING_CHECKLIST), team checklist discipline, and open items.
export const SAMPLE_TRACKING_DONE = 4;
export const SAMPLE_DISCIPLINE = 78;
export const SAMPLE_OVERDUE_TASKS = 2;
export const SAMPLE_VERIFY_TESTIMONIALS = 1;
export const SAMPLE_PENDING_PROPOSALS = 1;

// Team sample: one line per filled role. Scores and KPI attainment are sample values only.
export const SAMPLE_TEAM = [
  { role: "head", score: 81, previous: 76, checklist: 88, kpis: [0.84, 0.78], reviewedAt: "2026-12-02T10:00:00.000Z" },
  { role: "perf", score: 64, previous: 71, checklist: 70, kpis: [0.58, 0.66], reviewedAt: null },
  { role: "seo", score: 73, previous: 69, checklist: 80, kpis: [0.7, 0.74], reviewedAt: "2026-11-18T10:00:00.000Z" },
  { role: "social", score: 88, previous: 85, checklist: 92, kpis: [0.9, 0.86], reviewedAt: "2026-12-10T10:00:00.000Z" },
  { role: "video", score: 69, previous: 72, checklist: 74, kpis: [0.66, 0.72], reviewedAt: null },
  { role: "writer", score: 77, previous: 70, checklist: 84, kpis: [0.76, 0.8], reviewedAt: "2026-12-05T10:00:00.000Z" },
];
