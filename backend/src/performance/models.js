// Performance (KRA & KPI): what is stored. Everything here is new (additive); no existing collection is changed.
//   PerfCard     the role card of one role: its KRAs, and under each KRA its KPIs with the target and the weight.
//                The Admin, the Manager and HR change it on the screen (asked 2026-12-21: "baad m kuch add karna ho
//                kra ya kpi ya kuch change karna pare to kar paye hr ya manager ya admin").
//   PerfScore    one person's scorecard of one month: what was counted, the card it was scored with, and the score.
//                A month that is over is kept as it was (`final`), so a later change of the card does not rewrite it.
//   PerfManual   the value of a KPI that is entered by hand, for one person and one month.
//   PerfReport   the monthly report of a month that is over: when it went to HR, and who has opened it. Its numbers
//                are the kept scorecards (PerfScore) of that month; nothing is copied.
const mongoose = require('mongoose');

const { Schema } = mongoose;
const model = (name, schema) => mongoose.models[name] || mongoose.model(name, schema);
const text = (max, extra = {}) => ({ type: String, trim: true, default: '', maxlength: max, ...extra });

// One KPI of a card.
//   source   auto: counted by the CRM (`measure` names what is counted, see measures.js) | manual: entered by hand each month
//   unit     number | percent        better   high: more is better | low: less is better
//   target   null until somebody sets it: a KPI without a target is shown, never scored
//   scored   false: only shown (a counter, like Red Flags), even when it has a target
//   allow    a "done in time" KPI only: the time allowed after the work came, as a place in rules.ALLOW (0 = the same day)
const kpiSchema = new Schema({
  id: { type: String, required: true },
  name: text(120, { required: true }),
  how: text(300),
  source: { type: String, enum: ['auto', 'manual'], default: 'auto' },
  measure: text(60),
  unit: { type: String, enum: ['number', 'percent'], default: 'number' },
  better: { type: String, enum: ['high', 'low'], default: 'high' },
  target: { type: Number, default: null },
  weight: { type: Number, default: 1, min: 0, max: 100 },
  scored: { type: Boolean, default: true },
  active: { type: Boolean, default: true },
  allow: { type: Number, default: 0, min: 0, max: 3 },
}, { _id: false });
const kraSchema = new Schema({
  id: { type: String, required: true },
  name: text(80, { required: true }),
  weight: { type: Number, default: 1, min: 0, max: 100 },
  kpis: { type: [kpiSchema], default: [] },
}, { _id: false });

const PerfCard = model('PerfCard', new Schema({
  role: { type: String, required: true, unique: true },
  kras: { type: [kraSchema], default: [] },
  updatedByName: text(100),
  // Every change in words, with who and when (the newest last).
  log: { type: [{ _id: false, at: Date, byName: String, text: String }], default: [] },
}, { timestamps: true, collection: 'perf_cards' }));

const scoreSchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  userName: text(100),
  role: { type: String, required: true },
  month: { type: String, required: true, match: /^\d{4}-\d{2}$/ },
  // The month is over and this is its kept scorecard.
  final: { type: Boolean, default: false },
  countedAt: { type: Date, default: null }, // when the CRM's records were read
  // openDays: of the days counted (from the start day, in the month the counting started); fullOpenDays: of the whole month
  period: { from: String, to: String, openDays: Number, openDaysPassed: Number, fullOpenDays: Number },
  // What the CRM counted, for every measure of the role (also the ones not on the card): [{ key, ok, num, den, value }].
  // A "done in time" measure also keeps `within`: the number done within each time of rules.ALLOW.
  reads: { type: [Schema.Types.Mixed], default: [] },
  unavailable: { type: [String], default: [] },
  // The same count for every day of the period, and that day's score:
  //   [{ day, open, reads: [{ k, n, d, w? } | { k, v }], score, scoredKpis }]      (w: `within` of that day)
  // `reads` holds only what is not empty (a share with something due, a count above 0); a day adds up to the month.
  days: { type: [Schema.Types.Mixed], default: [] },
  shape: { type: Number, default: 1 }, // service.SHAPE: how it is kept now; an older one is counted again
  // The card it was scored with, and the result (rules.buildScore).
  card: { type: [Schema.Types.Mixed], default: [] },
  kras: { type: [Schema.Types.Mixed], default: [] },
  score: { type: Number, default: null },
  scoredKpis: { type: Number, default: 0 },
  totalKpis: { type: Number, default: 0 },
  toEnter: { type: Number, default: 0 }, // by-hand KPIs nobody has entered yet
}, { timestamps: true, collection: 'perf_scores' });
scoreSchema.index({ user: 1, month: 1 }, { unique: true });
scoreSchema.index({ month: 1, role: 1 });
const PerfScore = model('PerfScore', scoreSchema);

const manualSchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  month: { type: String, required: true, match: /^\d{4}-\d{2}$/ },
  kpi: { type: String, required: true },
  value: { type: Number, required: true },
  note: text(500),
  by: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  byName: text(100),
  at: { type: Date, default: Date.now },
  // Every earlier value with who entered it and when.
  history: { type: [{ _id: false, value: Number, note: String, byName: String, at: Date }], default: [] },
}, { timestamps: true, collection: 'perf_manual' });
manualSchema.index({ user: 1, month: 1, kpi: 1 }, { unique: true });
const PerfManual = model('PerfManual', manualSchema);

const PerfReport = model('PerfReport', new Schema({
  month: { type: String, required: true, unique: true, match: /^\d{4}-\d{2}$/ },
  sentAt: { type: Date, default: Date.now },
  openedBy: { type: [{ _id: false, user: Schema.Types.ObjectId, name: String, at: Date }], default: [] },
}, { timestamps: true, collection: 'perf_reports' }));

module.exports = { PerfCard, PerfScore, PerfManual, PerfReport };
