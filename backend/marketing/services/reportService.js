import { CHANNELS, TRACKING_CHECKLIST } from "../config/seedData.js";
import ContentItem from "../models/ContentItem.js";
import DailyChannel from "../models/DailyChannel.js";
import Experiment from "../models/Experiment.js";
import Proposal from "../models/Proposal.js";
import TaskAssigned from "../models/TaskAssigned.js";
import TaskCheck from "../models/TaskCheck.js";
import TaskTemplate from "../models/TaskTemplate.js";
import Testimonial from "../models/Testimonial.js";
import TrackingItem from "../models/TrackingItem.js";
import { addDays, periodKey, todayIST } from "../utils/dates.js";
import { getSettings } from "./settingsService.js";
import { summarizeChannelRows } from "./kpiService.js";
import { platformScores } from "./ownerDashboardService.js";

const number = (n) => Math.round(n).toLocaleString("en-IN");
const money = (n) => "₹" + number(n);
const cost = (spend, count) => (count ? money(spend / count) : "—");
const dateLabel = (day, weekday = true) =>
  new Date(day + "T00:00:00Z").toLocaleDateString("en-IN", {
    timeZone: "UTC",
    weekday: weekday ? "short" : undefined,
    month: "short",
    day: "numeric",
  });
const phaseName = (target) =>
  ({ 60: "Phase 1: Stabilise", 120: "Phase 2: Diversify", 200: "Phase 3: Scale" })[target] || "Current target";

export function buildReports(rows, settings, context, today) {
  const { days } = summarizeChannelRows(rows);
  const last = days.at(-1);
  if (!last)
    return {
      empty: true,
      daily: "No data yet. Enter daily numbers first.",
      weekly: "No data yet. Enter daily numbers first.",
      monthly: "No data yet. Enter daily numbers first.",
    };

  // The reference uses the latest logged days, including gaps, rather than assuming missing days had zero leads.
  const month = days.slice(-30);
  const week = month.slice(-7);
  const previous = month.slice(-14, -7);
  const sum = (list, key) => list.reduce((total, row) => total + row[key], 0);
  const average = sum(week, "qualified") / week.length;
  const qualified = month.slice(-14).map((d) => d.qualified);
  const mean = sum(month.slice(-14), "qualified") / qualified.length;
  const cv = mean ? Math.sqrt(qualified.reduce((total, n) => total + (n - mean) ** 2, 0) / qualified.length) / mean : 0;
  const channels = CHANNELS.map(([key, name]) => {
    const list = rows.filter((r) => r.channel === key && r.date >= month[0].date);
    return {
      key,
      name,
      leads: sum(list, "leads"),
      qualified: sum(list, "qualified"),
      daily: list.find((r) => r.date === last.date)?.qualified || 0,
    };
  });
  const leads = sum(month, "leads"),
    spend = sum(month, "spend"),
    patients = sum(month, "patients");
  const meta = leads ? (channels.find((c) => c.key === "meta").leads * 100) / leads : 0;
  const fake = leads ? (sum(month, "fake") * 100) / leads : 0;
  const target = settings.targetQualPerDay;
  const phase = phaseName(target);
  const flags = [];
  if (last.date < addDays(today, -1)) flags.push("Daily numbers missing since " + dateLabel(last.date, false));
  if (average < target * 0.5)
    flags.push(`Qualified leads are ${Math.round(average)} per day against ${target} for ${phase}`);
  if (cv > 0.35) flags.push(`Lead flow is uneven (swing ${Math.round(cv * 100)}%)`);
  if (meta > settings.metaShareCap)
    flags.push(`Meta is ${Math.round(meta)}% of leads (limit ${settings.metaShareCap}%)`);
  if (fake > 15) flags.push(`Fake or wrong leads are ${Math.round(fake)}% of leads`);
  if (last.qualified < average * 0.6)
    flags.push(
      `${dateLabel(last.date, false)} dropped to ${last.qualified} qualified (7-day average ${Math.round(average)})`,
    );
  flags.push(...context.flags);

  const daily = `MANOVAIDYA MARKETING · DAILY REPORT
${dateLabel(last.date)}

Leads: ${last.leads} | Qualified: ${last.qualified} (${last.leads ? Math.round((100 * last.qualified) / last.leads) : 0}%) | Fake or wrong: ${last.fake}
Spend: ${money(last.spend)} | Cost per qualified lead: ${cost(last.spend, last.qualified)}
Appointments: ${last.appointments} | Patients: ${last.patients}
Target (${phase}): ${target} per day | 7-day average: ${Math.round(average)}

By channel (qualified):
${channels.map((c) => "- " + c.name + ": " + c.daily).join("\n")}

Platform tasks done today: ${context.done} of ${context.total}

Flags:
${
  flags
    .slice(0, 5)
    .map((flag) => "- " + flag)
    .join("\n") || "- None"
}`;

  const comparison = [
    ["Leads", "leads"],
    ["Qualified leads", "qualified"],
    ["Fake or wrong", "fake"],
    ["Spend", "spend"],
    ["Appointments", "appointments"],
    ["Patients", "patients"],
  ].map(([label, key]) => {
    const fmt = key === "spend" ? money : number;
    return `${label}: ${fmt(sum(week, key))} (previous week ${fmt(sum(previous, key))})`;
  });
  const weekly = `MANOVAIDYA MARKETING · WEEKLY REPORT
Week ending ${dateLabel(last.date)}

${comparison.join("\n")}
Cost per qualified lead: ${cost(sum(week, "spend"), sum(week, "qualified"))}
Consistency (14 days): ${Math.round((1 - Math.min(cv, 1)) * 100)}% · range ${Math.min(...qualified)} to ${Math.max(...qualified)}

Experiments running: ${context.experiments.join(", ") || "none"}
Content posted this week: ${context.posted}

Top priorities next week:
1. 
2. 
3. `;

  const monthly = `MANOVAIDYA MARKETING · MONTHLY REPORT
Last 30 days

Leads: ${number(leads)} | Qualified: ${number(sum(month, "qualified"))} | Fake or wrong: ${number(sum(month, "fake"))}
Spend: ${money(spend)} | Cost per qualified lead: ${cost(spend, sum(month, "qualified"))} | Cost per patient: ${cost(spend, patients)}
Appointments: ${sum(month, "appointments")} | Patients: ${patients}
Meta share of leads: ${Math.round(meta)}% (limit ${settings.metaShareCap}%)

By channel:
${channels.map((c) => `- ${c.name}: ${c.leads} leads, ${c.qualified} qualified`).join("\n")}

What worked:

What did not:

Decisions for next month:
`;
  return { daily, weekly, monthly, empty: false };
}

export async function marketingReports() {
  const today = todayIST();
  // A unique (date, channel) index bounds the maximum number of rows per logged day.
  const rows = await DailyChannel.find({ date: { $lte: today } })
    .sort("-date")
    .limit(30 * CHANNELS.length)
    .select("date channel leads qualified fake appointments patients spend")
    .lean();
  if (!rows.length) return buildReports(rows);
  const [settings, templates, checks, experiments, posted, tracking, ready, proposals, approvals, late, consent] =
    await Promise.all([
      getSettings(),
      TaskTemplate.find({ active: true, source: "platform", frequency: "d" }).select("platform frequency").lean(),
      TaskCheck.find({ periodKey: periodKey("d", today) })
        .select("template periodKey verification")
        .lean(),
      Experiment.find({ status: "Running" }).select("title").sort("title").lean(),
      ContentItem.countDocuments({ stage: "done", postDate: { $gte: addDays(today, -6), $lte: today } }),
      TrackingItem.find().select("text done").lean(),
      ContentItem.countDocuments({
        stage: { $in: ["edit", "final", "sched", "posted"] },
        postDate: { $gte: today, $lte: addDays(today, 6) },
      }),
      Proposal.countDocuments({ status: "pending" }),
      ContentItem.countDocuments({ stage: { $in: ["sappr", "final"] } }),
      TaskAssigned.countDocuments({ done: false, dueDate: { $lt: today } }),
      Testimonial.countDocuments({ consent: "Verify" }),
    ]);
  const scores = platformScores(templates, checks, today);
  const flags = [];
  const complete = tracking.filter((t) => t.done).length;
  const count = tracking.length || TRACKING_CHECKLIST.length;
  if (complete < count) flags.push(`Tracking setup ${complete} of ${count} done`);
  if (!tracking.some((t) => t.done && /Search Console/i.test(t.text))) flags.push("Search Console is not confirmed");
  if (ready < 7) flags.push(`Only ${ready} posts are ready for the next 7 days`);
  const pending = proposals + approvals;
  if (pending) flags.push(`${pending} item${pending === 1 ? "" : "s"} waiting for approval`);
  if (late) flags.push(`${late} delegated task${late === 1 ? " is" : "s are"} overdue`);
  if (consent) flags.push(`${consent} testimonial${consent === 1 ? " needs" : "s need"} consent verified before use`);
  return buildReports(
    rows,
    settings,
    {
      done: scores.reduce((n, p) => n + p.day.done, 0),
      total: scores.reduce((n, p) => n + p.day.total, 0),
      experiments: experiments.map((e) => e.title),
      posted,
      flags,
    },
    today,
  );
}
