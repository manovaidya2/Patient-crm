// Purchase order / payment record (paper page 3, sections F, G and H) filled after the post-counselling record.
// The approved program fee comes from the post-counselling record (section E); everything here is fixed in code.
const { SUPPLY_OPTIONS, AGE_BANDS, CUSTOM_PICK_LABEL, CUSTOM_MAX_DAYS, isCustomPick, customLengthOk, customOption, supplyOptionByLabel, ageBandFor } = require('../constants/supplyPlans');
const { applyParts } = require('./paymentParts');
const { parseUtrEntries, resolveUtrs } = require('./utrEntries');
const { parseSplits, resolveSplit } = require('./splitPayment');
const { CARD_RATE, chargeFor, cardAmountOf } = require('./cardCharge');

// Split: paid the same day partly online / cash / card (one payment of the total, utils/splitPayment).
const MODES = ['Cash', 'Online', 'Card (+3%)', 'Split', 'EMI', 'Other'];
const PLANS = ['Full', '2 Parts', '3 Parts', 'Other Approved'];
const EMI_STATUSES = ['Approved', 'Pending', 'Declined'];
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

// type: text | money | date | time | single | check | bank (an active bank account id) | files (uploaded payment screenshots)
//       due (worked out: balance left after that part) | dueNote (text from an old free-text due box, kept read-only)
const SECTION_F = [
  { key: 'mode', label: 'Mode', type: 'single', options: MODES },
  { key: 'amountReceivedNow', label: 'Amount received now (Rs)', type: 'money' },
  // Split: each part (online / cash / card) with its amount; the amount received now is their total.
  { key: 'splits', label: 'Split parts', type: 'splits', onlyFor: ['Split'], wide: true },
  { key: 'utrReference', label: 'UTR / payment / tracking reference', type: 'text', hideFor: ['Cash', 'Split'] },
  { key: 'transactionId', label: 'Transaction ID', type: 'text', hideFor: ['Cash', 'Split'] },
  // Several same-day transfers: each UTR with its amount; the amount received now is their total.
  { key: 'utrEntries', label: 'UTRs (several transfers)', type: 'utrs', hideFor: ['Cash', 'Split'] },
  { key: 'payToBank', label: 'Paid to bank', type: 'bank', hideFor: ['Cash'] },
  { key: 'screenshots', label: 'Payment screenshots', type: 'files', hideFor: ['Cash'], wide: true },
  { key: 'cashHandedTo', label: 'Cash handed to', type: 'text', onlyFor: ['Cash'] },
  { key: 'cashReceiver', label: 'Cash receiver / signature', type: 'text', onlyFor: ['Cash'] },
  { key: 'paymentDate', label: 'Payment date', type: 'date' },
  { key: 'paymentTime', label: 'Time', type: 'time' },
  { key: 'paymentVerifiedBy', label: 'Payment verified by', type: 'text' },
  { key: 'paymentNotes', label: 'Payment notes', type: 'text', wide: true },
  { key: 'plan', label: 'Approved plan', type: 'single', options: PLANS },
  { key: 'part1Amount', label: 'Part 1 (Rs)', type: 'money' }, { key: 'part1Due', label: 'Due after Part 1', type: 'due' },
  { key: 'part2Amount', label: 'Part 2 (Rs)', type: 'money' }, { key: 'part2Due', label: 'Due after Part 2', type: 'due' },
  { key: 'part3Amount', label: 'Part 3 (Rs)', type: 'money' }, { key: 'part3Due', label: 'Due after Part 3', type: 'due' },
  { key: 'part1DueNote', label: 'Part 1 due (earlier note)', type: 'dueNote' },
  { key: 'part2DueNote', label: 'Part 2 due (earlier note)', type: 'dueNote' },
  { key: 'part3DueNote', label: 'Part 3 due (earlier note)', type: 'dueNote' },
];
const SECTION_G = [
  { key: 'emiProvider', label: 'Bank / EMI card / provider', type: 'text' },
  { key: 'emiTxnRef', label: 'Application / Txn ref', type: 'text' },
  { key: 'emiApprovedAmount', label: 'Approved amount (Rs)', type: 'money' },
  { key: 'emiTenure', label: 'Tenure', type: 'text' },
  { key: 'emiPerMonth', label: 'EMI / month (Rs)', type: 'money' },
  { key: 'emiStatus', label: 'Status', type: 'single', options: EMI_STATUSES },
  { key: 'emiVerifiedBy', label: 'Verified by', type: 'text' },
  { key: 'emiApprovalDate', label: 'Approval date', type: 'date' },
  { key: 'emiNote', label: 'EMI note', type: 'text', wide: true },
];
const SECTION_H = [
  { key: 'paperImages', label: 'PO paper (image)', type: 'files', wide: true },
  // Generated on conversion (PO-1234); shown read-only on the paper.
  { key: 'poNo', label: 'PO No.', type: 'auto' },
  // Required on every new PO (conversion and a later phase): the medicine supply and the patient age (age group).
  { key: 'supplyOrder', label: 'Medicine supply on this PO', type: 'single', options: [...SUPPLY_OPTIONS.map((option) => option.label), CUSTOM_PICK_LABEL], wide: true, required: true },
  // Only for a custom supply: how long the medicine is, in months and days (a Mental Health package can be 45 days).
  // Saved into the supply label ("Custom: 4 months", "Custom: 45 days", "Custom: 1 month 15 days").
  { key: 'supplyMonths', label: 'Custom supply: months (0 - 12)', type: 'text', numeric: true, showWhen: { key: 'supplyOrder', custom: true } },
  { key: 'supplyDays', label: 'Custom supply: days (0 - 360)', type: 'text', numeric: true, showWhen: { key: 'supplyOrder', custom: true } },
  // The patient's age for this phase; the dose age group is worked out from it (never picked by hand). Both are
  // read-only for In Transit and the Medicine Department.
  { key: 'patientAge', label: 'Patient age (this phase)', type: 'text', required: true },
  { key: 'ageGroup', label: 'Age group (medicine dose, from the age)', type: 'ageGroup' },
  { key: 'poDate', label: 'PO date', type: 'date' },
  { key: 'orderedTreatment', label: 'Ordered treatment / phase', type: 'text', wide: true },
  { key: 'formulationRef', label: 'Customized formulation / medicine order ref.', type: 'text', wide: true },
  { key: 'medicineReadyDate', label: 'Medicine ready expected date', type: 'date' },
  { key: 'guardianName', label: 'Patient / guardian name', type: 'text' },
  { key: 'relationship', label: 'Relationship', type: 'text' },
  { key: 'guardianMobile', label: 'Mobile', type: 'text' },
  { key: 'consentTaken', label: 'Consent and signature taken', type: 'check' },
  { key: 'counsellorWitness', label: 'Counsellor / witness', type: 'text' },
  { key: 'consentDate', label: 'Consent date', type: 'date' },
];
const ALL_FIELDS = [...SECTION_F, ...SECTION_G, ...SECTION_H];

const text = (value, max = 200) => String(value ?? '').trim().slice(0, max);
const fail = (message) => Object.assign(new Error(message), { statusCode: 400 });
const money = (value, label) => {
  const raw = String(value ?? '').replace(/,/g, '').trim();
  if (raw === '') return '';
  const amount = Number(raw);
  if (!Number.isFinite(amount) || amount < 0 || amount > 100000000 || Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-6) throw fail(`Enter a valid amount for ${label}`);
  return amount;
};

// The part of the "amount received now" paid by card: all of it on "Card (+3%)", the card parts of a split.
const paperCardAmount = (values) => (values.mode === 'Card (+3%)' ? Number(values.amountReceivedNow || 0)
  : values.mode === 'Split' ? cardAmountOf({ paymentMode: 'split', splits: values.splits }) : 0);
// The card charge of a paper: the one saved in its own box (`cardCharge`). A paper saved before that box existed has
// none: 3% on "Card (+3%)" and nothing on a split, as it always read.
const paperCardCharge = (values) => {
  const cardAmount = paperCardAmount(values);
  if (!(cardAmount > 0)) return 0;
  const saved = values.cardCharge;
  if (saved !== '' && saved !== undefined && saved !== null && Number.isFinite(Number(saved))) return Math.round(Number(saved) * 100) / 100;
  return values.mode === 'Card (+3%)' ? Math.round(cardAmount * CARD_RATE * 100) / 100 : 0;
};

// Worked out here, never trusted from the browser. The card charge is apart from the amount received: the
// outstanding balance is the fee less the amount received only.
const totals = (values, approvedFee) => {
  const fee = Number(approvedFee || 0);
  const received = Number(values.amountReceivedNow || 0);
  return {
    approvedProgramFee: fee,
    cardCharge: paperCardCharge(values),
    outstandingBalance: Math.max(fee - received, 0),
    poValue: fee,
    partPayment: received,
  };
};

// The approved plan and its parts belong to the post-counselling record (section E); the PO paper of a
// post-counselling patient always shows them from there (dues worked out again), so the two never disagree.
const planFromRecord = (record) => {
  const e = record?.e || {};
  const fee = record?.totals?.approvedProgramFee || 0;
  const parts = applyParts({ part1Amount: e.part1Amount ?? '', part2Amount: e.part2Amount ?? '', part3Amount: e.part3Amount ?? '' }, e, fee);
  return { plan: PLANS.includes(e.paymentPlan) ? e.paymentPlan : '', ...parts };
};

// First payment taken now: Part 1 of the plan, or the whole fee on a "Full" plan.
const firstPayment = (record) => {
  const e = record?.e || {};
  if (e.part1Amount !== '' && e.part1Amount !== undefined && e.part1Amount !== null) return e.part1Amount;
  if (e.paymentPlan === 'Full') return record?.totals?.approvedProgramFee ?? '';
  return '';
};

// First values shown when the form is opened: what is already known from the registration and the record.
// phase: the phase this purchase goes into (an existing patient buys their next phase).
const defaults = ({ record, registration, counselorName, today, phase = 1 }) => {
  const e = record?.e || {};
  const emi = e.paymentPlan === 'EMI';
  const categoryLabel = { mental_health: 'Mental Health', other: 'Other' }[registration?.category] || 'Autism / ADHD';
  const base = Object.fromEntries(ALL_FIELDS.map((field) => [field.key, field.type === 'check' ? false : field.type === 'files' ? [] : '']));
  return {
    ...base,
    cardCharge: '',
    mode: emi ? 'EMI' : '',
    plan: PLANS.includes(e.paymentPlan) ? e.paymentPlan : '',
    ...planFromRecord(record),
    amountReceivedNow: firstPayment(record),
    poDate: today, consentDate: today, paymentDate: today,
    orderedTreatment: `${categoryLabel} / Phase ${phase || 1}`,
    patientAge: String(registration?.age ?? '').trim(),
    ageGroup: AGE_BANDS[ageBandFor(registration?.age)] || '',
    guardianName: registration?.fatherName || registration?.motherName || '',
    guardianMobile: registration?.fatherNumber || registration?.motherNumber || '',
    counsellorWitness: counselorName || '',
  };
};

// allowOverpaid: the Admin's edit of a PO whose payment is already fixed (utils/poFullEdit.js) may bring the PO value
// below what was received; the payment itself is not changed there.
const cleanPurchase = (raw = {}, approvedFee, { allowOverpaid = false } = {}) => {
  const values = {};
  for (const field of ALL_FIELDS) {
    const value = raw?.[field.key];
    if (field.type === 'check') values[field.key] = value === true || value === 'true';
    else if (field.type === 'single') values[field.key] = field.options.includes(value) || (field.key === 'supplyOrder' && (supplyOptionByLabel(value)?.custom || isCustomPick(value))) ? value : '';
    else if (field.type === 'money') values[field.key] = money(value, field.label);
    else if (field.type === 'due' || field.type === 'dueNote') continue; // worked out after the loop
    else if (field.type === 'utrs' || field.type === 'splits') continue; // worked out after the loop
    else if (field.type === 'ageGroup') continue; // worked out from the age after the loop
    else if (field.type === 'bank') {
      const id = text(value, 24);
      if (id && !/^[a-f0-9]{24}$/i.test(id)) throw fail('Select a valid bank');
      values[field.key] = id;
    } else if (field.type === 'files') {
      values[field.key] = (Array.isArray(value) ? value : [])
        .filter((file) => /^\/uploads\/payments\/[A-Za-z0-9._-]+$/.test(String(file?.url || '')))
        .slice(0, 10)
        .map((file) => ({ url: String(file.url), fileName: text(file.fileName || 'Payment screenshot', 255) }));
    }
    else if (field.type === 'date') {
      const v = text(value, 10);
      if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw fail(`Enter a valid date for ${field.label}`);
      values[field.key] = v;
    } else if (field.type === 'time') {
      const v = text(value, 5);
      if (v && !TIME_PATTERN.test(v)) throw fail('Enter a valid time');
      values[field.key] = v;
    } else values[field.key] = text(value, field.wide ? 500 : 200);
  }
  {
    const utrs = resolveUtrs({ entries: parseUtrEntries(raw?.utrEntries), amount: values.amountReceivedNow, utr: values.utrReference, transactionId: values.transactionId });
    values.utrEntries = utrs.utrEntries;
    if (utrs.utrEntries.length) { values.utrReference = utrs.utr.slice(0, 1000); values.transactionId = utrs.transactionId.slice(0, 1000); values.amountReceivedNow = utrs.amount; }
  }
  values.splits = [];
  if (values.mode === 'Split' && parseSplits(raw?.splits).length) {
    const split = resolveSplit(raw.splits);
    Object.assign(values, { splits: split.splits, amountReceivedNow: split.amount, utrReference: split.utr.slice(0, 1000), transactionId: '', utrEntries: [] });
  }
  if (values.mode === 'Cash') { values.utrReference = ''; values.transactionId = ''; values.payToBank = ''; values.screenshots = []; values.utrEntries = []; }
  else { values.cashHandedTo = ''; values.cashReceiver = ''; }
  // Card charge: typed in its own box beside the amount, 3% of the card amount when the box is left empty. It is
  // never part of the amount received, so the balance goes down by the amount only.
  {
    const cardAmount = paperCardAmount(values);
    values.cardCharge = cardAmount > 0 ? chargeFor(cardAmount, raw?.cardCharge) : '';
  }
  if (!allowOverpaid && Number(values.amountReceivedNow || 0) > Number(approvedFee || 0)) throw fail('The amount received cannot be more than the approved program fee');
  applyParts(values, raw, approvedFee);
  values.ageGroup = AGE_BANDS[ageBandFor(values.patientAge)] || '';
  // Custom supply: the months and days typed become the supply label. Without them the paper stays
  // "Custom (months / days)" (a draft); converting then asks for the supply.
  const saved = supplyOptionByLabel(values.supplyOrder);
  const customPicked = isCustomPick(values.supplyOrder) || Boolean(saved?.custom);
  if (customPicked) {
    const typedMonths = String(values.supplyMonths ?? '').trim();
    const typedDays = String(values.supplyDays ?? '').trim();
    const typed = typedMonths !== '' || typedDays !== '';
    const months = typed ? Number(typedMonths || 0) : saved?.customMonths || 0;
    const days = typed ? Number(typedDays || 0) : saved?.customDays || 0;
    if (typed && !customLengthOk(months, days)) throw fail(`Custom supply: enter the months (0 to 12) and days of medicine, from 1 day to ${CUSTOM_MAX_DAYS / 30} months in all`);
    const option = typed || saved ? customOption(months, days) : null;
    values.supplyMonths = option ? String(months) : '';
    values.supplyDays = option ? String(days) : '';
    values.supplyOrder = option ? option.label : CUSTOM_PICK_LABEL;
  } else { values.supplyMonths = ''; values.supplyDays = ''; }
  return { values, totals: totals(values, approvedFee) };
};

const definitions = () => ({ sectionF: SECTION_F, sectionG: SECTION_G, sectionH: SECTION_H, cardRate: CARD_RATE });
// Keys of the PO paper that come from the post-counselling record and are not typed on the paper.
const RECORD_PLAN_KEYS = ['plan', 'part1Amount', 'part2Amount', 'part3Amount', 'part1Due', 'part2Due', 'part3Due', 'part1DueNote', 'part2DueNote', 'part3DueNote'];

// A saved PO paper as Patient Details shows it: the paper image(s) and the main PO details only. The amounts (PO value,
// paid, outstanding) are not copied here: the page works them out from the phase's own payments, so they stay current.
const PO_DETAIL_KEYS = ['poNo', 'poDate', 'orderedTreatment', 'supplyOrder', 'medicineReadyDate', 'formulationRef'];
const describePoPaper = (poPaper) => {
  if (!poPaper?.values) return null;
  const values = poPaper.values;
  const details = SECTION_H.filter((field) => PO_DETAIL_KEYS.includes(field.key))
    .filter((field) => values[field.key] !== '' && values[field.key] !== undefined && values[field.key] !== null)
    .map((field) => ({ label: field.label, value: String(values[field.key]) }));
  return {
    poNo: values.poNo || '', details,
    images: Array.isArray(values.paperImages) ? values.paperImages : [],
    savedAt: poPaper.savedAt || null, savedByName: poPaper.savedByName || '', source: poPaper.source || '',
  };
};

module.exports = { describePoPaper, MODES, PLANS, EMI_STATUSES, ALL_FIELDS, totals, defaults, cleanPurchase, definitions, planFromRecord, firstPayment, RECORD_PLAN_KEYS };
