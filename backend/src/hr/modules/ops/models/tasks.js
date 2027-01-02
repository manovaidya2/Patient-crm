const mongoose = require('mongoose');

const { Schema } = mongoose;
const model = (name, schema) => mongoose.models[name] || mongoose.model(name, schema);
const ref = (to) => ({ type: Schema.Types.ObjectId, ref: to, default: null });

// A recurring task of the HR team (My Day). forLevel: 'staff' = the HR role, 'admin' = the HR Admin.
// Switched off instead of deleted, so old ticks keep their task.
const HrOpsTask = model('HrOpsTask', new Schema({
  key: { type: String, trim: true, default: '' }, // seeded rows: their library key
  text: { type: String, trim: true, required: true, maxlength: 600 },
  freq: { type: String, enum: ['d', 'w', 'm'], default: 'd' },
  group: { type: String, trim: true, maxlength: 60, default: 'General' },
  proof: { type: String, enum: ['none', 'number', 'link', 'note', 'keywords', 'file'], default: 'note' },
  auto: { type: String, trim: true, default: '' },
  forLevel: { type: String, enum: ['staff', 'admin'], default: 'staff' },
  order: { type: Number, default: 0 },
  active: { type: Boolean, default: true },
  createdByName: { type: String, trim: true, default: '' },
  updatedByName: { type: String, trim: true, default: '' },
}, { timestamps: true, collection: 'hr_ops_tasks' }).index({ key: 1 }, { unique: true, partialFilterExpression: { key: { $gt: '' } } }));

// One tick of a task by one person for one period (day 'YYYY-MM-DD', week 'W<monday>', month 'YYYY-MM'), with its
// proof. verdict: system (ticked by the system) | auto (accepted) | pending (spot check) | pass | fail.
// A failed check keeps the record (undone) so the history and the trust score stay.
const HrOpsTick = model('HrOpsTick', new Schema({
  task: { type: Schema.Types.ObjectId, ref: 'HrOpsTask', required: true },
  taskText: { type: String, trim: true, default: '' },
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  userName: { type: String, trim: true, default: '' },
  period: { type: String, required: true },
  day: { type: String, required: true },
  at: { type: Date, default: Date.now },
  proofType: { type: String, default: 'none' },
  proof: { type: String, trim: true, default: '' },
  file: { type: String, default: '' },
  fileName: { type: String, default: '' },
  verdict: { type: String, enum: ['system', 'auto', 'pending', 'pass', 'fail'], default: 'auto' },
  why: { type: String, trim: true, default: '' },
  burst: { type: Boolean, default: false },
  verifiedByName: { type: String, trim: true, default: '' },
  verifiedBy: ref('User'),
  verifiedAt: { type: Date, default: null },
  verifyNote: { type: String, trim: true, maxlength: 500, default: '' },
  undone: { type: Boolean, default: false },
}, { collection: 'hr_ops_ticks' })
  .index({ task: 1, user: 1, period: 1 }, { unique: true })
  .index({ user: 1, day: 1 })
  .index({ verdict: 1, at: -1 }));

// End-of-day report: one per person per day (changed again the same day if needed).
const HrOpsEod = model('HrOpsEod', new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  userName: { type: String, trim: true, default: '' },
  day: { type: String, required: true },
  done: { type: String, trim: true, maxlength: 2000, required: true },
  blockers: { type: String, trim: true, maxlength: 1000, default: '' },
  tomorrow: { type: String, trim: true, maxlength: 1000, default: '' },
  at: { type: Date, default: Date.now },
  // What the system itself counted of that day when the report was sent (dayReport.js): checklist, attendance,
  // floor rounds, calls, assigned tasks and the actions in the Activity Log. Kept as it was at that moment.
  summary: { type: Schema.Types.Mixed, default: null },
}, { collection: 'hr_ops_eods' }).index({ user: 1, day: 1 }, { unique: true }).index({ day: -1 }));

// A one-off task given to someone in the HR team (My Day and HR Team Work, "Assigned tasks"). The person moves its
// progress from 0 to 100% with a note each time; 100% = done. Every move is kept in `updates`.
const HrOpsTodo = model('HrOpsTodo', new Schema({
  text: { type: String, trim: true, required: true, maxlength: 500 },
  assignee: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  assigneeName: { type: String, trim: true, default: '' },
  due: { type: String, default: '' },
  priority: { type: String, enum: ['Normal', 'High'], default: 'Normal' },
  status: { type: String, enum: ['open', 'done', 'cancelled'], default: 'open' },
  doneAt: { type: Date, default: null },
  progress: { type: Number, min: 0, max: 100, default: 0 },
  startedAt: { type: Date, default: null },
  updates: [{ _id: false, at: { type: Date, default: Date.now }, byName: { type: String, trim: true, default: '' }, progress: { type: Number, default: 0 }, note: { type: String, trim: true, maxlength: 300, default: '' } }],
  createdBy: ref('User'),
  createdByName: { type: String, trim: true, default: '' },
  updatedByName: { type: String, trim: true, default: '' },
}, { timestamps: true, collection: 'hr_ops_todos' }).index({ assignee: 1, status: 1 }));

// The ops module's own settings (one record, key 'main'): spot-check share, call target, scorecard weights and the
// hidden secret that picks the surprise-check times.
const HrOpsConfig = model('HrOpsConfig', new Schema({
  key: { type: String, required: true, unique: true, default: 'main' },
  secret: { type: String, default: '' },
  verifyPct: { type: Number, min: 0, max: 100, default: 20 },
  callTarget: { type: Number, min: 1, max: 500, default: 20 },
  wChecklist: { type: Number, min: 0, max: 100, default: 40 },
  wKpi: { type: Number, min: 0, max: 100, default: 60 },
  scoreFrom: { type: String, default: '' },
  updatedByName: { type: String, trim: true, default: '' },
}, { timestamps: true, collection: 'hr_ops_config' }));

module.exports = { HrOpsTask, HrOpsTick, HrOpsEod, HrOpsTodo, HrOpsConfig };
