import mongoose from "mongoose";
import { createHmac, timingSafeEqual } from "node:crypto";
import Ad from "../models/Ad.js";
import Alert from "../models/Alert.js";
import Campaign from "../models/Campaign.js";
import ContentItem from "../models/ContentItem.js";
import DailyChannel from "../models/DailyChannel.js";
import EodReport from "../models/EodReport.js";
import Event from "../models/Event.js";
import Experiment from "../models/Experiment.js";
import Insight from "../models/Insight.js";
import Keyword from "../models/Keyword.js";
import KpiLog from "../models/KpiLog.js";
import LibraryItem from "../models/LibraryItem.js";
import MonthlyPlan from "../models/MonthlyPlan.js";
import Partner from "../models/Partner.js";
import PerformanceEntry from "../models/PerformanceEntry.js";
import PlatformWeek from "../models/PlatformWeek.js";
import Proposal from "../models/Proposal.js";
import SeoItem from "../models/SeoItem.js";
import Setting from "../models/Setting.js";
import StudioPiece from "../models/StudioPiece.js";
import TaskAssigned from "../models/TaskAssigned.js";
import TaskCheck from "../models/TaskCheck.js";
import Testimonial from "../models/Testimonial.js";
import TrackingItem from "../models/TrackingItem.js";
import { Segment, Competitor } from "../models/Strategy.js";
import * as leads from "../models/LeadWorkspace.js";
import { groups, records } from "../models/Publishing.js";
import AuditLog from "../models/AuditLog.js";
import { sampleChannelDays } from "../config/sampleData.js";
import { operatingSamples } from "../config/operatingSamples.js";
import { todayIST } from "../utils/dates.js";
import { httpError } from "../utils/validators.js";
import { invalidateSettings } from "./settingsService.js";

// Keep credentials, permission grants, compliance rules, task definitions,
// immutable logs, job history and the other CRM modules outside this boundary.
const models = [
  Ad,
  Alert,
  Campaign,
  ContentItem,
  DailyChannel,
  EodReport,
  Event,
  Experiment,
  Insight,
  Keyword,
  KpiLog,
  LibraryItem,
  MonthlyPlan,
  Partner,
  PerformanceEntry,
  PlatformWeek,
  Proposal,
  SeoItem,
  Setting,
  StudioPiece,
  TaskAssigned,
  TaskCheck,
  Testimonial,
  TrackingItem,
  Segment,
  Competitor,
  ...Object.values(leads),
  ...Object.values(records),
];
const settingsKeys = ["marketing", "strategyGuide", ...Object.keys(groups).map((page) => "publishing_" + page)];
function scope(model) {
  if (model === Setting) return { key: { $in: settingsKeys } };
  if (model === LibraryItem) return { kind: { $ne: "voice" } };
  return {};
}
const { EJSON } = mongoose.mongo.BSON;
// Mongoose 7 returns the commit response, not the callback's value.
async function transaction(fn, options) {
  let value;
  await mongoose.connection.transaction(async (session) => {
    value = await fn(session);
  }, options);
  return value;
}
const version = "manovaidya-marketing-v1";
const signature = (purpose, data) => {
  const secret = process.env.MARKETING_BACKUP_KEY || process.env.JWT_SECRET;
  if (!secret) throw httpError(503, "Marketing backup key is unavailable.");
  return createHmac("sha256", secret)
    .update(JSON.stringify([version, mongoose.connection.name, purpose, data]))
    .digest("hex");
};
function valid(value, expected) {
  return (
    typeof value === "string" &&
    /^[a-f0-9]{64}$/.test(value) &&
    timingSafeEqual(Buffer.from(value, "hex"), Buffer.from(expected, "hex"))
  );
}
async function snapshot(session) {
  const data = {};
  for (const model of models) {
    const rows = await model.collection.find(scope(model), { session }).sort({ _id: 1 }).toArray();
    data[model.modelName] = EJSON.serialize(rows);
  }
  return data;
}
const count = (data) => Object.values(data).reduce((n, rows) => n + rows.length, 0);
export async function exportWorkspace() {
  const data = await transaction((session) => snapshot(session), { readConcern: { level: "snapshot" } });
  const payload = { version, createdAt: new Date().toISOString(), records: count(data), data };
  if (Buffer.byteLength(JSON.stringify(payload)) > 40 * 1024 * 1024)
    throw httpError(413, "Workspace exceeds the 40 MB JSON limit. Use a database backup.");
  return { ...payload, signature: signature("backup", payload), revision: signature("revision", data) };
}
function verifyBackup(file) {
  if (file?.version !== version || !file.data)
    throw httpError(422, "Choose a Marketing OS JSON export from this workspace.");
  const { version: v, createdAt, records: n, data } = file;
  if (!valid(file.signature, signature("backup", { version: v, createdAt, records: n, data })))
    throw httpError(422, "This backup was modified or belongs to a different workspace.");
  if (Object.keys(data).length !== models.length || models.some((m) => !Array.isArray(data[m.modelName])))
    throw httpError(422, "Backup version does not match the current Marketing tables.");
  return data;
}
function starter(model) {
  if (model === DailyChannel)
    return sampleChannelDays(todayIST()).map((r) => ({ ...r, source: "manual", sample: true }));
  const key = Object.keys(operatingSamples).find((k) => records[k] === model);
  return key ? operatingSamples[key].map((r, i) => ({ ...r, seedKey: "os-" + key + "-" + i })) : [];
}
async function log(session, user, action, label) {
  await AuditLog.create(
    [{ user: user._id, userName: user.name, role: user.role, action, entity: "marketing_data", label }],
    { session },
  );
}
export async function replaceWorkspace(user, { action, revision, backup, confirm }) {
  if (!["reset", "import"].includes(action) || confirm !== action)
    throw httpError(400, "Confirm the requested change first.");
  const data = action === "import" ? verifyBackup(backup) : null;
  const result = await transaction(
    async (session) => {
      const current = await snapshot(session);
      if (!valid(revision, signature("revision", current)))
        throw httpError(409, "The workspace changed. Download a fresh backup and confirm again.");
      let written = 0;
      for (const model of models) {
        const old = current[model.modelName];
        const rows = data
          ? EJSON.deserialize(data[model.modelName])
          : starter(model).map((item, i) => {
              const at = new Date(Date.now() + i);
              const doc = new model({ ...item, createdAt: at, updatedAt: at });
              const error = doc.validateSync();
              if (error) throw error;
              return doc.toObject({ flattenMaps: true });
            });
        if (old.length) await model.collection.deleteMany(scope(model), { session });
        if (rows.length) await model.collection.insertMany(rows, { session });
        written += rows.length;
      }
      await log(session, user, action, written + " Marketing records loaded");
      return { written };
    },
    { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } },
  );
  invalidateSettings();
  return result;
}

const samples = [
  [DailyChannel, { sample: true, "corrections.0": { $exists: false } }],
  [
    Campaign,
    {
      $or: [
        { sample: true },
        { extId: /^demo-lead-hub-\d+$/ },
        { extId: { $in: ["demo-first-visit-meta", "demo-first-visit-google"] } },
      ],
    },
  ],
  [
    Proposal,
    {
      $or: [
        { sample: true },
        { "ref.model": "Campaign", "ref.id": /^demo-lead-hub-\d+$/ },
        { title: "[DEMO] First Visit | Increase winning creative budget", kind: "budget", amount: 1400 },
      ],
    },
  ],
];
export async function sampleStatus() {
  const [days, campaigns, proposals] = await Promise.all([
    DailyChannel.distinct("date", samples[0][1]),
    ...samples.slice(1).map(([model, filter]) => model.collection.countDocuments(filter)),
  ]);
  return { days: days.length, campaigns, proposals };
}
export async function clearSamples(user) {
  return transaction(async (session) => {
    let removed = 0;
    for (const [model, filter] of samples)
      removed += (await model.collection.deleteMany(filter, { session })).deletedCount;
    await log(session, user, "clear_sample", removed + " sample rows removed");
    return { removed };
  });
}
