import express from "express";
import mongoose from "mongoose";
import { isBoss, requirePage } from "../middleware/access.js";
import User from "../models/User.js";
import Entry from "../models/PerformanceEntry.js";
import TaskAssigned from "../models/TaskAssigned.js";
import TaskTemplate from "../models/TaskTemplate.js";
import EodReport from "../models/EodReport.js";
import { audit } from "../services/auditService.js";
import { scorecard } from "../services/kpiService.js";
import { ranges, summary } from "../services/scoreView.js";
import { average, performanceIndex, progress, quarterOf, weights } from "../services/performanceService.js";
import { getSettings, saveSettings } from "../services/settingsService.js";
import { addDays, todayIST } from "../utils/dates.js";
import { asyncHandler as h } from "../utils/asyncHandler.js";
import { httpError } from "../utils/validators.js";
import { workspaceFields, writeField, charterStart, taskTime } from "../services/performanceWorkspace.js";
import DailyChannel from "../models/DailyChannel.js";
import { can } from "../services/accessService.js";

const router = express.Router();
const check = (ok, message, status = 422) => {
  if (!ok) throw httpError(status, message);
};
const own = (req, id) => String(req.user._id) === String(id);
const text = (value) => (typeof value === "string" ? value.trim() : "");
const number = (v) => {
  check((typeof v === "number" || text(v)) && Number.isFinite(Number(v)), "Enter a valid number.");
  return Number(v);
};
const same = (a, b) => String(a) === String(b);
const canManage = (req, personId) => isBoss(req.user) && !own(req, personId);
export const canSeePerson = (viewer, person) =>
  same(viewer._id, person._id) || (isBoss(viewer) && person.role !== "owner");
async function getPerson(req, id) {
  check(mongoose.isObjectIdOrHexString(id), "Invalid person.");
  const person = await User.findOne({ _id: id, isActive: true }).select("role email").lean();
  check(person && canSeePerson(req.user, person), "Not available for this account.", 403);
  return person;
}

router.get(
  "/",
  requirePage("perfos"),
  h(async (req, res) => {
    const today = todayIST();
    const workspace = req.query.workspace === "true";
    const from = addDays(today, workspace ? -99 : -29);
    const leader = isBoss(req.user) && req.query.self !== "true";
    const scope = leader ? { role: { $ne: "owner" } } : { _id: req.user._id };
    if (workspace && req.user.role === "owner" && leader) {
      scope.$or = [{ role: scope.role }, { _id: req.user._id }];
      delete scope.role;
    }
    const users = await User.find({ isActive: true, ...scope })
      .select("name email role title createdAt")
      .sort("name")
      .lean();
    const ids = users.map((u) => u._id);
    const roles = users.map((u) => u.role);
    const [settings, directory, tasks, reports, entries, templates, sharedGoals] = await Promise.all([
      getSettings(),
      mongoose.connection.db
        .collection("hremployees")
        .find(
          {
            email: { $in: users.map((u) => u.email).filter(Boolean) },
            status: { $in: ["active", "probation", "notice_period"] },
          },
          { projection: { _id: 0, email: 1, department: 1, designation: 1 } },
        )
        .toArray(),
      TaskAssigned.find({
        $or: [{ ownerUser: { $in: ids } }, { ownerUser: null, ownerRole: { $in: roles } }],
        $and: [{ $or: [{ done: false }, { dueDate: { $gte: from } }] }],
      })
        .sort("done dueDate")
        .lean(),
      EodReport.find({ user: { $in: ids }, date: { $gte: from } })
        .sort("-date")
        .lean(),
      Entry.find({ person: { $in: ids }, ...(req.user.role === "head" ? { kind: { $ne: "incentive" } } : {}) })
        .sort("-createdAt")
        .lean(),
      TaskTemplate.find({ ownerRole: { $in: roles }, active: true })
        .select("ownerRole frequency text proof group")
        .lean(),
      Entry.find({ kind: "okr", scope: "department", quarter: quarterOf(today) })
        .select("department results")
        .lean(),
    ]);
    const people = [];
    for (const user of users) {
      const match = directory.filter((d) => d.email === user.email);
      const hr = match.length === 1 ? match[0] : null;
      const department = hr?.department || "Marketing";
      const card = await scorecard(user, "m");
      const personal = entries.filter((e) => same(e.person, user._id));
      const departmentGoals = sharedGoals.filter((e) => e.department === department);
      const personTasks = tasks.filter((t) => (t.ownerUser ? same(t.ownerUser, user._id) : t.ownerRole === user.role));
      const personReports = reports.filter((r) => same(r.user, user._id));
      const metrics = performanceIndex({
        card,
        tasks: personTasks,
        reports: personReports,
        entries: personal,
        departmentGoals,
        today,
        settings,
        joined: user.createdAt ? todayIST(user.createdAt) : from,
      });
      metrics.departmentProgress = average(departmentGoals.map(progress));
      people.push({
        ...card.user,
        department,
        title: hr?.designation || user.title,
        linked: !!hr,
        card,
        metrics,
        ...(workspace && { joined: user.createdAt }),
      });
    }
    const records = entries.map((e) => ({
      ...e,
      ...(e.kind === "okr" ? { progress: Math.round(progress(e)) } : {}),
      ...(e.kind === "warning" && e.status === "open" && todayIST(e.createdAt) <= addDays(today, -90)
        ? { status: "expired" }
        : {}),
    }));
    const authors = workspace
      ? await User.find({ _id: { $in: [...tasks, ...entries].map((r) => r.createdBy).filter(Boolean) } })
          .select("name")
          .lean()
      : [];
    const extra = workspace
      ? {
          names: Object.fromEntries(authors.map((person) => [String(person._id), person.name])),
          charterStart: await charterStart(),
          fields: await workspaceFields(req.user, ids),
          daily: can(req.access, "track")
            ? await DailyChannel.aggregate([
                { $match: { date: { $gte: addDays(today, -3), $lte: today } } },
                {
                  $group: {
                    _id: "$date",
                    leads: { $sum: "$leads" },
                    spend: { $sum: "$spend" },
                    qleads: { $sum: "$qualified" },
                    patients: { $sum: "$patients" },
                  },
                },
              ])
            : [],
        }
      : {};
    res.json({
      success: true,
      data: {
        ...extra,
        today,
        quarter: quarterOf(today),
        people,
        entries: records,
        tasks,
        reports,
        templates,
        weights: settings.performanceWeights || weights,
        growthCap: settings.growthCap || 25,
        deadline: settings.eodDueTime,
      },
    });
  }),
);

router.put(
  "/workspace",
  requirePage("perfos", "e"),
  h(async (req, res) => {
    if (req.body.person !== "global") await getPerson(req, req.body.person);
    const revision = await writeField(req);
    await audit(req, "edit", "performance_workspace", { id: req.body.person, label: req.body.kind });
    res.json({ success: true, data: { revision } });
  }),
);

router.post(
  "/reports",
  requirePage("perfos", "e"),
  requirePage("myday", "e"),
  h(async (req, res) => {
    const { date, done, blockers, plan } = req.body;
    const today = todayIST();
    check(
      Array.from({ length: 4 }, (_, i) => addDays(today, -i)).includes(date) && text(plan),
      "Choose a recent report date and enter the next priority.",
    );
    const deadline = (await getSettings()).eodDueTime || "19:30";
    const submittedAt = new Date();
    const item = await EodReport.findOneAndUpdate(
      { user: req.user._id, date },
      {
        role: req.user.role,
        done: text(done) || "Daily report",
        blockers: text(blockers),
        plan: text(plan),
        submittedAt,
        late: submittedAt.getTime() > Date.parse(date + "T" + deadline + ":59+05:30"),
      },
      { new: true, upsert: true, runValidators: true },
    );
    await audit(req, "create", "eod_report", { id: item._id });
    res.json({ success: true, data: { item } });
  }),
);

router.delete(
  "/entries/:id",
  requirePage("perfos", "e"),
  h(async (req, res) => {
    const item = await Entry.findById(req.params.id);
    check(item, "Entry not found.", 404);
    await getPerson(req, item.person);
    check(
      (item.kind === "okr" && (isBoss(req.user) || (own(req, item.person) && item.scope === "individual"))) ||
        (item.kind === "growth" && item.status === "pending" && own(req, item.createdBy)),
      "This entry cannot be removed.",
      403,
    );
    await item.deleteOne();
    await audit(req, "delete", "performance_" + item.kind, { before: item });
    res.json({ success: true, data: { id: item._id } });
  }),
);

router.patch(
  "/tasks/:id/extension",
  requirePage("perfos", "e"),
  requirePage("myday", "e"),
  h(async (req, res) => {
    const item = await TaskAssigned.findById(req.params.id);
    check(item && !item.done, "Open task not found.", 404);
    const mine = item.ownerUser ? own(req, item.ownerUser) : item.ownerRole === req.user.role;
    const { decision, date, reason } = req.body;
    if (decision) {
      check(isBoss(req.user) && !mine, "A different manager must decide this request.", 403);
      check(item.extension?.status === "pending" && ["approved", "declined"].includes(decision), "No pending request.");
      if (decision === "approved") item.dueDate = item.extension.date;
      item.extension.status = decision;
    } else {
      check(mine, "Only the assignee can request more time.", 403);
      const clock = date === item.dueDate && (await taskTime(req.user._id, item._id));
      const laterToday =
        date === item.dueDate &&
        Number.isFinite(req.body.newDue) &&
        Number.isFinite(new Date(req.body.newDue).getTime()) &&
        todayIST(new Date(req.body.newDue)) === date &&
        req.body.newDue > (clock?.due || Date.parse(date + "T19:30:00+05:30"));
      check(
        /^\d{4}-\d\d-\d\d$/.test(date) &&
          Number.isFinite(Date.parse(date)) &&
          new Date(date).toISOString().slice(0, 10) === date &&
          (date > item.dueDate || laterToday) &&
          text(reason),
        "Provide a later date and reason.",
      );
      item.extension = { date, reason: text(reason), status: "pending" };
    }
    await item.save();
    await audit(req, "edit", "task_extension", { id: item._id, label: item.extension.status });
    res.json({ success: true, data: { item } });
  }),
);

router.post(
  "/entries",
  requirePage("perfos", "e"),
  h(async (req, res) => {
    const b = req.body;
    const person = await getPerson(req, b.person);
    const manager = canManage(req, person._id);
    check(
      (manager && b.kind !== "growth") || (own(req, person._id) && ["okr", "growth"].includes(b.kind)),
      "This action is not available for this person.",
      403,
    );
    const data = {
      person: person._id,
      createdBy: req.user._id,
      kind: b.kind,
      title: text(b.title),
      notes: text(b.notes),
      evidence: text(b.evidence),
    };
    check(data.title, "Enter a title.");
    if (b.kind === "okr") {
      data.scope = manager && ["department", "company"].includes(b.scope) ? b.scope : "individual";
      data.quarter = quarterOf(todayIST());
      if (data.scope === "department") {
        const matches = person.email
          ? await mongoose.connection.db
              .collection("hremployees")
              .find(
                {
                  email: person.email,
                  status: { $in: ["active", "probation", "notice_period"] },
                },
                { projection: { department: 1 } },
              )
              .limit(2)
              .toArray()
          : [];
        data.department = (matches.length === 1 && matches[0].department) || "Marketing";
      }
      check(Array.isArray(b.results) && b.results.length > 0 && b.results.length <= 3, "Add one to three key results.");
      data.results = b.results.map((r) => {
        const start = number(r.start),
          target = number(r.target);
        check(start !== target && text(r.name), "Each result needs a name and a target different from its start.");
        return { name: text(r.name), start, target, current: r.current == null ? start : number(r.current) };
      });
      const count = await Entry.countDocuments({
        kind: "okr",
        scope: data.scope,
        person: data.person,
        quarter: data.quarter,
      });
      check(count < 3, "This person already has three objectives at this level this quarter.");
    } else if (b.kind === "growth") {
      check(data.evidence, "Add evidence for this contribution.");
      check(
        ["Idea", "Improvement", "Skill", "Teaching", "Initiative"].includes(b.category),
        "Choose a contribution type.",
      );
      data.category = b.category;
      data.status = "pending";
    } else if (b.kind === "feedback") {
      check(data.notes && data.evidence, "Include the behaviour and its impact.");
      data.status = "sent";
    } else if (b.kind === "warning") {
      check(data.evidence && data.notes, "Evidence and an improvement plan are required.");
      data.level = number(b.level);
      check(
        [1, 2, 3].includes(data.level) || (req.user.role === "owner" && data.level === 4),
        "Choose a warning level.",
      );
      data.status = "open";
    } else if (b.kind === "review") {
      check(data.notes, "Record the review outcome.");
      data.behaviour = number(b.behaviour);
      if (b.rating != null) {
        data.rating = number(b.rating);
        check(Number.isInteger(data.rating) && data.rating >= 1 && data.rating <= 5, "Rate from 1 to 5.");
        data.decision = text(b.decision);
        check(
          ["Continue", "Increment recommended", "Hold", "Improvement plan", "Promotion discussion"].includes(
            data.decision,
          ),
          "Choose a decision.",
        );
        data.well = text(b.well);
        data.gaps = text(b.gaps);
        data.nextReview = text(b.nextReview);
        if (data.nextReview)
          check(
            /^\d{4}-\d\d-\d\d$/.test(data.nextReview) &&
              Number.isFinite(Date.parse(data.nextReview)) &&
              addDays(data.nextReview, 0) === data.nextReview &&
              data.nextReview >= todayIST(),
            "Choose a valid next review date.",
          );
        const { from, to, overall, score, checklist } = await summary(
          person,
          ranges(b.period)[0],
          (await getSettings()).scoreChecklistWeight ?? 40,
        );
        data.snapshot = { from, to, overall, score, checklist };
      }
      if (req.user.role === "owner" && b.hike != null && b.hike !== "") data.hike = number(b.hike);
    } else if (b.kind === "incentive") {
      check(req.user.role === "owner", "Only the Owner can set variable pay.", 403);
      data.amount = number(b.amount);
      data.month = todayIST().slice(0, 7);
    } else throw httpError(422, "Unknown record type.");
    const item = await Entry.create(data);
    await audit(req, "create", "performance_" + item.kind, { id: item._id, label: item.kind });
    res.status(201).json({ success: true, data: { item } });
  }),
);

router.patch(
  "/entries/:id",
  requirePage("perfos", "e"),
  h(async (req, res) => {
    const item = await Entry.findById(req.params.id);
    check(item, "Record not found.", 404);
    const person = await getPerson(req, item.person);
    const manager = canManage(req, person._id);
    const b = req.body;
    if (item.kind === "okr") {
      check(
        manager || (own(req, item.person) && item.scope === "individual"),
        "Only the goal owner or manager can update this.",
        403,
      );
      check(Array.isArray(b.values) && b.values.length === item.results.length, "Enter each result.");
      item.results.forEach((r, i) => {
        r.current = number(b.values[i]);
      });
    } else if (item.kind === "growth" && manager && item.status === "pending" && !own(req, item.createdBy)) {
      check(["approved", "rejected"].includes(b.status), "Choose a decision.");
      item.status = b.status;
      item.points = b.status === "approved" ? number(b.points) : 0;
      item.reviewedBy = req.user._id;
    } else if (["feedback", "warning"].includes(item.kind) && own(req, item.person) && !item.acknowledgedAt) {
      item.acknowledgedAt = new Date();
      item.response = text(b.response);
      if (item.kind === "feedback") item.status = "acknowledged";
    } else if (
      manager &&
      ["warning", "feedback"].includes(item.kind) &&
      item.status !== "closed" &&
      b.status === "closed"
    ) {
      item.status = "closed";
      item.reviewedBy = req.user._id;
    } else throw httpError(403, "This action is not available.");
    await item.save();
    await audit(req, "edit", "performance_" + item.kind, { id: item._id, label: item.kind });
    res.json({ success: true, data: { item } });
  }),
);

router.put(
  "/rules",
  requirePage("perfos", "e"),
  requirePage("settings", "e"),
  h(async (req, res) => {
    check(req.user.role === "owner", "Only the Owner can edit rules.", 403);
    const performanceWeights = Object.fromEntries(Object.keys(weights).map((k) => [k, number(req.body[k])]));
    const values = Object.values(performanceWeights);
    check(
      values.every((v) => v >= 0) && Math.abs(values.reduce((a, b) => a + b, 0) - 100) < 0.0001,
      "Weights must total 100%.",
    );
    const growthCap = number(req.body.growthCap);
    check(growthCap > 0, "Growth target must be positive.");
    await saveSettings({ performanceWeights, growthCap }, req.user._id);
    await audit(req, "edit", "performance_rules", { after: { performanceWeights, growthCap } });
    res.json({ success: true, data: { performanceWeights, growthCap } });
  }),
);
export default router;
