const mongoose = require('mongoose');

const { Schema } = mongoose;
const model = (name, schema) => mongoose.models[name] || mongoose.model(name, schema);
const ref = (to) => ({ type: Schema.Types.ObjectId, ref: to, default: null });

// A 30-minute floor round. Started and saved with the server's clock; it cannot be saved in under 3 minutes.
// status: open (being walked) | saved | cancelled.
const HrRound = model('HrRound', new Schema({
  day: { type: String, required: true },
  by: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  byName: { type: String, trim: true, default: '' },
  startedAt: { type: Date, default: Date.now },
  savedAt: { type: Date, default: null },
  savedMinute: { type: Number, default: null }, // minutes after midnight, clinic time
  minutes: { type: Number, default: 0 },
  status: { type: String, enum: ['open', 'saved', 'cancelled'], default: 'open' },
  areas: [{ _id: false, area: String, status: { type: String, enum: ['ok', 'issue'] } }],
  checks: [{
    _id: false,
    person: ref('HrEmployee'), personName: String, question: String, answer: String,
    match: { type: String, enum: ['yes', 'partly', 'no'] },
  }],
}, { collection: 'hr_rounds' }).index({ day: 1, status: 1 }).index({ 'checks.person': 1 }));

// A problem found on a round. Closed only after HR rechecks it in person and writes what was seen.
const HrRoundIssue = model('HrRoundIssue', new Schema({
  day: { type: String, required: true },
  time: { type: String, default: '' },
  round: ref('HrRound'),
  area: { type: String, trim: true, default: '' },
  what: { type: String, trim: true, maxlength: 500, default: '' },
  responsible: ref('HrEmployee'),
  responsibleName: { type: String, trim: true, default: '' },
  fixBy: { type: String, default: '' },
  status: { type: String, enum: ['Open', 'Closed'], default: 'Open' },
  rechecks: [{ _id: false, at: { type: Date, default: Date.now }, byName: String, note: String, result: { type: String, enum: ['fixed', 'not_fixed'] }, newFixBy: String }],
  closedAt: { type: Date, default: null },
  byName: { type: String, trim: true, default: '' },
}, { timestamps: true, collection: 'hr_round_issues' }).index({ status: 1, day: -1 }).index({ responsible: 1 }));

// The answer to a surprise doctor check (slot 0-3 of the day). verdict: pending | pass (correct) | fail (wrong).
const HrPing = model('HrPing', new Schema({
  day: { type: String, required: true },
  slot: { type: Number, min: 0, max: 3, required: true },
  time: { type: String, default: '' },
  answeredAt: { type: Date, default: Date.now },
  answeredMinute: { type: Number, default: null },
  area: { type: String, trim: true, default: '' },
  person: ref('HrEmployee'),
  personName: { type: String, trim: true, default: '' },
  doing: { type: String, trim: true, maxlength: 500, default: '' },
  by: ref('User'),
  byName: { type: String, trim: true, default: '' },
  verdict: { type: String, enum: ['pending', 'pass', 'fail'], default: 'pending' },
  verdictByName: { type: String, trim: true, default: '' },
}, { collection: 'hr_pings' }).index({ day: 1, slot: 1 }, { unique: true }));

// A surprise audit the Super Admin or the HR Admin ran themselves, compared with what HR's last round said.
const HrDoctorAudit = model('HrDoctorAudit', new Schema({
  day: { type: String, required: true },
  time: { type: String, default: '' },
  at: { type: Date, default: Date.now },
  area: { type: String, trim: true, default: '' },
  person: ref('HrEmployee'),
  personName: { type: String, trim: true, default: '' },
  finding: { type: String, trim: true, maxlength: 1000, default: '' },
  problem: { type: Boolean, default: false },
  hrSaid: { type: String, default: '' },
  mismatch: { type: Boolean, default: false },
  byName: { type: String, trim: true, default: '' },
}, { collection: 'hr_doctor_audits' }).index({ day: -1 }));

module.exports = { HrRound, HrRoundIssue, HrPing, HrDoctorAudit };
