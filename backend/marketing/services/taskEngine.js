import { BOSS_ROLES } from "../config/roles.js";
import DailyChannel from "../models/DailyChannel.js";
import ContentItem from "../models/ContentItem.js";
import MonthlyPlan from "../models/MonthlyPlan.js";
import { can, canAny } from "./accessService.js";
import EodReport from "../models/EodReport.js";
import Keyword from "../models/Keyword.js";
import LibraryItem from "../models/LibraryItem.js";
import SeoItem from "../models/SeoItem.js";
import StudioPiece from "../models/StudioPiece.js";
import TaskAssigned from "../models/TaskAssigned.js";
import TaskCheck from "../models/TaskCheck.js";
import TaskTemplate from "../models/TaskTemplate.js";
import { addDays, parseD, periodKey, todayIST } from "../utils/dates.js";
import { httpError, isFullUrl, listOf } from "../utils/validators.js";
import { alertsFor } from "./alertService.js";
import { APPROVAL_STEPS, queueFor, requiredRules } from "./pipelineService.js";
import { getSettings } from "./settingsService.js";

export const PROOF_NAME = { tick: "Tick only", number: "Number", link: "Link", note: "Short note", keywords: "Keywords or list" };

// R.1 proof types: the form refuses anything that does not pass.
export const proofError = (type, value) => {
  const v = String(value ?? "").trim();
  if (type === "number") return Number(v) > 0 ? "" : "Enter a number above zero.";
  if (type === "link") return isFullUrl(v) ? "" : "Paste a full link starting with http.";
  if (type === "note") return v.length >= 20 ? "" : "Write at least 20 characters.";
  if (type === "keywords") return listOf(v).length >= 3 ? "" : "List at least 3 items separated by commas.";
  return "";
};

const dayStart = (d) => parseD(d);
const dayEnd = (d) => new Date(parseD(d).getTime() + 86400000);
const todayRange = (d = todayIST()) => ({ $gte: new Date(dayStart(d).getTime() - 330 * 60000), $lt: new Date(dayEnd(d).getTime() - 330 * 60000) });

// Auto-tick rules: a task ticks itself when the system sees the work done.
export const AUTO_RULES = {
  cp_no_overdue: { label: "Nothing overdue in my content queue", test: (_user, _settings, queue) => !queue.some((i) => i.overdue) },
  writing_targets: {
    label: "Today's writing targets met",
    test: async (u, s) => (await StudioPiece.countDocuments({ author: u._id, submittedAt: todayRange() })) >= Math.max(1, Math.ceil((s.weeklyWriterTarget || 10) / 6)),
  },
  kw3: { label: "Three keywords added today", test: async (u) => (await Keyword.countDocuments({ addedBy: u._id, createdAt: todayRange() })) >= 3 },
  page1: { label: "One page reviewed today", test: async (u) => (await SeoItem.countDocuments({ kind: "page_review", createdBy: u._id, updatedAt: todayRange() })) >= 1 },
  gbp2: { label: "Two Google Business actions today", test: async (u) => (await SeoItem.countDocuments({ kind: "gbp_action", createdBy: u._id, createdAt: todayRange() })) >= 2 },
  links2: { label: "Two backlinks or citations today", test: async (u) => (await SeoItem.countDocuments({ kind: "backlink", createdBy: u._id, updatedAt: todayRange() })) >= 2 },
  ideas2: { label: "Two ideas added today", test: async (u) => (await LibraryItem.countDocuments({ kind: "idea", createdBy: u._id, createdAt: todayRange() })) >= 2 },
  data: { label: "Yesterday's numbers confirmed", test: async () => (await DailyChannel.countDocuments({ date: addDays(todayIST(), -1), confirmedAt: { $ne: null } })) > 0 },
  eod: { label: "End-of-day report submitted", test: async (u) => !!(await EodReport.exists({ user: u._id, date: todayIST() })) },
};

const checkKey = (template, period) => `${template}|${period}`;

const settleAuto = async (user, templates, settings, queue, today, checks) => {
  const existing = new Set(checks.map((c) => checkKey(c.template, c.periodKey)));
  const candidates = templates.filter((t) => AUTO_RULES[t.autoRule] && !existing.has(checkKey(t._id, periodKey(t.frequency, today))));
  const rules = new Map([...new Set(candidates.map((t) => t.autoRule))].map((rule) =>
    [rule, Promise.resolve(AUTO_RULES[rule].test(user, settings, queue))]
  ));
  const ready = await Promise.all(candidates.map(async (t) => (await rules.get(t.autoRule)) ? t : null));
  const now = new Date();
  const operations = ready.filter(Boolean).map((t) => {
    const filter = { template: t._id, user: user._id, periodKey: periodKey(t.frequency, today) };
    const check = {
      ...filter, role: user.role, date: today, doneAt: now, bySystem: true, proofType: "system",
      proofValue: "Verified from system data", verification: "pass", verifyReason: "System check", createdAt: now, updatedAt: now,
    };
    return { updateOne: { filter, update: { $setOnInsert: check }, upsert: true, timestamps: false } };
  });
  if (!operations.length) return checks;
  try {
    await TaskCheck.bulkWrite(operations, { ordered: false });
  } catch (error) {
    if (error.code !== 11000 || error.writeErrors?.some((row) => row.code !== 11000)) throw error;
  }
  const settled = await TaskCheck.find({ user: user._id, $or: operations.map(({ updateOne }) =>
    ({ template: updateOne.filter.template, periodKey: updateOne.filter.periodKey })
  ) }).lean();
  return [...checks, ...settled];
};

export async function pendingPlans(today) {
  const month = { $gte: today.slice(0, 7) };
  const [slots, approved] = await Promise.all([
    ContentItem.find({ lane: "plan", month }).select("month title").lean(),
    MonthlyPlan.distinct("month", { month, status: "Approved" }),
  ]);
  const plans = new Map();
  for (const slot of slots) {
    if (approved.includes(slot.month)) continue;
    const row = plans.get(slot.month) || { month: slot.month, total: 0, filled: 0,
      due: addDays(slot.month + "-01", -1).slice(0, 7) + "-07" };
    row.total++;
    if (slot.title?.trim()) row.filled++;
    plans.set(slot.month, row);
  }
  return [...plans.values()].filter(p => p.filled).sort((a,b) => a.month.localeCompare(b.month));
}

export const myDay = async (user, access) => {
  const today = todayIST();
  const settingsRequest = getSettings();
  const [settings, templates, checks, delegated, eod, queue, alerts, plans] = await Promise.all([
    settingsRequest,
    TaskTemplate.find({ ownerRole: user.role, active: true }).sort("platform group frequency").lean(),
    TaskCheck.find({ user: user._id, periodKey: { $in: ["d", "w", "m"].map((frequency) => periodKey(frequency, today)) } }).lean(),
    TaskAssigned.find({
      $or: [{ ownerUser: user._id }, { ownerRole: user.role, ownerUser: null }],
      $and: [{ $or: [{ done: false }, { doneAt: todayRange(today) }] }],
    }).sort("dueDate").lean(),
    EodReport.findOne({ user: user._id, date: today }).lean(),
    settingsRequest.then((s) => queueFor(user.role === "owner" ? "head" : user.role, s)),
    alertsFor(user, { access }),
    BOSS_ROLES.includes(user.role) && can(access, "cplan") ? pendingPlans(today) : [],
  ]);
  const visible = canAny(access, ["cprod", "approve", "cplan", "wdesk", "rdesk"]) ? queue : [];
  const [settled, top] = await Promise.all([
    settleAuto(user, templates, settings, queue, today, checks),
    Promise.all(visible.slice(0, 4).map(async item => {
      if (APPROVAL_STEPS.includes(item.stage)) return item;
      const rules = await requiredRules(item, item.stage);
      const ticks = new Set(item.checklist?.[item.stage]);
      return { ...item, checksTotal: rules.length, checksDone: rules.filter(r => ticks.has(String(r._id))).length };
    })),
  ]);
  const byTpl = new Map(settled.map((c) => [checkKey(c.template, c.periodKey), c]));
  const tasks = templates.map((t) => {
    const c = byTpl.get(checkKey(t._id, periodKey(t.frequency, today)));
    return { ...t, check: c || null, done: !!c && c.verification !== "fail", auto: !!t.autoRule, autoLabel: AUTO_RULES[t.autoRule]?.label };
  });
  const group = (f) => {
    const list = tasks.filter((t) => t.frequency === f);
    return { total: list.length, done: list.filter((t) => t.done).length };
  };
  return {
    date: today,
    tasks,
    progress: { d: group("d"), w: group("w"), m: group("m") },
    delegated: delegated.map((d) => ({ ...d, overdue: !d.done && d.dueDate < today })),
    eod,
    eodDue: settings.eodDueTime,
    eodRequired: user.role !== "med" && user.role !== "owner",
    queue: { count: visible.length, overdue: visible.filter(q => q.overdue).length,
      dueToday: visible.filter(q => q.deadline === today).length, top, plans },
    alerts,
  };
};

export const tickTask = async (user, templateId, value) => {
  const settingsRequest = getSettings();
  const recentRequest = settingsRequest.then(async (settings) => {
    const windowStart = new Date(Date.now() - (settings.burstWindowSec || 180) * 1000);
    const burstCount = settings.burstCount || 5;
    const recent = await TaskCheck.countDocuments({ user: user._id, bySystem: false, doneAt: { $gte: windowStart } })
      .limit(Math.max(1, Math.ceil(burstCount) - 1));
    return recent + 1 >= burstCount;
  });
  const [settings, t, burst] = await Promise.all([settingsRequest, TaskTemplate.findById(templateId).lean(), recentRequest]);
  if (!t || !t.active) throw httpError(404, "Task not found.");
  if (t.ownerRole !== user.role) throw httpError(403, "This task belongs to another role.");
  if (t.autoRule) throw httpError(422, "This task ticks itself when the system sees the work done.");
  const err = proofError(t.proof, value);
  if (err) throw httpError(422, err);
  const today = todayIST();
  const pk = periodKey(t.frequency, today);
  const proofValue = t.proof === "tick" ? "" : String(value).trim();
  if (proofValue && await TaskCheck.exists({ user: user._id, date: today, proofValue, verification: { $ne: "fail" } }))
    throw httpError(422, "The same proof cannot be used for two tasks in a day.");
  const sampled = Math.random() * 100 < (Number(settings.verifyPct) || 0);
  try {
    return await TaskCheck.create({
      template: t._id, user: user._id, role: user.role, periodKey: pk, date: today, proofType: t.proof, proofValue,
      verification: burst || sampled ? "pending" : "none", verifyReason: burst ? "Burst of quick ticks" : sampled ? "Random spot check" : undefined,
    });
  } catch (e) {
    if (e.code === 11000) throw httpError(409, "Already ticked for this period.");
    throw e;
  }
};

export const untickTask = async (user, templateId) => {
  const t = await TaskTemplate.findById(templateId).lean();
  if (!t) throw httpError(404, "Task not found.");
  if (t.autoRule) throw httpError(422, "System-checked tasks cannot be unticked by hand.");
  const key = { template: t._id, user: user._id, periodKey: periodKey(t.frequency) };
  if (BOSS_ROLES.includes(user.role)) return TaskCheck.findOneAndDelete(key).lean();
  const removed = await TaskCheck.findOneAndDelete({ ...key, verification: { $ne: "pass" } }).lean();
  if (!removed && await TaskCheck.exists({ ...key, verification: "pass" }))
    throw httpError(403, "Verified tasks can be reopened only by a manager.");
  return removed;
};

// A failed check un-ticks the task (the row is kept, renamed out of the period, so it still lowers the score).
export const verifyCheck = async (verifier, checkId, pass, note) => {
  const c = await TaskCheck.findById(checkId);
  if (!c) throw httpError(404, "Check not found.");
  if (String(c.user) === String(verifier._id)) throw httpError(403, "You cannot verify your own task.");
  const before = c.toObject();
  if (pass) {
    c.verification = "pass";
  } else {
    if (String(note || "").trim().length < 5) throw httpError(422, "Say what did not match.");
    c.verification = "fail";
    c.periodKey = `${c.periodKey}#fail#${Date.now()}`;
  }
  c.verifiedBy = verifier._id;
  c.note = note;
  await c.save();
  return { before, after: c };
};
