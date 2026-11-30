const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PROFILE_FIELDS } = require('./patientProfile');
const { PATIENT_EXPORT_FIELDS, PATIENT_EXPORT_COLUMNS, patientExportRow, csvCell, patientsCsv, patientsCsvFileName } = require('./patientExport');
const Patient = require('../models/Patient');
const patientController = require('../controllers/patientController');
const patientRoutes = require('../routes/patientRoutes');

const headers = PATIENT_EXPORT_COLUMNS.map(([header]) => header);
const valueOf = (row, header) => row[headers.indexOf(header)];

const patient = {
  _id: '64b000000000000000000abc',
  patientCode: 'PT-1001',
  patientName: 'Aarav Sharma',
  category: 'autism_adhd',
  age: '5 years',
  number: '+91 98765 43210',
  guardianName: 'Rohit Sharma',
  alternateNumber: '9876500000',
  currentStage: 2,
  centerName: 'Delhi',
  centerId: 'DL-01',
  approvalStatus: 'pending',
  tags: ['known', 'actor'],
  assignedDoctor: { _id: 'u1', name: 'Dr. PCC' },
  createdAt: new Date('2026-11-29T20:00:00.000Z'), // 30 Nov in India
  stages: [
    { number: 1, consultationDate: new Date('2026-10-01T00:00:00.000Z'), packageName: 'Old', totalAmount: 1000, postCounselor: { name: 'First PC' } },
    { number: 2, consultationDate: new Date('2026-11-15T00:00:00.000Z'), packageName: '3 months', totalAmount: 25000, patientHistoryBy: 'Mother', postCounselor: { name: 'Neha' } },
  ],
  dateOfBirth: '2021-04-09',
  gender: 'Male',
  motherName: 'Priya Sharma',
  whatsappNumber: '919876543210',
  houseAddress: 'House 12, "Green" Park, Delhi',
  city: 'Delhi',
  pinCode: '110016',
};

test('every personal detail field from Patient Details is a column and is read from the patient', () => {
  for (const field of PROFILE_FIELDS) {
    assert.ok(headers.includes(field.label), `${field.label} is a column`);
    assert.ok(PATIENT_EXPORT_FIELDS.split(' ').includes(field.key), `${field.key} is read from the database`);
  }
  assert.equal(new Set(headers).size, headers.length, 'no two columns share a name');
});

test('a patient row: main details from the current phase, then the personal details', () => {
  const row = patientExportRow(patient);
  assert.equal(row.length, headers.length);
  assert.equal(valueOf(row, 'Patient ID'), 'PT-1001');
  assert.equal(valueOf(row, 'Category'), 'Autism/ADHD');
  assert.equal(valueOf(row, 'Current Phase'), 'Phase 2');
  assert.equal(valueOf(row, 'Consultation Date'), '15 Nov 2026');
  assert.equal(valueOf(row, 'Package'), '3 months');
  assert.equal(valueOf(row, 'Total Amount (Current Phase)'), 25000);
  assert.equal(valueOf(row, 'Patient History By'), 'Mother');
  assert.equal(valueOf(row, 'Post Counselor'), 'Neha');
  assert.equal(valueOf(row, 'Assigned PCC'), 'Dr. PCC');
  assert.equal(valueOf(row, 'Approval'), 'Pending approval');
  assert.equal(valueOf(row, 'Tags'), 'Known person, Actor patient');
  assert.equal(valueOf(row, 'Received Date'), '30 Nov 2026', 'the day in India');
  assert.equal(valueOf(row, 'Date of birth'), '09 Apr 2021');
  assert.equal(valueOf(row, 'Gender'), 'Male');
  assert.equal(valueOf(row, 'Mother name'), 'Priya Sharma');
  assert.equal(valueOf(row, 'Father name'), '', 'an empty field stays empty');

  const bare = patientExportRow({ _id: '64b0000000000000000def12', patientName: 'New', category: 'x', stages: [] });
  assert.equal(valueOf(bare, 'Patient ID'), 'PT-0DEF12', 'a patient without a code gets the same ID as the list');
  assert.equal(valueOf(bare, 'Current Phase'), 'Phase 1');
  assert.equal(valueOf(bare, 'Total Amount (Current Phase)'), '');
  assert.equal(valueOf(bare, 'Approval'), 'Approved');
});

test('CSV cells: quotes, commas and line breaks are kept; a formula never runs; phone numbers stay as they are', () => {
  assert.equal(csvCell('plain'), 'plain');
  assert.equal(csvCell('House 12, "Green" Park'), '"House 12, ""Green"" Park"');
  assert.equal(csvCell('line 1\r\nline 2'), '"line 1\nline 2"');
  assert.equal(csvCell(null), '');
  assert.equal(csvCell(25000), '25000');
  assert.equal(csvCell('=HYPERLINK("http://x")'), `"'=HYPERLINK(""http://x"")"`);
  assert.equal(csvCell('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(csvCell('+cmd'), "'+cmd");
  assert.equal(csvCell('-2+3'), "'-2+3", 'a sum is a formula too');
  assert.equal(csvCell('-5'), '-5', 'a plain number is data');
  assert.equal(csvCell('+91 98765 43210'), '+91 98765 43210');
});

test('the CSV file: Excel-ready BOM, header row, one line per patient', () => {
  const csv = patientsCsv([patient, { ...patient, _id: 'x2', patientCode: 'PT-1002', patientName: 'Second' }]);
  assert.ok(csv.startsWith('﻿Patient ID,Patient Name,'));
  const lines = csv.slice(1).trim().split('\r\n');
  assert.equal(lines.length, 3);
  assert.ok(lines[1].startsWith('PT-1001,Aarav Sharma,Autism/ADHD,5 years,+91 98765 43210,'));
  assert.ok(lines[1].includes('"House 12, ""Green"" Park, Delhi"'));
  assert.equal(patientsCsv([]).slice(1).trim().split('\r\n').length, 1, 'no patients: just the header');
  assert.equal(patientsCsvFileName(new Date('2026-11-30T20:00:00.000Z')), 'All-Patients-2026-12-01.csv', 'the day in India');
});

test('Download CSV uses the list filters and sends every patient (no page limit)', async () => {
  const calls = {};
  const query = {
    select(fields) { calls.select = fields; return query; },
    populate(path) { (calls.populate ||= []).push(path); return query; },
    sort(order) { calls.sort = order; return query; },
    skip() { calls.skip = true; return query; },
    limit() { calls.limit = true; return query; },
    async lean() { return [patient]; },
  };
  const saved = Patient.find;
  Patient.find = (filter) => { calls.filter = filter; return query; };
  try {
    const res = { headers: {}, locals: {}, statusCode: 0, body: null,
      setHeader(name, value) { this.headers[name] = value; },
      status(code) { this.statusCode = code; return this; },
      send(body) { this.body = body; return this; },
      json() { throw new Error('the export must not send JSON'); } };
    let error = null;
    await patientController.exportPatients({ query: { category: 'autism_adhd', page: '3', limit: '10' }, user: { _id: 'a1', role: 'admin' } }, res, (e) => { error = e; });
    if (error) throw error;
    assert.equal(calls.filter.category, 'autism_adhd');
    assert.deepEqual(calls.filter.isActive, { $ne: false }, 'like the list: active patients');
    assert.equal(calls.skip, undefined, 'no page skip');
    assert.equal(calls.limit, undefined, 'no page limit');
    assert.equal(calls.select, PATIENT_EXPORT_FIELDS);
    assert.deepEqual(calls.populate, ['assignedDoctor', 'stages.postCounselor']);
    assert.equal(res.statusCode, 200);
    assert.match(res.headers['Content-Type'], /^text\/csv/);
    assert.match(res.headers['Content-Disposition'], /^attachment; filename="All-Patients-\d{4}-\d{2}-\d{2}\.csv"$/);
    assert.ok(res.body.includes('PT-1001,Aarav Sharma'));
  } finally { Patient.find = saved; }
});

test('only the Admin downloads the list, and /export is not read as a patient id', () => {
  const routes = patientRoutes.stack.filter((layer) => layer.route).map((layer) => layer.route);
  const exportIndex = routes.findIndex((route) => route.path === '/export' && route.methods.get);
  const byIdIndex = routes.findIndex((route) => route.path === '/:id' && route.methods.get);
  assert.ok(exportIndex >= 0 && exportIndex < byIdIndex);
  const guard = routes[exportIndex].stack[0].handle;
  const run = (role) => { let passed = false; const res = { status() { return this; }, json() { return this; } }; guard({ user: { role } }, res, () => { passed = true; }); return passed; };
  assert.equal(run('admin'), true);
  for (const role of ['manager', 'doctor', 'post_counselor', 'assistant_doctor', 'receptionist', 'sales_team', 'in_transit']) {
    assert.equal(run(role), false, `${role} cannot download`);
  }
});
