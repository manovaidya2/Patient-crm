// Daily Work & Reports: what is stored. Everything here is new (additive); no existing collection is changed.
//   DailySettings  one document: report times, the closed weekday.
//   DailyItem      a routine item of a role ("Physical file prepared") that staff tick or count by hand, for work
//                  the CRM does not record by itself.
//   DailyEntry     one person's tick / count of an item on one day, with the time of every change.
//   DailyWork      work a person did outside the CRM and wrote down: what, for whom, when, how long, with the proof.
//   DailyTask      a task the Admin, Manager or Doctor gave a person, with its deadline, the answer and the check.
//   DailyLeave     a day a person was away (marked by the Admin / Manager), so no report is asked from them.
//   DailyReport    the copy of one person's day at a report time (morning, midday: made by the system) or when they
//                  sent the end-of-day report; the manager's check is kept on it.
const mongoose = require('mongoose');

const { Schema } = mongoose;
const model = (name, schema) => mongoose.models[name] || mongoose.model(name, schema);
const ref = (name, extra = {}) => ({ type: Schema.Types.ObjectId, ref: name, default: null, ...extra });
const text = (max, extra = {}) => ({ type: String, trim: true, default: '', maxlength: max, ...extra });

const DailySettings = model('DailySettings', new Schema({
  key: { type: String, required: true, unique: true, default: 'main' },
  // The reports the system takes by itself during the day.
  slots: { type: [{ _id: false, key: String, label: String, time: String }], default: undefined },
  // The end-of-day report: due at `time`; sent more than `graceMinutes` after that, it is late.
  eod: { time: { type: String, default: '19:00' }, graceMinutes: { type: Number, default: 30, min: 0, max: 600 } },
  // Weekdays the clinic is closed (0 Sunday ... 6 Saturday): a report is not asked, but may be sent.
  weeklyOff: { type: [Number], default: [3] },
  updatedByName: text(100),
}, { timestamps: true, collection: 'daily_settings' }));

const DailyItem = model('DailyItem', new Schema({
  role: { type: String, required: true, index: true },
  label: text(160, { required: true }),
  hint: text(300),
  kind: { type: String, enum: ['tick', 'count'], default: 'tick' },
  order: { type: Number, default: 0 },
  isActive: { type: Boolean, default: true },
  createdByName: text(100),
  updatedByName: text(100),
}, { timestamps: true, collection: 'daily_items' }));

const entrySchema = new Schema({
  user: ref('User', { required: true }),
  day: { type: String, required: true },
  item: ref('DailyItem', { required: true }),
  done: { type: Boolean, default: false },
  count: { type: Number, default: 0, min: 0 },
  note: text(500),
  at: { type: Date, default: null },
  // Every change with its time, so "when was this ticked" is never lost.
  history: { type: [{ _id: false, at: Date, done: Boolean, count: Number }], default: [] },
}, { timestamps: true, collection: 'daily_entries' });
entrySchema.index({ user: 1, day: 1, item: 1 }, { unique: true });
const DailyEntry = model('DailyEntry', entrySchema);

const reviewStep = { _id: false, at: Date, byName: String, note: String };
const reportSchema = new Schema({
  user: ref('User', { required: true }),
  userName: text(100),
  role: { type: String, required: true },
  day: { type: String, required: true, index: true },
  // a slot key of the settings | 'eod' | 'close' (the whole day, taken by the system after midnight for the overview)
  slot: { type: String, required: true },
  slotLabel: text(60),
  auto: { type: Boolean, default: true },
  // The moment the numbers are as of (the report time), and when the copy was really made.
  asOf: { type: Date, required: true },
  takenAt: { type: Date, default: Date.now },
  // Work the CRM recorded: [{ key, label, group, count, tags: { name: n }, items: [{ at, title, detail, tag }], more }]
  numbers: { type: [Schema.Types.Mixed], default: [] },
  // The person's routine items: [{ item, label, kind, done, count, note, at }]
  routine: { type: [Schema.Types.Mixed], default: [] },
  // Work the person wrote down: [{ id, what, who, note, at, minutes, enteredAt, proof }]
  work: { type: [Schema.Types.Mixed], default: [] },
  // Their given tasks: { done: [{ id, title, createdAt, dueAt, doneAt, late, note, proof, byName }], open, overdue, openList }
  tasks: { type: Schema.Types.Mixed, default: null },
  // The headline numbers (rules.summaryOf), so a list or an overview does not have to read the records again.
  summary: { type: Schema.Types.Mixed, default: null },
  // The count sheet (sheet.js): every kind of work with to do / done / left / percent, and its total. Reports made
  // before the sheet was kept have none; it is then worked out from what they hold.
  sheet: { type: Schema.Types.Mixed, default: null },
  // Open work at that moment: { total, today, before, nodate, list: [{ group, page, title, detail, due ... }] },
  // or null when it could not be read then (never a made-up 0). Older reports have only { total, overdue }.
  pending: { type: Schema.Types.Mixed, default: null },
  // First and last recorded action of the day and how many: { first, last, actions }.
  activity: { type: Schema.Types.Mixed, default: null },

  // End-of-day only.
  remark: text(2000),
  sentAt: { type: Date, default: null },
  late: { type: Boolean, default: false },
  lateByMinutes: { type: Number, default: 0 },
  // '' waiting for the manager | verified | returned (sent back for changes)
  reviewState: { type: String, enum: ['', 'verified', 'returned'], default: '' },
  reviewNote: text(1000),
  reviewedBy: ref('User'),
  reviewedByName: text(100),
  reviewedAt: { type: Date, default: null },
  // The checker's flag on one entry. Without a `flag` (older marks) it is red. `back`: this entry was sent back;
  // `resentAt`: the person sent the report again after that, so the entry waits for a new look.
  marks: { type: [{ _id: false, key: String, label: String, note: String, byName: String, at: Date, flag: String, back: Boolean, resentAt: Date }], default: [] },
  // Each time it was sent back (the whole report, or only `entries` of it) and sent again.
  returns: { type: [{ ...reviewStep, resentAt: Date, whole: Boolean, entries: { type: [{ _id: false, key: String, label: String, note: String }], default: undefined } }], default: [] },
  // The copies before each resend (numbers, routine, remark, sentAt), so the first report is never lost.
  revisions: { type: [Schema.Types.Mixed], default: [] },
}, { timestamps: true, collection: 'daily_reports' });
reportSchema.index({ user: 1, day: 1, slot: 1 }, { unique: true });
reportSchema.index({ day: 1, slot: 1 });
const DailyReport = model('DailyReport', reportSchema);

// Files kept as proof, stored under uploads/daily (see upload.js).
const proofFiles = () => ({ type: [{ _id: false, url: String, name: String, mime: String }], default: [] });

const workSchema = new Schema({
  user: ref('User', { required: true }),
  day: { type: String, required: true },
  what: text(200, { required: true }),
  who: text(120), // for whom: a patient, a parent, a courier ...
  note: text(1000),
  at: { type: Date, required: true }, // when the work was done
  minutes: { type: Number, default: 0, min: 0, max: 720 },
  // The proof: files, or (without any) the details in `note`. Entries made before proof was asked may have neither.
  proof: proofFiles(),
  // Every earlier version with the time of the change; a removed entry is kept too.
  history: { type: [Schema.Types.Mixed], default: [] },
  removedAt: { type: Date, default: null },
}, { timestamps: true, collection: 'daily_work' });
workSchema.index({ user: 1, day: 1 });
const DailyWork = model('DailyWork', workSchema);

const taskSchema = new Schema({
  title: text(200, { required: true }),
  details: text(2000),
  who: text(120), // the patient / matter it is about
  urgent: { type: Boolean, default: false },
  assignee: ref('User', { required: true, index: true }),
  assigneeName: text(100),
  assigneeRole: text(40),
  givenBy: ref('User', { required: true }),
  givenByName: text(100),
  givenByRole: text(40),
  // The person wrote the task down themself (it was given by word of mouth) and named who gave it.
  selfAdded: { type: Boolean, default: false },
  dueAt: { type: Date, required: true },
  // open -> started -> done (waiting for the check) -> verified; sent back = open again with the reason; cancelled.
  status: { type: String, enum: ['open', 'started', 'done', 'verified', 'cancelled'], default: 'open', index: true },
  startedAt: { type: Date, default: null },
  doneAt: { type: Date, default: null },
  doneNote: text(2000),
  doneProof: proofFiles(),
  // The first time it was done after its deadline keeps it late, even if it is sent back and done again.
  late: { type: Boolean, default: false },
  // Each time it was sent back, with the answer and the proof that were not accepted.
  returns: { type: [{ ...reviewStep, redoneAt: Date, doneAt: Date, doneNote: String, doneProof: [{ _id: false, url: String, name: String, mime: String }] }], default: [] },
  verifiedAt: { type: Date, default: null },
  verifiedByName: text(100),
  verifyNote: text(1000),
  cancelledAt: { type: Date, default: null },
  cancelReason: text(500),
  // Every step with who and when, in words.
  log: { type: [{ _id: false, at: Date, byName: String, text: String }], default: [] },
}, { timestamps: true, collection: 'daily_tasks' });
taskSchema.index({ assignee: 1, status: 1, dueAt: 1 });
taskSchema.index({ createdAt: -1 });
const DailyTask = model('DailyTask', taskSchema);

const leaveSchema = new Schema({
  user: ref('User', { required: true }),
  day: { type: String, required: true },
  reason: text(200),
  byName: text(100),
}, { timestamps: true, collection: 'daily_leaves' });
leaveSchema.index({ user: 1, day: 1 }, { unique: true });
const DailyLeave = model('DailyLeave', leaveSchema);

// Green and Red Flags (the blueprint's quality events). A Green Flag is a record of good work, given by the Admin, the
// Manager or the Doctor. A Red Flag is a mistake: it is checked first and counts against the person only once it is
// confirmed with proof; then it is fixed and closed. A flag never changes any score by itself.
//   state  green: given | removed
//          red:   checking -> confirmed (fix to do) -> fixed (fix done, waiting for the close) -> closed;  or not_confirmed;  removed
const flagStep = { _id: false, at: Date, byName: String, note: String, proof: [{ _id: false, url: String, name: String, mime: String }] };
const flagSchema = new Schema({
  kind: { type: String, enum: ['green', 'red'], required: true },
  person: ref('User', { required: true }),
  personName: text(100),
  personRole: text(40),
  category: text(40), // green: initiative | safe_catch | good_service | improvement
  title: text(200, { required: true }), // what happened
  details: text(2000),
  who: text(120), // the patient or matter it is about
  day: { type: String, required: true }, // the day it happened
  proof: proofFiles(),
  // Raised from an entry of a daily report.
  source: { report: ref('DailyReport'), key: text(200), label: text(300) },
  // The Green Flag given with this Red Flag to whoever caught the mistake, and the Red Flag a safe-catch Green Flag is for.
  linked: ref('DailyFlag'),
  raisedBy: ref('User', { required: true }),
  raisedByName: text(100),
  raisedByRole: text(40),
  state: { type: String, enum: ['given', 'checking', 'confirmed', 'fixed', 'closed', 'not_confirmed', 'removed'], required: true },
  reply: { text: text(2000), at: { type: Date, default: null } }, // the person's side, before the decision
  decision: { type: flagStep, default: null }, // confirmed or not, with the reason and the proof
  fix: { what: text(1000), dueAt: { type: Date, default: null } }, // what has to be done so it does not happen again
  fixed: { type: flagStep, default: null }, // the person: the fix is done
  closed: { type: flagStep, default: null },
  removed: { type: flagStep, default: null },
  log: { type: [{ _id: false, at: Date, byName: String, text: String }], default: [] },
}, { timestamps: true, collection: 'daily_flags' });
flagSchema.index({ person: 1, day: -1 });
flagSchema.index({ kind: 1, state: 1, day: -1 });
flagSchema.index({ 'source.report': 1 });
const DailyFlag = model('DailyFlag', flagSchema);

module.exports = { DailySettings, DailyItem, DailyEntry, DailyReport, DailyWork, DailyTask, DailyLeave, DailyFlag };
