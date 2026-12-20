// Read-only sample for the Owner Dashboard, built from the seed data in config/sampleData.js.
// It never reads or writes the database: every number comes from the seed config and the seed generator.
import { ROLE_NAME } from "../config/roles.js";
import { CHANNELS, DEFAULT_SETTINGS, PLATFORMS, TRACKING_CHECKLIST } from "../config/seedData.js";
import {
  SAMPLE_CONTENT, SAMPLE_DISCIPLINE, SAMPLE_OVERDUE_TASKS, SAMPLE_PENDING_PROPOSALS, SAMPLE_PHASE_INDEX, SAMPLE_PHASES,
  SAMPLE_READY_STAGES, SAMPLE_TEAM, SAMPLE_TRACKING_DONE, SAMPLE_VERIFY_TESTIMONIALS, sampleChannelDays, TELECRM_FUNNEL,
} from "../config/sampleData.js";
import { addDays, periodKey, todayIST } from "../utils/dates.js";
import { leadConsistency, summarizeChannelRows } from "./kpiService.js";
import { platformScores } from "./ownerDashboardService.js";

const sum = (rows, key) => rows.reduce((total, row) => total + (row[key] || 0), 0);
const shortDate = (date) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

// Funnel groups as shown on the Business OS owner page, built from the TeleCRM stage counts.
const FUNNEL_GROUPS = [
  ["Not yet reached", ["New Lead", "Contact Attempted", "Contact Attempted but switch off", "Incomplete Calls", "Reassign"]],
  ["Talking, no appointment", ["Connected But Appointment Not Booked", "Discuss and Confirm", "Hot Leads"]],
  ["Appointment stage", ["Appointment booked", "Appointment Rescheduled", "Appointment Attended", "Appointment not Attended"]],
  ["Package purchased", ["Package Purchased"]],
  ["Package not purchased", ["Package not Purchased"]],
  ["Long-term nurturing", ["Long Term Nurturing"]],
  ["Lost", ["Lost"]],
];

export function funnelSample() {
  const counts = Object.fromEntries(TELECRM_FUNNEL);
  return FUNNEL_GROUPS.map(([label, stages]) => ({ label, value: stages.reduce((total, stage) => total + (counts[stage] || 0), 0) }));
}

// Platform checklist: every third task is left open so the scorecard shows partial progress.
function platformSample(today) {
  const templates = [];
  const checks = [];
  PLATFORMS.forEach((platform) => platform.tasks.forEach((task) => {
    const _id = `${platform.key}-${templates.length}`;
    templates.push({ _id, platform: platform.key, frequency: task.f });
    if (templates.length % 3 !== 0) checks.push({ template: _id, periodKey: periodKey(task.f, today) });
  }));
  return platformScores(templates, checks, today);
}

function flagsSample({ phase, last7, latest, consistency, metaShare, last30, ready, approvals, indexedPages }) {
  const flags = [];
  const avg7 = last7.qualAvg ?? 0;
  if (avg7 < phase.t * 0.5) flags.push({ s: "bad", t: `Qualified leads are ${Math.round(avg7)} per day against ${phase.t} for ${phase.n}`, d: "Check the Lead Engine for what it takes to close the gap.", go: "engine" });
  if (consistency != null && consistency < 65) flags.push({ s: "warn", t: `Lead flow is uneven (consistency ${consistency}%)`, d: "Look at pacing, creative fatigue and day-of-week patterns.", go: "engine" });
  if (metaShare > DEFAULT_SETTINGS.metaShareCap) flags.push({ s: "warn", t: `Meta is ${Math.round(metaShare)}% of leads (limit ${DEFAULT_SETTINGS.metaShareCap}%)`, d: "Dependency risk. Grow Google, SEO, YouTube, partners and events.", go: "engine" });
  if (last30.fakeRate > 15) flags.push({ s: "warn", t: `Fake or wrong leads are ${Math.round(last30.fakeRate)}% of leads`, d: "Move ads to click-to-WhatsApp and add qualifying questions.", go: "ads" });
  if (latest && avg7 > 0 && latest.qualified < avg7 * 0.6) flags.push({ s: "warn", t: `${shortDate(latest.date)} dropped to ${latest.qualified} qualified (7-day average ${Math.round(avg7)})`, d: "Check budget, learning phase and creative status for that day.", go: "ads" });
  if (SAMPLE_TRACKING_DONE < TRACKING_CHECKLIST.length) flags.push({ s: SAMPLE_TRACKING_DONE < 4 ? "bad" : "info", t: `Tracking setup ${SAMPLE_TRACKING_DONE} of ${TRACKING_CHECKLIST.length} done`, d: "Without UTM and Conversions API, cost per patient cannot be known.", go: "track" });
  if (indexedPages == null) flags.push({ s: "bad", t: "Search Console is not confirmed", d: "The new website is not showing in Google. Verify the property and submit the sitemap.", go: "seo" });
  if (ready < 7) flags.push({ s: ready < 3 ? "bad" : "warn", t: `Only ${ready} posts are ready for the next 7 days`, d: "Aim for 7 or more produced and approved posts ahead of time.", go: "cprod" });
  if (approvals) flags.push({ s: "info", t: `${approvals} item${approvals > 1 ? "s" : ""} waiting for approval`, d: "Agent proposals and content in the medical and compliance check.", go: "approve" });
  if (SAMPLE_OVERDUE_TASKS) flags.push({ s: "warn", t: `${SAMPLE_OVERDUE_TASKS} delegated tasks are overdue`, d: "Open My Day to see who owns them.", go: "myday" });
  if (SAMPLE_VERIFY_TESTIMONIALS) flags.push({ s: "warn", t: `${SAMPLE_VERIFY_TESTIMONIALS} testimonial needs consent verified before use`, d: "Do not reuse in ads until written consent is on file.", go: "trust" });
  return flags;
}

export function ownerSample(today = todayIST()) {
  const rows = sampleChannelDays(today);
  const yest = addDays(today, -1);
  const from7 = addDays(yest, -6);
  const from14 = addDays(yest, -13);
  const phase = SAMPLE_PHASES[SAMPLE_PHASE_INDEX];

  const all = summarizeChannelRows(rows);
  const days = all.days;
  const last30 = all.totals;
  const last7 = summarizeChannelRows(rows.filter((r) => r.date >= from7)).totals;
  const prev7 = summarizeChannelRows(rows.filter((r) => r.date >= from14 && r.date < from7)).totals;
  const yesterday = { date: yest, ...summarizeChannelRows(rows.filter((r) => r.date === yest)).totals };
  const latest = days.at(-1) || null;
  const last14 = days.filter((d) => d.date >= from14);
  const consistency = leadConsistency(last14);
  const mix = CHANNELS.map(([key, name]) => {
    const channelRows = rows.filter((r) => r.channel === key);
    return { key, name, leads: sum(channelRows, "leads"), qualified: sum(channelRows, "qualified"), spend: sum(channelRows, "spend") };
  });
  const metaLeads = mix.find((m) => m.key === "meta")?.leads || 0;
  const metaShare = last30.leads ? (metaLeads / last30.leads) * 100 : 0;

  const calendar = SAMPLE_CONTENT
    .map((c, i) => ({ _id: `sample-${i}`, title: c.title, platform: c.platform, platformName: PLATFORMS.find((p) => p.key === c.platform)?.name || c.platform, format: c.format, stage: c.stage, postDate: addDays(today, c.offset) }))
    .filter((c) => c.postDate >= today)
    .sort((a, b) => a.postDate.localeCompare(b.postDate))
    .slice(0, 7);
  const ready = SAMPLE_CONTENT.filter((c) => c.offset >= 0 && c.offset <= 6 && SAMPLE_READY_STAGES.includes(c.stage)).length;
  const approvals = SAMPLE_CONTENT.filter((c) => c.stage === "Approval").length + SAMPLE_PENDING_PROPOSALS;
  const indexedPages = null; // Not confirmed yet, as on the prototype.

  return {
    sample: true,
    today,
    phase,
    targets: {
      qualPerDay: DEFAULT_SETTINGS.targetQualPerDay,
      goal: DEFAULT_SETTINGS.finalQualPerDay,
      cpql: DEFAULT_SETTINGS.targetCpql,
      metaCap: DEFAULT_SETTINGS.metaShareCap,
      mix: DEFAULT_SETTINGS.channelMix,
    },
    latest,
    range: last14.map((d) => d.qualified),
    yesterday,
    last7,
    prev7,
    last30,
    consistency,
    metaShare,
    mix,
    trend: days.map((d) => ({ date: d.date, qualified: d.qualified, leads: d.leads, spend: d.spend })),
    flags: flagsSample({ phase, last7, latest, consistency, metaShare, last30, ready, approvals, indexedPages }),
    ops: {
      platforms: platformSample(today),
      calendar,
      ready,
      tracking: TRACKING_CHECKLIST.length,
      completed: SAMPLE_TRACKING_DONE,
      discipline: SAMPLE_DISCIPLINE,
      indexedPages,
      sitemapPages: DEFAULT_SETTINGS.sitemapPages,
      consent: SAMPLE_VERIFY_TESTIMONIALS,
      proof: { patients: null, reviews: null, rating: null, videos: null, media: null, cases: null },
    },
    funnel: funnelSample(),
    team: SAMPLE_TEAM.map((m) => ({
      user: { _id: `sample-${m.role}`, name: ROLE_NAME[m.role], role: m.role },
      score: m.score,
      previous: m.previous,
      checklist: m.checklist,
      kpis: m.kpis.map((attainment, i) => ({ key: `k${i + 1}`, attainment: Math.round(attainment * 100) })),
      reviewedAt: m.reviewedAt,
    })),
  };
}
