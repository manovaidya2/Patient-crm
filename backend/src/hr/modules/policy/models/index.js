const mongoose = require('mongoose');

// The policy module's records: letters, policies, exits, grievances and culture. Collections 'hr_*'.
const model = (name, schema) => mongoose.models[name] || mongoose.model(name, schema);
const stamp = { at: { type: Date, default: Date.now }, byName: { type: String, trim: true, default: '' } };
const ref = (name) => ({ type: mongoose.Schema.Types.ObjectId, ref: name, default: null });

// One record of the editable libraries (key 'main'): exit scenarios, exit checklist, culture lists.
const HrPolicyLibrary = model('HrPolicyLibrary', new mongoose.Schema({
  key: { type: String, required: true, unique: true, default: 'main' },
  scenarios: [{ _id: false, key: String, title: String, when: String, steps: [String], template: String }],
  exitChecklist: [{ type: String, trim: true }],
  culture: { values: [String], rituals: [String], rules: [String] },
  seededAt: { type: Date, default: Date.now },
  updatedByName: { type: String, trim: true, default: '' },
}, { timestamps: true, collection: 'hr_policy_library' }));

const HrLetterTemplate = model('HrLetterTemplate', new mongoose.Schema({
  // The sample template it started from ('' for one HR added).
  key: { type: String, trim: true, default: '' },
  category: { type: String, trim: true, default: 'Other' },
  name: { type: String, trim: true, required: true, maxlength: 100 },
  subject: { type: String, trim: true, maxlength: 200, default: '' },
  body: { type: String, maxlength: 8000, default: '' },
  // Archived templates are hidden from the generator; issued letters keep their text.
  isActive: { type: Boolean, default: true },
  createdByName: { type: String, trim: true, default: '' },
  updatedByName: { type: String, trim: true, default: '' },
}, { timestamps: true, collection: 'hr_letter_templates' }));

// A letter issued to someone: the text as it was sent, kept even if the template changes later.
const HrLetter = model('HrLetter', new mongoose.Schema({
  template: ref('HrLetterTemplate'),
  templateName: { type: String, trim: true, default: '' },
  category: { type: String, trim: true, default: '' },
  employee: ref('HrEmployee'),
  candidate: ref('HrCandidate'),
  exitCase: ref('HrExit'),
  personName: { type: String, trim: true, default: '' },
  subject: { type: String, trim: true, default: '' },
  body: { type: String, default: '' },
  issuedOn: { type: String, default: '' },
  sentBy: { type: String, trim: true, default: '' }, // Email / WhatsApp / Printed / By hand
  signedFile: { type: String, default: '' },
  signedFileName: { type: String, default: '' },
  byName: { type: String, trim: true, default: '' },
  by: ref('User'),
}, { timestamps: true, collection: 'hr_letters' }));

const HrPolicy = model('HrPolicy', new mongoose.Schema({
  key: { type: String, trim: true, default: '' },
  title: { type: String, trim: true, required: true, maxlength: 120 },
  category: { type: String, trim: true, default: 'Conduct' },
  version: { type: String, trim: true, default: '1.0' },
  effectiveFrom: { type: String, default: '' },
  text: { type: String, maxlength: 10000, default: '' },
  isActive: { type: Boolean, default: true },
  // Earlier versions, kept for the record.
  versions: [{ _id: false, version: String, text: String, effectiveFrom: String, ...stamp }],
  updatedByName: { type: String, trim: true, default: '' },
}, { timestamps: true, collection: 'hr_policies' }));

// "This person has read and accepted version X of this policy."
const ackSchema = new mongoose.Schema({
  policy: { type: mongoose.Schema.Types.ObjectId, ref: 'HrPolicy', required: true },
  employee: { type: mongoose.Schema.Types.ObjectId, ref: 'HrEmployee', required: true },
  version: { type: String, required: true },
  date: { type: String, default: '' },
  byName: { type: String, trim: true, default: '' },
}, { timestamps: true, collection: 'hr_policy_acks' });
ackSchema.index({ policy: 1, employee: 1, version: 1 }, { unique: true });
const HrPolicyAck = model('HrPolicyAck', ackSchema);

const exitSchema = new mongoose.Schema({
  employee: { type: mongoose.Schema.Types.ObjectId, ref: 'HrEmployee', required: true },
  personName: { type: String, trim: true, default: '' },
  resignationDate: { type: String, default: '' },
  receivedBy: { type: String, trim: true, default: 'Email' },
  scenario: { type: String, trim: true, default: '' },
  reason: { type: String, trim: true, maxlength: 500, default: '' },
  noticeDays: { type: Number, min: 0, max: 365, default: 0 },
  lastWorkingDay: { type: String, default: '' },
  daysServed: { type: Number, min: 0, max: 400, default: null },
  status: { type: String, default: 'Received' },
  // 'withdrawn' when the resignation was taken back.
  outcome: { type: String, trim: true, default: '' },
  notes: { type: String, trim: true, maxlength: 2000, default: '' },
  // The person's HR status before the case (given back if the resignation is withdrawn).
  statusBefore: { type: String, default: '' },
  checklist: [{ _id: false, item: String, done: { type: Boolean, default: false }, at: Date, byName: String }],
  interview: {
    answers: [{ _id: false, question: String, answer: String }],
    recommend: { type: Number, min: 0, max: 10, default: null },
    at: { type: Date, default: null },
    byName: { type: String, trim: true, default: '' },
  },
  fnf: {
    payDays: { type: Number, min: 0, max: 31, default: null },
    incentive: { type: Number, min: 0, default: 0 },
    advance: { type: Number, min: 0, default: 0 },
    other: { type: Number, min: 0, default: 0 },
    note: { type: String, trim: true, maxlength: 500, default: '' },
    // The amounts worked out when it was sent for approval.
    result: { type: mongoose.Schema.Types.Mixed, default: null },
    status: { type: String, enum: ['draft', 'submitted', 'approved', 'rejected'], default: 'draft' },
    submittedByName: { type: String, trim: true, default: '' },
    submittedAt: { type: Date, default: null },
    decidedByName: { type: String, trim: true, default: '' },
    decidedAt: { type: Date, default: null },
    decisionNote: { type: String, trim: true, maxlength: 500, default: '' },
    // What the approved settlement took off the person's advances (Payroll > Advances), so a reopen undoes it.
    advanceSettled: { type: mongoose.Schema.Types.Mixed, default: [] },
  },
  loginSwitchedOff: { type: Boolean, default: false },
  closedAt: { type: Date, default: null },
  timeline: [{ _id: false, ...stamp, text: String }],
  createdByName: { type: String, trim: true, default: '' },
}, { timestamps: true, collection: 'hr_exits' });
exitSchema.index({ status: 1 });
exitSchema.index({ employee: 1 });
const HrExit = model('HrExit', exitSchema);

const HrGrievance = model('HrGrievance', new mongoose.Schema({
  date: { type: String, default: '' },
  type: { type: String, trim: true, default: 'Staff grievance' },
  severity: { type: String, trim: true, default: 'Medium' },
  department: { type: String, trim: true, default: '' },
  // Empty when anonymous.
  raisedBy: ref('HrEmployee'),
  raisedByName: { type: String, trim: true, default: '' },
  anonymous: { type: Boolean, default: false },
  against: ref('HrEmployee'),
  againstName: { type: String, trim: true, default: '' },
  what: { type: String, trim: true, maxlength: 4000, default: '' },
  assignedToName: { type: String, trim: true, default: '' },
  resolveBy: { type: String, default: '' },
  status: { type: String, trim: true, default: 'Open' },
  resolution: { type: String, trim: true, maxlength: 4000, default: '' },
  // Restricted cases (harassment, or marked so) are seen only by the HR Admin and the Super Admin.
  restricted: { type: Boolean, default: false },
  acknowledgedAt: { type: Date, default: null },
  closedAt: { type: Date, default: null },
  timeline: [{ _id: false, ...stamp, text: String }],
  createdByName: { type: String, trim: true, default: '' },
}, { timestamps: true, collection: 'hr_grievances' }));

const HrKudos = model('HrKudos', new mongoose.Schema({
  date: { type: String, default: '' },
  to: ref('HrEmployee'), toName: { type: String, trim: true, default: '' },
  from: ref('HrEmployee'), fromName: { type: String, trim: true, default: '' },
  what: { type: String, trim: true, maxlength: 500, default: '' },
  value: { type: String, trim: true, default: '' },
  byName: { type: String, trim: true, default: '' },
}, { timestamps: true, collection: 'hr_kudos' }));

const HrPulse = model('HrPulse', new mongoose.Schema({
  date: { type: String, default: '' },
  department: { type: String, trim: true, default: '' },
  week: { type: Number, min: 1, max: 5, default: null },
  clarity: { type: Number, min: 1, max: 5, default: null },
  support: { type: Number, min: 1, max: 5, default: null },
  recommend: { type: Number, min: 0, max: 10, default: null },
  comment: { type: String, trim: true, maxlength: 1000, default: '' },
  byName: { type: String, trim: true, default: '' },
}, { timestamps: true, collection: 'hr_pulse' }));

const HrEvent = model('HrEvent', new mongoose.Schema({
  date: { type: String, default: '' },
  title: { type: String, trim: true, maxlength: 120, default: '' },
  type: { type: String, trim: true, default: 'Other' },
  note: { type: String, trim: true, maxlength: 500, default: '' },
  byName: { type: String, trim: true, default: '' },
}, { timestamps: true, collection: 'hr_events' }));

module.exports = { HrPolicyLibrary, HrLetterTemplate, HrLetter, HrPolicy, HrPolicyAck, HrExit, HrGrievance, HrKudos, HrPulse, HrEvent };
