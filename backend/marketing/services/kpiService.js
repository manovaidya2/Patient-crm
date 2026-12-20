import { ROLE_KPIS } from "../config/kpis.js";
import { CHANNEL_KEYS } from "../config/seedData.js";
import Ad from "../models/Ad.js";
import ContentItem from "../models/ContentItem.js";
import DailyChannel from "../models/DailyChannel.js";
import EodReport from "../models/EodReport.js";
import Event from "../models/Event.js";
import Experiment from "../models/Experiment.js";
import Keyword from "../models/Keyword.js";
import KpiLog from "../models/KpiLog.js";
import LibraryItem from "../models/LibraryItem.js";
import Partner from "../models/Partner.js";
import SeoItem from "../models/SeoItem.js";
import StudioPiece from "../models/StudioPiece.js";
import TaskCheck from "../models/TaskCheck.js";
import TaskTemplate from "../models/TaskTemplate.js";
import Testimonial from "../models/Testimonial.js";
import TrackingItem from "../models/TrackingItem.js";
import User from "../models/User.js";
import { addDays, dow, mondayOf, monthOf, nextMonth, periodKey, periodRange, todayIST } from "../utils/dates.js";
import { stepOwner } from "./pipelineService.js";
import { getSettings } from "./settingsService.js";

const sum = (a, k) => a.reduce((x, y) => x + (Number(y[k]) || 0), 0);
const pct = (a, b) => (b ? (a / b) * 100 : null);
const istRange = (from, to) => ({ $gte: new Date(new Date(`${from}T00:00:00Z`).getTime() - 330 * 60000), $lt: new Date(new Date(`${addDays(to, 1)}T00:00:00Z`).getTime() - 330 * 60000) });
const daysList = (from, to) => {
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
};

// Lead stats from the daily channel table (prototype stats()).
export const channelStats = async (from, to, channels = CHANNEL_KEYS) => {
  const rows = await DailyChannel.find({ date: { $gte: from, $lte: to }, channel: { $in: channels } }).lean();
  return summarizeChannelRows(rows);
};

export const summarizeChannelRows = (rows) => {
  const byDay = {};
  rows.forEach((r) => {
    byDay[r.date] = byDay[r.date] || { date: r.date, spend: 0, leads: 0, qualified: 0, fake: 0, appointments: 0, patients: 0 };
    ["spend", "leads", "qualified", "fake", "appointments", "patients"].forEach((k) => (byDay[r.date][k] += r[k] || 0));
  });
  const days = Object.values(byDay).sort((a, b) => (a.date < b.date ? -1 : 1));
  const t = { days: days.length, spend: sum(days, "spend"), leads: sum(days, "leads"), qualified: sum(days, "qualified"), fake: sum(days, "fake"), appointments: sum(days, "appointments"), patients: sum(days, "patients") };
  t.cpl = t.leads ? t.spend / t.leads : null;
  t.cpql = t.qualified ? t.spend / t.qualified : null;
  t.cpa = t.appointments ? t.spend / t.appointments : null;
  t.cpp = t.patients ? t.spend / t.patients : null;
  t.qualRate = pct(t.qualified, t.leads);
  t.fakeRate = pct(t.fake, t.leads);
  t.qualAvg = days.length ? t.qualified / days.length : null;
  return { totals: t, days, rows };
};

// Consistency = steadiness of daily qualified leads over 14 days (100 - coefficient of variation %).
export const consistency = async (to = addDays(todayIST(), -1)) => {
  const { days } = await channelStats(addDays(to, -13), to);
  return leadConsistency(days);
};

export const leadConsistency = (days) => {
  if (days.length < 3) return null;
  const q = days.map((d) => d.qualified);
  const m = q.reduce((a, b) => a + b, 0) / q.length;
  if (!m) return 0;
  const sd = Math.sqrt(q.reduce((a, x) => a + (x - m) ** 2, 0) / q.length);
  return Math.max(0, Math.round(100 - (sd / m) * 100));
};

const workingDays = (from, to) => daysList(from, to).filter((d) => dow(d) !== 0);

const checklistRate = async (user, from, to) => {
  const tpls = await TaskTemplate.find({ ownerRole: user.role, active: true }).lean();
  if (!tpls.length) return null;
  const today = todayIST();
  const end = to > today ? today : to;
  const days = daysList(from, end);
  const weeks = [...new Set(days.map(mondayOf))];
  const months = [...new Set(days.map(monthOf))];
  let due = 0;
  const keys = new Set();
  tpls.forEach((t) => {
    const list = t.frequency === "d" ? days.filter(d => dow(d) !== 0).map((d) => periodKey("d", d)) : t.frequency === "w" ? weeks.map((w) => `W${w}`) : months.map((m) => `M${m}`);
    due += list.length;
    list.forEach((k) => keys.add(`${t._id}|${k}`));
  });
  const checks = await TaskCheck.find({ user: user._id, template: { $in: tpls.map((t) => t._id) } }).lean();
  const done = checks.filter((c) => c.verification !== "fail" && keys.has(`${c.template}|${c.periodKey}`)).length;
  const failed = checks.filter((c) => c.verification === "fail" && c.date >= from && c.date <= end).length;
  return due ? Math.max(0, Math.round(((done - failed) / due) * 100)) : null;
};

const pastApproval = (it) => {
  const fi = it.route.indexOf("final");
  const si = it.stage === "done" ? it.route.length : it.route.indexOf(it.stage);
  return fi >= 0 ? si > fi : si > it.route.indexOf("sappr");
};

// R.4 KPI source keys.
export const autoVal = async (key, { user, role, from, to, settings }) => {
  const today = todayIST();
  const yest = addDays(today, -1);
  const endData = to > yest ? yest : to;
  switch (true) {
    case key === "qual_avg": {
      const { totals } = await channelStats(from === to ? addDays(yest, -6) : from, endData);
      return totals.qualAvg;
    }
    case key === "paid_qual_avg": {
      const { totals } = await channelStats(from === to ? addDays(yest, -6) : from, endData, ["meta", "google"]);
      return totals.qualAvg;
    }
    case key.startsWith("chq:"): {
      const { totals } = await channelStats(from, endData, [key.slice(4)]);
      return totals.days ? totals.qualified : null;
    }
    case key === "consistency":
      return consistency();
    case key === "cpql":
      return (await channelStats(from, endData)).totals.cpql;
    case key === "fake_rate":
      return (await channelStats(from, endData)).totals.fakeRate;
    case key === "data_entry": {
      const days = daysList(from, endData);
      if (!days.length) return null;
      const confirmed = await DailyChannel.distinct("date", { date: { $gte: from, $lte: endData }, confirmedAt: { $ne: null } });
      return pct(confirmed.length, days.length);
    }
    case key === "chk":
      return checklistRate(user, from, to);
    case key === "team_chk": {
      const team = await User.find({ isActive: true, role: { $nin: ["owner", "head"] } });
      const rates = (await Promise.all(team.map((u) => checklistRate(u, from, to)))).filter((r) => r !== null);
      return rates.length ? rates.reduce((a, b) => a + b, 0) / rates.length : null;
    }
    case key === "eod_rate": {
      const wd = workingDays(from, to > today ? today : to);
      if (!wd.length) return null;
      const filter = role === "head" ? { date: { $in: wd } } : { user: user._id, date: { $in: wd } };
      const n = await EodReport.countDocuments(filter);
      if (role === "head") {
        const people = await User.countDocuments({ isActive: true, role: { $nin: ["owner", "med"] } });
        return pct(n, wd.length * Math.max(people, 1));
      }
      return pct(n, wd.length);
    }
    case key === "content_otp": {
      const items = await ContentItem.find({ postDate: { $gte: from, $lte: to > today ? today : to } }).lean();
      if (!items.length) return null;
      const ok = items.filter((i) => i.done?.posted?.at && i.done.posted.deadline >= new Date(i.done.posted.at).toISOString().slice(0, 10)).length;
      return pct(ok, items.length);
    }
    case key === "content_ready": {
      const items = await ContentItem.find({ postDate: { $gte: today, $lte: addDays(today, 7) } }).lean();
      return items.filter((i) => i.stage === "done" || ["sched", "posted"].includes(i.stage)).length;
    }
    case key === "cp_ready": {
      const items = await ContentItem.find({ month: nextMonth(today) }).lean();
      if (!items.length) return null;
      return pct(items.filter(pastApproval).length, items.length);
    }
    case key === "cp_ontime": {
      const items = await ContentItem.find({ updatedAt: istRange(from, to) }).lean();
      const steps = items.flatMap((i) => Object.values(i.done || {})).filter((d) => d?.by && String(d.by) === String(user._id) && d.at && new Date(d.at) >= istRange(from, to).$gte);
      return steps.length ? pct(steps.filter((s) => s.onTime).length, steps.length) : null;
    }
    case key === "cp_over": {
      const items = await ContentItem.find({ stage: { $ne: "done" } }).lean();
      return items.filter((i) => stepOwner(i, i.stage, settings) === role && (i.deadlines?.[i.stage] || i.postDate) < today).length;
    }
    case key === "backlog":
      return ContentItem.countDocuments({ stage: { $in: ["shoot", "edit"] } });
    case key === "posted": {
      const items = await ContentItem.find({ stage: "done", postDate: { $gte: from, $lte: to } }).lean();
      return items.filter((i) => String(i.done?.posted?.by) === String(user._id)).length;
    }
    case key === "ideas":
      return LibraryItem.countDocuments({ kind: "idea", createdBy: user._id, createdAt: istRange(from, to) });
    case key === "cw_out": {
      const n = await StudioPiece.countDocuments({ author: user._id, submittedAt: istRange(from, to) });
      const days = daysList(from, to).length;
      const target = ((settings.weeklyWriterTarget || 10) * days) / 7;
      return Math.min(150, (n / Math.max(target, 1)) * 100);
    }
    case key === "cw_qc": {
      const ps = await StudioPiece.find({ author: user._id, submittedAt: istRange(from, to) }).lean();
      return ps.length ? ps.reduce((a, p) => a + (p.quality?.score || 0), 0) / ps.length : null;
    }
    case key === "cw_first": {
      const ps = await StudioPiece.find({ author: user._id, status: "Approved", approvedAt: istRange(from, to) }).lean();
      return ps.length ? pct(ps.filter((p) => !p.rework).length, ps.length) : null;
    }
    case key === "exps_done":
      return (await Ad.countDocuments({ "decision.at": istRange(from, to) })) + (await Experiment.countDocuments({ status: "Concluded", decidedAt: istRange(from, to) }));
    case key === "indexed_pct": {
      const last = await SeoItem.findOne({ kind: "gsc_week" }).sort("-week").lean();
      const indexed = last?.data?.pagesIndexed ?? settings.indexedPages;
      return settings.sitemapPages ? pct(indexed || 0, settings.sitemapPages) : null;
    }
    case key === "kw_top10": {
      const kws = await Keyword.find({ "ranks.0": { $exists: true } }).lean();
      return kws.filter((k) => (k.ranks[k.ranks.length - 1]?.position || 999) <= 10).length;
    }
    case key === "blog":
      return ContentItem.countDocuments({ format: "blog", stage: "done", postDate: { $gte: from, $lte: to } });
    case key === "seo_kwnew":
      return Keyword.countDocuments({ addedBy: user._id, createdAt: istRange(from, to) });
    case key === "seo_pagesrev":
      return SeoItem.countDocuments({ kind: "page_review", updatedAt: istRange(from, to) });
    case key === "seo_links":
      return SeoItem.countDocuments({ kind: "backlink", status: "live", updatedAt: istRange(from, to) });
    case key === "partners_active":
      return Partner.countDocuments({ stage: { $in: ["active", "referring"] } });
    case key === "referrals": {
      const { totals } = await channelStats(from, endData, ["ref"]);
      return totals.days ? totals.leads : null;
    }
    case key === "events_done":
      return Event.countDocuments({ status: "Done", date: { $gte: from, $lte: to } });
    case key === "event_cpp": {
      const ev = await Event.find({ status: "Done", date: { $gte: from, $lte: to } }).lean();
      const p = sum(ev, "patients");
      return p ? sum(ev, "cost") / p : null;
    }
    case key === "track_pct": {
      const all = await TrackingItem.countDocuments();
      return all ? pct(await TrackingItem.countDocuments({ done: true }), all) : null;
    }
    case key === "approval_queue": {
      const items = await ContentItem.find({ stage: { $in: ["sappr", "final"] } }).lean();
      const mine = items.filter((i) => stepOwner(i, i.stage, settings) === role).length;
      const ads = role === "med" ? await Ad.countDocuments({ doctorReview: true, "medApproved.at": null, stage: { $in: ["Script", "Creative"] } }) : 0;
      return mine + ads;
    }
    case key === "consent_pending":
      return Testimonial.countDocuments({ consent: { $ne: "Yes" } });
    default:
      return null;
  }
};

const attainment = (dir, actual, target) => {
  if (actual === null || actual === undefined || Number.isNaN(actual)) return null;
  if (dir === "min") return target ? Math.min(100, (actual / target) * 100) : 100;
  if (actual <= target) return 100;
  return target ? Math.max(0, (target / actual) * 100) : Math.max(0, 100 - actual * 20);
};

// Role score = weighted average of KPI attainments. Missing values show "No data" and are left out.
const liveOnly = new Set(["consistency","content_ready","cp_ready","cp_over","backlog","indexed_pct","kw_top10","partners_active","track_pct","approval_queue","consent_pending"]);
export const scorecard = async (user, period = "m", date = todayIST(), range = null) => {
  const settings = await getSettings();
  const cfg = settings.scoreRoles?.[user.role] || ROLE_KPIS[user.role] || { kras: {}, kpis: [] };
  const rows = await Promise.all(cfg.kpis.map(async k => {
    const p = period === "auto" ? k.period : period;
    const [from, to] = range || periodRange(p === "d" ? "w" : p, date);
    let actual = null;
    if (k.key === "manual") {
      const logs = await KpiLog.find({ role: user.role, user: user._id, kpi: k.name, periodStart: { $gte: from, $lte: to } }).lean();
      if (logs.length) actual = sum(logs,"value") / (k.kind === "sum" ? 1 : logs.length);
    } else if (to >= todayIST() || !liveOnly.has(k.key)) {
      actual = await autoVal(k.key, { user, role: user.role, from, to, settings });
    }
    if (typeof actual === "number") actual = Math.round(actual * 10) / 10;
    const total = k.kind ? k.kind === "sum" : ["posted","ideas","cw_out","exps_done","blog","seo_kwnew","seo_pagesrev","seo_links","referrals","events_done"].includes(k.key) || k.key.startsWith("chq:");
    const units = p === k.period && !range ? 1 : daysList(from,to).reduce((n,d) => n + 1 / (k.period === "d" ? 1 : k.period === "w" ? 7 : Number(periodRange("m",d)[1].slice(-2))),0);
    const target = total ? Math.round(k.target * units * 100) / 100 : k.target;
    return { ...k, target, from, to, actual, attainment: attainment(k.dir, actual, target) };
  }));
  const kras = Object.entries(cfg.kras).map(([name, weight]) => {
    const list = rows.filter((r) => r.kra === name && r.attainment !== null);
    const w = list.reduce((a, r) => a + r.w, 0);
    return { name, weight, score: w ? Math.round(list.reduce((a, r) => a + r.attainment * r.w, 0) / w) : null };
  });
  const scored = kras.filter((k) => k.score !== null);
  const wsum = scored.reduce((a, k) => a + k.weight, 0);
  const score = wsum ? Math.round(scored.reduce((a, k) => a + k.score * k.weight, 0) / wsum) : null;
  return { user: { _id: user._id, name: user.name, role: user.role }, period, score, band: score === null ? "none" : score >= 85 ? "good" : score >= 65 ? "warn" : "bad", kras, kpis: rows };
};
