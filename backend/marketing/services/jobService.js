import Ad from "../models/Ad.js";
import ContentItem from "../models/ContentItem.js";
import DailyChannel from "../models/DailyChannel.js";
import JobRun from "../models/JobRun.js";
import Testimonial from "../models/Testimonial.js";
import { addDays, dow, nextMonth, todayIST } from "../utils/dates.js";
import User from "../models/User.js";
import { researchTargets, weeklyResearch } from "./playbookService.js";
import { adVerdict } from "./adVerdict.js";
import { raiseAlert } from "./alertService.js";
import { STEP_LABEL, stepOwner } from "./pipelineService.js";
import { getSettings } from "./settingsService.js";

// Every job logs start, end, rows read, rows written, errors (spec §5).
export const runJob = async (job, fn) => {
  const run = await JobRun.create({ job });
  try {
    const out = (await fn()) || {};
    Object.assign(run, { status: out.skipped ? "skipped" : "ok", rowsRead: out.read || 0, rowsWritten: out.written || 0, note: out.note, endedAt: new Date() });
  } catch (err) {
    Object.assign(run, { status: "failed", errorText: err.message, endedAt: new Date() });
    const prev = await JobRun.findOne({ job, _id: { $ne: run._id } }).sort("-startedAt").lean();
    if (prev?.status === "failed")
      await raiseAlert({ key: `jobfail:${job}:${todayIST()}`, type: "job_failed", targetRole: "analyst", text: `Job "${job}" failed twice: ${err.message}`, link: "/tech", severity: "bad" });
  }
  await run.save();
  return run;
};

// Recalculate verdicts for every ad in Testing or Scaling; alert on Stop, Refresh or Scale.
export const recalcVerdicts = async () => {
  const settings = await getSettings();
  const ads = await Ad.find({ stage: { $in: ["Testing", "Scaling"] } });
  let written = 0;
  for (const ad of ads) {
    const v = adVerdict(ad, settings);
    if (ad.verdict?.code !== v.code) {
      ad.verdictHistory.push({ code: v.code, at: new Date() });
      if (["Stop", "Refresh", "Scale"].includes(v.code))
        for (const r of ["perf", "head"])
          await raiseAlert({ key: `verdict:${ad._id}:${v.code}:${todayIST()}:${r}`, type: "ad_verdict", targetRole: r, text: `${ad.name}: verdict ${v.code}. ${v.action}`, link: `/adeng?ad=${ad._id}`, severity: v.code === "Stop" ? "bad" : "warn" });
    }
    ad.verdict = { code: v.code, reason: v.reason, action: v.action, at: new Date() };
    await ad.save();
    written++;
  }
  return { read: ads.length, written };
};

export const alertSweep = async () => {
  const settings = await getSettings();
  const today = todayIST();
  let raised = 0;
  const bump = (r) => r && raised++;

  if (dow(today) === 5) {
    const team = await User.find({ isActive: true, role: { $in: Object.keys(researchTargets) } }).select("role").lean();
    for (const user of team) {
      const due = (await weeklyResearch(user, today)).filter((t) => t.count < t.target);
      if (due.length) bump(await raiseAlert({
        key: `research:${today}:${user._id}`, type: "research_due", targetUser: user._id,
        text: "Weekly research due for " + due.map((t) => t.type).join(", "),
        link: "/pplay?tab=research",
      }));
    }
  }

  // A piece passes its step deadline -> step owner; Head after 24 hours.
  const open = await ContentItem.find({ stage: { $ne: "done" } }).lean();
  for (const it of open) {
    const dl = it.deadlines?.[it.stage];
    const owner = stepOwner(it, it.stage, settings);
    if (dl && dl < today) {
      bump(await raiseAlert({ key: `overdue:${it._id}:${it.stage}`, type: "step_overdue", targetRole: owner, text: `Overdue: ${STEP_LABEL[it.stage]} for "${it.title || it.format}" (due ${dl})`, link: `/cprod?item=${it._id}` }));
      if (dl < addDays(today, -1))
        bump(await raiseAlert({ key: `overdue-head:${it._id}:${it.stage}`, type: "step_overdue", targetRole: "head", text: `Overdue over 24h: ${STEP_LABEL[it.stage]} (${owner}) for "${it.title || it.format}"`, link: `/cprod?item=${it._id}`, severity: "bad" }));
    }
    if (["sappr", "final"].includes(it.stage)) {
      const since = it.log?.length ? new Date(it.log[it.log.length - 1].at) : new Date(it.updatedAt);
      if (Date.now() - since.getTime() > 86400000)
        bump(await raiseAlert({ key: `apprwait:${it._id}:${it.stage}:${owner}`, type: "approval_waiting", targetRole: owner, text: `${STEP_LABEL[it.stage]} waiting over 24 hours: ${it.title}`, link: "/approve" }));
    }
  }

  // Qualified leads below 70% of target for 3 days.
  const last3 = await DailyChannel.aggregate([
    { $match: { date: { $gte: addDays(today, -3), $lte: addDays(today, -1) } } },
    { $group: { _id: "$date", q: { $sum: "$qualified" } } },
  ]);
  if (last3.length === 3 && last3.every((d) => d.q < 0.7 * settings.targetQualPerDay))
    for (const r of ["head", "owner"])
      bump(await raiseAlert({ key: `qual70:${today}:${r}`, type: "lead_drop", targetRole: r, text: `Qualified leads below 70% of target (${settings.targetQualPerDay}/day) for 3 days.`, link: "/owner", severity: "bad" }));

  // Daily spend above 120% of the day's budget.
  const y = await DailyChannel.aggregate([
    { $match: { date: addDays(today, -1), channel: { $in: ["meta", "google"] } } },
    { $group: { _id: null, s: { $sum: "$spend" } } },
  ]);
  if (y[0] && y[0].s > 1.2 * settings.totalDailyBudget)
    for (const r of ["perf", "head"])
      bump(await raiseAlert({ key: `spend120:${today}:${r}`, type: "spend", targetRole: r, text: `Yesterday's paid spend ₹${Math.round(y[0].s)} is above 120% of the daily budget.`, link: "/track" }));

  // Next month's content ready below target at day 20 and day 28.
  const dom = Number(today.slice(8, 10));
  if (dom >= 20) {
    const items = await ContentItem.find({ month: nextMonth(today) }).lean();
    const ready = items.filter((i) => i.stage === "done" || ["sched", "posted"].includes(i.stage)).length;
    const p = items.length ? Math.round((ready / items.length) * 100) : 0;
    if (p < settings.readyTargetPct)
      for (const r of ["head", "owner"])
        bump(await raiseAlert({ key: `ready:${today.slice(0, 7)}:${dom >= 28 ? 28 : 20}:${r}`, type: "content_ready", targetRole: r, text: `Next month's content is ${p}% ready to post (target ${settings.readyTargetPct}%).`, link: "/cprod" }));
  }

  // Fast lane over 20% of the month's output.
  const month = today.slice(0, 7);
  const monthItems = await ContentItem.countDocuments({ month });
  const fast = await ContentItem.countDocuments({ month, lane: "fast" });
  if (monthItems >= 5 && fast / monthItems > (settings.fastLaneMaxPct || 20) / 100)
    bump(await raiseAlert({ key: `fast:${month}`, type: "fast_lane", targetRole: "head", text: `Fast-lane pieces are ${Math.round((fast / monthItems) * 100)}% of this month's output.`, link: "/cprod" }));

  // Testimonials waiting for consent.
  const pending = await Testimonial.countDocuments({ consent: "Verify" });
  if (pending)
    bump(await raiseAlert({ key: `consent:${today}`, type: "consent", targetRole: "med", text: `${pending} testimonial(s) waiting for consent verification.`, link: "/trust", severity: "info" }));

  return { written: raised };
};

// Integrations (spec §5). Until credentials exist in the environment, the manual fallback is used.
export const CONNECTORS = [
  { key: "meta", name: "Meta Marketing API", env: "META_ACCESS_TOKEN", fallback: "CSV paste into Ad Engine → Daily Monitor" },
  { key: "gads", name: "Google Ads API", env: "GOOGLE_ADS_DEVELOPER_TOKEN", fallback: "CSV paste" },
  { key: "crm", name: "TeleCRM", env: "TELECRM_API_KEY", fallback: "None; required (manual daily entry until connected)" },
  { key: "gsc", name: "Search Console API", env: "GSC_CLIENT_EMAIL", fallback: "CSV paste in SEO Command" },
  { key: "ga4", name: "GA4 Data API", env: "GA4_PROPERTY_ID", fallback: "Manual number" },
  { key: "gbp", name: "Google Business Profile APIs", env: "GBP_ACCOUNT_ID", fallback: "Manual action log and weekly entry" },
  { key: "social", name: "Instagram / Facebook / YouTube APIs", env: "META_PAGE_TOKEN", fallback: "Manual results form" },
  { key: "claude", name: "Claude API", env: "ANTHROPIC_API_KEY", fallback: "Writers write by hand" },
  { key: "pagespeed", name: "PageSpeed Insights API", env: "PAGESPEED_API_KEY", fallback: "Manual number" },
];

let timer = null;
export const startScheduler = () => {
  if (timer || process.env.DISABLE_JOBS === "true") return;
  const tick = async () => {
    await runJob("ad_verdicts", recalcVerdicts);
    await runJob("alert_sweep", alertSweep);
  };
  setTimeout(tick, 15000);
  timer = setInterval(tick, 60 * 60 * 1000);
};
