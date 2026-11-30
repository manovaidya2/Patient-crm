// The All Patients list as a CSV file (Admin): the main details of each patient, then the personal details (the same
// fields as Patient Details, from utils/patientProfile.js - a field added there shows up here too).
const { PROFILE_FIELDS, profileOf } = require('./patientProfile');
const { CATEGORY_LABELS } = require('../constants/patientCategories');
const { PATIENT_TAGS } = require('../constants/patientTags');

// What the export reads from each patient (nothing else: no payments, records or schedules).
const PATIENT_EXPORT_FIELDS = [
  'patientCode patientName category age number guardianName relativeName alternateNumber currentStage',
  'centerName centerId approvalStatus tags assignedDoctor patientHistoryBy createdAt',
  'stages.number stages.consultationDate stages.packageName stages.totalAmount stages.patientHistoryBy stages.postCounselor',
  PROFILE_FIELDS.map((field) => field.key).join(' '),
].join(' ');

const INDIA = 'Asia/Kolkata';
// "30 Nov 2026" (Excel and Google Sheets read it as a date). A date-only text ("2026-11-30") stays that day.
const dayLabel = (value) => {
  if (!value) return '';
  const dateOnly = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
  const date = new Date(dateOnly ? `${value}T00:00:00.000Z` : value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: dateOnly ? 'UTC' : INDIA });
};
const nameOf = (user) => (user && typeof user === 'object' ? user.name || '' : '');

const currentPhaseOf = (p) => {
  const number = Number(p.currentStage || 1);
  return { number, entry: (p.stages || []).find((stage) => Number(stage.number) === number) || {} };
};

const MAIN_COLUMNS = [
  ['Patient ID', (p) => p.patientCode || `PT-${String(p._id).slice(-6).toUpperCase()}`],
  ['Patient Name', (p) => p.patientName],
  ['Category', (p) => CATEGORY_LABELS[p.category] || p.category],
  ['Age', (p) => p.age],
  ["Phone / Father's Number", (p) => p.number],
  ['Father / Mother Name', (p) => p.guardianName],
  ['Relative Name', (p) => p.relativeName],
  ["Mother's / Relative Number", (p) => p.alternateNumber],
  ['Current Phase', (p, phase) => `Phase ${phase.number}`],
  ['Consultation Date', (p, phase) => dayLabel(phase.entry.consultationDate)],
  ['Package', (p, phase) => phase.entry.packageName],
  ['Total Amount (Current Phase)', (p, phase) => Number(phase.entry.totalAmount || 0) || ''],
  ['Patient History By', (p, phase) => phase.entry.patientHistoryBy || (phase.number === 1 ? p.patientHistoryBy : '')],
  ['Post Counselor', (p, phase) => nameOf(phase.entry.postCounselor)],
  ['Assigned PCC', (p) => nameOf(p.assignedDoctor)],
  ['Center Name', (p) => p.centerName],
  ['Center ID', (p) => p.centerId],
  ['Approval', (p) => (p.approvalStatus === 'pending' ? 'Pending approval' : 'Approved')],
  ['Tags', (p) => (p.tags || []).map((tag) => PATIENT_TAGS[tag] || tag).join(', ')],
  ['Received Date', (p) => dayLabel(p.createdAt)],
];

const PERSONAL_COLUMNS = PROFILE_FIELDS.map((field) => [
  field.label,
  (p) => {
    const value = profileOf(p)[field.key];
    return field.type === 'date' ? dayLabel(value) : value;
  },
]);

const PATIENT_EXPORT_COLUMNS = [...MAIN_COLUMNS, ...PERSONAL_COLUMNS];

const patientExportRow = (patient) => {
  const phase = currentPhaseOf(patient);
  return PATIENT_EXPORT_COLUMNS.map(([, read]) => read(patient, phase) ?? '');
};

// One CSV cell. A text that starts like a formula (=, @, or + / - before letters) gets a leading ' so a spreadsheet
// shows it as text and never runs it; phone numbers ("+91 98765 43210") and amounts stay as they are.
const csvCell = (value) => {
  let text = String(value ?? '').replace(/\r\n?/g, '\n');
  if (/^[=@\t\r]/.test(text) || (/^[+-]/.test(text) && !/^[+-][\d\s().-]*$/.test(text))) text = `'${text}`;
  return /[",\n]/.test(text) || text !== text.trim() ? `"${text.replace(/"/g, '""')}"` : text;
};

// UTF-8 with a BOM so Excel reads Hindi names correctly; Windows line ends.
const patientsCsv = (patients = []) => `﻿${[
  PATIENT_EXPORT_COLUMNS.map(([header]) => header),
  ...patients.map(patientExportRow),
].map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;

// "All-Patients-2026-11-30.csv" (the day in India).
const patientsCsvFileName = (now = new Date()) => `All-Patients-${new Intl.DateTimeFormat('en-CA', { timeZone: INDIA }).format(now)}.csv`;

module.exports = { PATIENT_EXPORT_FIELDS, PATIENT_EXPORT_COLUMNS, patientExportRow, csvCell, patientsCsv, patientsCsvFileName };
