// Reading the employee form and checking the record as a whole.
const input = require('./input');
const mongoose = require('mongoose');
const { EMPLOYMENT_TYPES, EMPLOYEE_STATUSES, GENDERS, BLOOD_GROUPS, ROLE_FAMILY_KEYS } = require('../constants');
const { connectorOf } = require('../connectors');

// Names of the details, for the change history and the messages.
const FIELD_LABELS = {
  name: 'Name', email: 'Email', phone: 'Phone', system: 'System', code: 'Employee code', department: 'Department', designation: 'Designation',
  employmentType: 'Employment type', status: 'Status', joiningDate: 'Joining date', confirmationDate: 'Confirmation date',
  exitDate: 'Last working day', weeklyOff: 'Weekly off', shiftStart: 'Timing', shiftEnd: 'Timing', dob: 'Date of birth',
  gender: 'Gender', bloodGroup: 'Blood group', address: 'Address', emergency: 'Emergency contact', notes: 'Notes',
  excluded: 'Not an employee', excludedReason: 'Not an employee', roleFamily: 'Role family', reportsTo: 'Reports to', pay: 'Salary', bank: 'Bank details',
};
const money = (value) => { if (value === '' || value === null || value === undefined) return 0; const n = Number(value); return Number.isFinite(n) && n >= 0 && n <= 10000000 ? Math.round(n) : undefined; };

// Reads the fields that were sent. `hasLogin`: name, email and system come from the login and are not taken here.
// `canSetAside`: may mark a login as "not an employee". Returns { value } or { error }.
const readProfile = (body = {}, { hasLogin = false, canSetAside = false } = {}) => {
  const value = {};
  const sent = (key) => body[key] !== undefined;
  const take = (key, cleaned, message) => {
    if (cleaned === undefined) return message;
    value[key] = cleaned;
    return '';
  };
  const problems = [];
  const read = (key, cleaned, message) => { if (sent(key)) { const problem = take(key, cleaned(), message); if (problem) problems.push(problem); } };

  if (!hasLogin) {
    read('name', () => input.text(body.name, 100) || undefined, 'Enter the name');
    read('email', () => input.email(body.email), 'Enter a valid email');
    read('system', () => (connectorOf(String(body.system || '')) ? String(body.system) : undefined), 'Choose the system the person works in');
  }
  read('code', () => { const code = input.text(body.code, 12).toUpperCase(); return !code || /^[A-Z0-9][A-Z0-9-]{1,11}$/.test(code) ? code : undefined; }, 'Employee code: 2 to 12 letters, numbers or dashes');
  read('phone', () => input.phone(body.phone), 'Enter a valid phone number');
  read('department', () => input.text(body.department, 60), 'Enter the department');
  read('designation', () => input.text(body.designation, 80), 'Enter the designation');
  read('employmentType', () => input.oneOf(EMPLOYMENT_TYPES, body.employmentType) || undefined, 'Choose the employment type');
  read('status', () => input.oneOf(EMPLOYEE_STATUSES, body.status) || undefined, 'Choose the status');
  read('joiningDate', () => input.day(body.joiningDate), 'Enter a valid joining date');
  read('confirmationDate', () => input.day(body.confirmationDate), 'Enter a valid confirmation date');
  read('exitDate', () => input.day(body.exitDate), 'Enter a valid last working day');
  read('weeklyOff', () => input.wholeNumber(body.weeklyOff, 0, 6), 'Choose the weekly off day');
  read('shiftStart', () => input.time(body.shiftStart), 'Enter a valid start time');
  read('shiftEnd', () => input.time(body.shiftEnd), 'Enter a valid end time');
  read('dob', () => input.day(body.dob), 'Enter a valid date of birth');
  read('gender', () => input.oneOf(GENDERS, body.gender), 'Choose the gender');
  read('bloodGroup', () => input.oneOf(BLOOD_GROUPS, body.bloodGroup), 'Choose the blood group');
  read('address', () => input.longText(body.address, 400), 'Enter the address');
  read('notes', () => input.longText(body.notes, 1000), 'Enter the notes');
  read('roleFamily', () => input.oneOf(ROLE_FAMILY_KEYS, body.roleFamily), 'Choose the role family');
  read('reportsTo', () => (!body.reportsTo ? null : mongoose.isValidObjectId(body.reportsTo) ? body.reportsTo : undefined), 'Choose who this person reports to');
  if (sent('pay')) {
    const pay = body.pay || {};
    const values = ['ctc', 'basic', 'hra', 'allowance'].map((key) => [key, money(pay[key])]);
    if (values.some(([, v]) => v === undefined)) problems.push('Salary amounts must be rupees, 0 or more');
    else value.pay = Object.fromEntries(values);
    // The days a month's salary is counted on (0 = the calendar days of the month). Not sent = kept as it is.
    if (pay.monthDays !== undefined && pay.monthDays !== null && pay.monthDays !== '') {
      const days = Number(pay.monthDays);
      if (!Number.isInteger(days) || days < 0 || days > 31) problems.push('Salary days in a month: a whole number from 1 to 31, or the calendar days');
      else if (value.pay) value.pay.monthDays = days;
    }
  }
  if (sent('bank')) {
    const bank = body.bank || {};
    const ifsc = input.text(bank.ifsc, 15).toUpperCase();
    const pan = input.text(bank.pan, 12).toUpperCase();
    if (ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) problems.push('Enter a valid IFSC code (11 characters, e.g. HDFC0001234)');
    else if (pan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) problems.push('Enter a valid PAN (e.g. ABCDE1234F)');
    else value.bank = { accountName: input.text(bank.accountName, 100), accountNumber: input.text(bank.accountNumber, 30).replace(/s/g, ''), ifsc, bankName: input.text(bank.bankName, 80), pan };
  }
  if (sent('emergency')) {
    const emergency = body.emergency || {};
    const contactPhone = input.phone(emergency.phone);
    if (contactPhone === undefined) problems.push('Enter a valid emergency contact number');
    else value.emergency = { name: input.text(emergency.name, 100), relation: input.text(emergency.relation, 40), phone: contactPhone };
  }
  if (sent('excluded') || sent('excludedReason')) {
    if (!canSetAside) problems.push('Only the HR Admin or the Super Admin can mark someone as not an employee');
    else {
      if (sent('excluded')) value.excluded = body.excluded === true || body.excluded === 'true';
      if (sent('excludedReason')) value.excludedReason = input.text(body.excludedReason, 200);
    }
  }
  if (problems.length) return { error: problems[0] };
  if (!Object.keys(value).length) return { error: 'Nothing to save' };
  return { value };
};

// Rules across the details, on the record as it will be saved. Returns '' or the problem.
const checkProfile = (record, { hasLogin = false, today }) => {
  if (!hasLogin && !record.name) return 'Enter the name';
  if (!hasLogin && !record.department) return 'Choose the department';
  if (!hasLogin && !record.designation) return 'Enter the designation';
  if (Boolean(record.shiftStart) !== Boolean(record.shiftEnd)) return 'Enter both the start and the end time, or leave both empty for the office timing';
  if (record.shiftStart && input.minutesOf(record.shiftEnd) <= input.minutesOf(record.shiftStart)) return 'The end time must be after the start time';
  if (record.dob && record.dob >= today) return 'The date of birth cannot be today or later';
  if (record.joiningDate && record.confirmationDate && record.confirmationDate < record.joiningDate) return 'The confirmation date cannot be before the joining date';
  if (record.joiningDate && record.exitDate && record.exitDate < record.joiningDate) return 'The last working day cannot be before the joining date';
  if (record.status === 'exited' && !record.exitDate) return 'Enter the last working day for someone who has exited';
  if (record.excluded && !record.excludedReason) return 'Write why this login is not an employee';
  return '';
};

// The details that differ between the saved record and the new values (labels, each once).
const changedLabels = (before, value) => {
  const same = (a, b) => JSON.stringify(a ?? '') === JSON.stringify(b ?? '');
  const labels = Object.keys(value).filter((key) => !same(before?.[key], value[key])).map((key) => FIELD_LABELS[key] || key);
  return [...new Set(labels)];
};

module.exports = { FIELD_LABELS, readProfile, checkProfile, changedLabels };
