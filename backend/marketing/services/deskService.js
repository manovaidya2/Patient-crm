import { ROLE_KEYS } from "../config/roles.js";
import { isBoss } from "../middleware/access.js";
import Ad from "../models/Ad.js";
import ContentItem from "../models/ContentItem.js";
import Keyword from "../models/Keyword.js";
import LibraryItem from "../models/LibraryItem.js";
import MonthlyPlan from "../models/MonthlyPlan.js";
import PlaybookRule from "../models/PlaybookRule.js";
import Testimonial from "../models/Testimonial.js";
import User from "../models/User.js";
import { addDays, mondayOf, todayIST } from "../utils/dates.js";
import { queueFor, stepOwner, STEP_LABEL } from "./pipelineService.js";
import { getSettings } from "./settingsService.js";

export function planWork(queue, settings, capacity, today, rules) {
  let day = today;
  let used = 0;
  return queue.map(q => {
    const effort = q.stage === "shoot" ? "shootPiece" : q.stage === "edit" ? (q.format === "youtube" ? "editLong" : "editReel") : q.stage === "design" && q.format === "carousel" ? "carousel" : null;
    const units = Number(settings.workUnits[effort]) || 1;
    if (used && used + units > capacity + 1e-8) {
      day = addDays(day, 1);
      used = 0;
    }
    used += units;
    const checklist = rules.filter(r => r.step === q.stage && ["all", q.platform].includes(r.platform) &&
      (!r.formats?.length || r.formats.includes(q.format === "short" ? "reel" : q.format)));
    const checked = checklist.filter(r => q.checklist?.[q.stage]?.includes(String(r._id))).length;
    return { _id: q._id, title: q.title, stage: q.stageLabel, step: q.stage, day, units, deadline: q.deadline,
      postDate: q.postDate, overdue: q.overdue, lane: q.lane, platform: q.platform, format: q.format,
      checked, required: checklist.length, reason: q.sendBacks?.at(-1)?.to === q.stage ? q.sendBacks.at(-1).reason : "" };
  });
}

export async function deskSummary(user, requestedRole) {
  const role = isBoss(user) && ROLE_KEYS.includes(requestedRole) ? requestedRole : user.role;
  const today = todayIST();
  const week = mondayOf(today);
  const start = addDays(today, -29);
  const [s, people] = await Promise.all([getSettings(), isBoss(user) ? User.find({ role }).select("_id").lean() : []]);
  const creators = isBoss(user) ? people.map(p => p._id) : [user._id];
  const [queue, rules, history, library, plans, shoots, consent, keywordsToday, live] = await Promise.all([
    queueFor(role, s),
    PlaybookRule.find({ required: true, active: true, status: "approved" }).select("step platform formats").lean(),
    ContentItem.find({ $or: [{ updatedAt: { $gte: new Date(start + "T00:00:00+05:30") } }, { postDate: { $gte: start } }, { stage: { $ne: "done" } }] })
      .select("title format platform postDate files scriptLink done doctorReview approvals sendBacks route deadlines stage").lean(),
    LibraryItem.find({ kind: { $in: ["idea", "research"] }, $or: [{ deskRole: role }, { deskRole: null, createdBy: { $in: creators } }] })
      .select("kind text type link why action format platform createdAt status").sort("-createdAt").limit(500).lean(),
    MonthlyPlan.find().sort("-month").limit(2).select("month status").lean(),
    ["video", "med", "head"].includes(role) ? ContentItem.find({ stage: "shoot" }).sort("postDate").select("title postDate deadlines work.shoot").lean() : [],
    role === "med" ? Testimonial.countDocuments({ consent: "Verify" }) : 0,
    role === "seo" ? Keyword.countDocuments({ addedBy: { $in: creators }, createdAt: { $gte: new Date(today + "T00:00:00+05:30") } }) : 0,
    role === "perf" ? Ad.countDocuments({ stage: { $in: ["Testing", "Scaling"] } }) : 0,
  ]);
  const capacity = Math.max(1, Number(s.dailyCapacity?.[role]) || 6);
  const plan = planWork(queue, s, capacity, today, rules);
  const completed = [];
  const files = [];
  let returns = 0;
  for (const item of history) {
    const owned = step => stepOwner(item, step, s) === role;
    const performed = done => creators.some(id => String(id) === String(done.by));
    if (!item.route?.some(owned) && !owned(item.stage) && !Object.values(item.done || {}).some(performed)) continue;
    const piece = { _id: item._id, title: item.title, postDate: item.postDate, platform: item.platform, format: item.format };
    for (const [step, done] of Object.entries(item.done || {})) {
      if (!(done.by ? performed(done) : owned(step)) || !done.at || todayIST(done.at) < start) continue;
      completed.push({ ...piece, step, stage: STEP_LABEL[step], day: todayIST(done.at), deadline: done.deadline, onTime: done.onTime });
    }
    for (const [type, link] of Object.entries({ ...item.files, script: item.files?.script || item.scriptLink })) {
      if (link) files.push({ ...piece, type, link });
    }
    returns += (item.sendBacks || []).filter(b => b.at && todayIST(b.at) >= start && owned(b.to)).length;
  }
  const extra = { consent, keywordsToday, live, editorSeparate: !!s.editorSeparate, shoots: shoots.map(i => ({
    _id: i._id, title: i.title, postDate: i.postDate, deadline: i.deadlines?.shoot, work: i.work?.shoot || {},
  })) };
  return { role, queue, plan, capacity, date: today, week, completed, returns, files, library, extra, plans,
    deadlines: s.stepDays, overdue: plan.filter(q => q.overdue).length, today: plan.filter(p => p.day === today),
    sentBack: queue.filter(q => q.sendBacks?.at(-1)?.to === q.stage) };
}
