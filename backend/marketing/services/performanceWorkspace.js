import mongoose from "mongoose";
import { can } from "./accessService.js";
import { isBoss } from "../middleware/access.js";
import { httpError } from "../utils/validators.js";
import TaskAssigned from "../models/TaskAssigned.js";

// Only fields unique to Performance OS live here. Tasks, EODs and entries retain their CRM IDs.
const schema = new mongoose.Schema(
  {
    _id: String,
    person: String,
    kind: String,
    key: String,
    value: mongoose.Schema.Types.Mixed,
    revision: Number,
    updatedBy: mongoose.Schema.Types.ObjectId,
  },
  { timestamps: true },
);
const Field = mongoose.model("PerformanceWorkspaceField", schema);
const globalFields = ["rules", "roles"];
const ownerFields = ["profile", "decision", "pay", "lock"];
const managerFields = ["rating", "actual", "recommendation", "followup", "stage"];
const personalFields = ["self", "numbers", "objective", "taskTime", "charterTask"];
const kinds = [...globalFields, ...ownerFields, ...managerFields, ...personalFields];
const validKey = (s) => typeof s === "string" && /^[a-zA-Z0-9_|:-]{1,180}$/.test(s);
const allowedFields = {
  self: ["self", "ask"],
  recommendation: ["rec", "recNote"],
  decision: ["decision", "final", "decNote"],
  numbers: ["idea", "missed", "vals"],
  objective: ["note", "conf"],
  stage: ["stage", "rollout", "impact", "impactLevel", "rejReason"],
  followup: ["type", "kpi", "due", "result"],
  charterTask: ["deleted", "closedAt", "note", "ext", "blockedBy", "due"],
  taskTime: ["due", "ext", "sla", "blockedBy"],
};

export function validateField(req, kind, person, key, value) {
  const owner = req.user.role === "owner";
  const self = person === String(req.user._id);
  const manager = isBoss(req.user);
  if (
    !kinds.includes(kind) ||
    !validKey(key) ||
    !validKey(person) ||
    globalFields.includes(kind) !== (person === "global")
  )
    throw httpError(422, "Invalid performance field.");
  if (
    (globalFields.includes(kind) && (!owner || !can(req.access, "settings", "e"))) ||
    (ownerFields.includes(kind) && !owner) ||
    (managerFields.includes(kind) && !manager) ||
    (kind === "self" && !self) ||
    (kind === "numbers" && !self) ||
    (["taskTime", "charterTask", "numbers"].includes(kind) && !can(req.access, "myday", "e")) ||
    (!manager && !self)
  )
    throw httpError(403, "This change is not allowed.");
  if (
    allowedFields[kind] &&
    (!value ||
      typeof value !== "object" ||
      Array.isArray(value) ||
      Object.keys(value).some((k) => !allowedFields[kind].includes(k)))
  )
    throw httpError(422, "Unexpected performance field.");
  if (
    kind === "roles" &&
    (!Array.isArray(value) ||
      !value.length ||
      !value.every((r) => validKey(r?.id) && ["kpis", "tpls", "kras", "metrics"].every((k) => Array.isArray(r[k]))))
  )
    throw httpError(422, "Invalid role charter.");
  if (
    kind === "rules" &&
    (!Array.isArray(value?.workDays) ||
      !value.workDays.length ||
      !value.bands?.length ||
      !value.slabs?.length ||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(value.deadline))
  )
    throw httpError(422, "Invalid rules.");
  if (kind === "rating" && (!Number.isFinite(value) || value < 0 || value > 100 || self))
    throw httpError(422, "Invalid rating.");
  if (kind === "numbers" && (!value?.vals || !Object.values(value.vals).every((n) => Number.isFinite(n) && n >= 0)))
    throw httpError(422, "Invalid daily numbers.");
  if (kind === "charterTask" && (!key.startsWith(person + "|") || (!manager && value?.deleted)))
    throw httpError(403, "Invalid task update.");
  if (kind === "charterTask" && !value?.deleted) {
    if (
      !Number.isFinite(value?.due) ||
      (!value.closedAt && !value.ext) ||
      (value.closedAt && (typeof value.note !== "string" || !value.note.trim())) ||
      (value.ext &&
        (!["requested", "approved", "denied"].includes(value.ext.status) ||
          !Number.isFinite(value.ext.newDue) ||
          typeof value.ext.reason !== "string" ||
          !value.ext.reason.trim()))
    )
      throw httpError(422, "Please provide the required completion or extension details.");
  }
  if (kind === "taskTime" && !manager && value?.ext?.status !== "requested")
    throw httpError(403, "Only a manager can set a deadline.");
  if (kind === "stage" && self) throw httpError(403, "A different manager must review contributions.");
  if (kind === "pay" && (!Number.isFinite(value) || value < 0)) throw httpError(422, "Invalid pay.");
  if (value == null || JSON.stringify(value).length > 200000) throw httpError(422, "Invalid performance data.");
  const inspect = (obj, depth = 0) => {
    if (!obj || typeof obj !== "object") return;
    if (depth > 12) throw httpError(422, "Invalid nesting.");
    for (const [k, v] of Object.entries(obj)) {
      if (!validKey(k) || Object.hasOwn(Object.prototype, k) || k === "prototype")
        throw httpError(422, "Invalid field name.");
      inspect(v, depth + 1);
    }
  };
  inspect(value);
}

export async function workspaceFields(user, ids) {
  const hidden = user.role === "head" ? ["pay", "lock", "decision"] : [];
  return Field.find({ person: { $in: ["global", String(user._id), ...ids.map(String)] }, kind: { $nin: hidden } })
    .select("kind person key revision value createdAt")
    .lean();
}

export async function charterStart() {
  const first = await Field.findOne().sort("createdAt").select("createdAt").lean();
  return first?.createdAt || new Date();
}

export async function taskTime(person, key) {
  const row = await Field.findById(["taskTime", person, key].join("/")).lean();
  return row?.value;
}

export async function writeField(req) {
  const { kind, person, key, value, revision = 0 } = req.body;
  validateField(req, kind, person, key, value);
  const _id = [kind, person, key].join("/");
  if (!Number.isSafeInteger(revision) || revision < 0) throw httpError(422, "Invalid revision.");
  if (kind === "taskTime") {
    const task = mongoose.isObjectIdOrHexString(key) && (await TaskAssigned.findById(key).lean());
    if (
      !task ||
      (task.ownerUser ? String(task.ownerUser) !== person : !isBoss(req.user) && task.ownerRole !== req.user.role)
    )
      throw httpError(403, "Task is not assigned to this person.");
    if (!isBoss(req.user)) {
      if (task.extension?.status !== "pending") throw httpError(409, "No active request.");
      const existing = await taskTime(person, key);
      value.due = existing?.due;
      value.blockedBy = existing?.blockedBy;
      value.sla = existing?.sla;
    }
  }
  if (kind === "charterTask" && !value.deleted) {
    const existing = await Field.findById(_id).lean();
    const last = existing?.value;
    const mine = String(req.user._id) === person;
    if (last?.closedAt || last?.deleted) throw httpError(409, "This task is no longer open.");
    if (value.closedAt) {
      value.closedAt = Date.now();
      value.ext = last?.ext || null;
    } else if (value.ext.status === "requested") {
      if (!mine || value.ext.newDue <= value.due || last?.ext?.status === "requested")
        throw httpError(403, "Only the assignee can request a later deadline.");
    } else {
      if (!isBoss(req.user) || mine || last?.ext?.status !== "requested")
        throw httpError(403, "A different manager must decide the request.");
      value.ext = { ...last.ext, status: value.ext.status };
    }
    value.blockedBy = value.ext?.status === "approved" ? value.ext.blockedBy || null : null;
  }
  if (kind === "lock" && revision) throw httpError(409, "This month is locked.");
  const row = { person, kind, key, value, updatedBy: req.user._id };
  try {
    const saved = await Field.findOneAndUpdate(
      { _id, revision },
      { $set: row, $inc: { revision: 1 } },
      { new: true, upsert: revision === 0, setDefaultsOnInsert: false },
    );
    if (saved) return saved.revision;
  } catch (err) {
    if (err.code !== 11000) throw err;
  }
  throw httpError(409, "This record changed. Reload the page before editing it again.");
}
