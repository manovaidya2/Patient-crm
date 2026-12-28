// The Admin edits everything that is filled when a purchase order is made, on the same PO paper (asked 2026-12-28:
// "jo bhi PO mein details add karte waqt fill hoti hain sabkuch edit kar sake"). The Super Admin works as the Admin.
// It builds on utils/poAdminEdit.js (PO value, treatment name, notes): no step is undone, and every change is kept
// on the PO with who, when and why.
//   - The PO paper (sections F, G, H) is edited as a whole. Only what really differs is a change.
//   - What other records carry follows: the PO's own fields, the phase's copy of the paper, the ready date, and the
//     payment entered with the PO.
//   - A few things are closed once other work stands on them (`editLocks`). The form shows them greyed with the
//     reason, and the server keeps them as they are whatever is sent:
//       the payment entered with the PO  - once it is verified or cancelled (a verified payment is corrected by
//                                          cancelling or refunding it), or when it was edited on its own since;
//       the supply and the patient age   - once the Medicine Department accepted the request (its sheet is made
//                                          from them). The ready date stays open;
//       the phase                        - once medicine is requested, and for a PO tied to another record
//                                          (made at conversion, a balance PO, a carried balance);
//       the exception payment            - once the PO is verified or the exception is approved.
// Free of the database, so it can be tested alone: the controller loads and saves.
const mongoose = require('mongoose');
const { ALL_FIELDS, cleanPurchase } = require('./purchaseOrderRecord');
const { AGE_BANDS, supplyOption } = require('../constants/supplyPlans');
const { splitText } = require('./splitPayment');
const { paymentsOfPo } = require('./poPayment');

const rs = (n) => `Rs ${Number(n || 0).toLocaleString('en-IN')}`;
const short = (value, max = 200) => { const v = String(value ?? '').trim().replace(/[\r\n\t]+/g, ' '); return v.length > max ? `${v.slice(0, max - 3)}...` : v; };
const istDay = (date) => (date ? new Date(new Date(date).getTime() + 330 * 60000).toISOString().slice(0, 10) : '');
const blank = (field) => (field.type === 'check' ? false : ['files', 'utrs', 'splits'].includes(field.type) ? [] : '');

// The payment typed on the paper: these keys make the phase payment that was saved with the PO.
const PAYMENT_KEYS = ['mode', 'amountReceivedNow', 'splits', 'utrReference', 'transactionId', 'utrEntries', 'payToBank', 'screenshots', 'cashHandedTo', 'cashReceiver', 'paymentDate', 'cardCharge'];
// Decided in post counselling; the Medicine Department's sheet is made from the supply and the age group.
const PLAN_KEYS = ['supplyOrder', 'supplyMonths', 'supplyDays', 'patientAge'];
const FILE_KEYS = ALL_FIELDS.filter((field) => field.type === 'files').map((field) => field.key);
// Worked out, never typed: not a change of their own.
const WORKED_OUT = new Set(['due', 'dueNote', 'auto', 'ageGroup']);
// The months / days of a custom supply are read in the supply label ("Custom: 4 months").
const IN_LABEL = new Set(['supplyMonths', 'supplyDays']);
const CARD_CHARGE = { key: 'cardCharge', label: 'Card charge (Rs)', type: 'money' };
const COMPARED = ALL_FIELDS.filter((field) => !WORKED_OUT.has(field.type) && !IN_LABEL.has(field.key))
  .flatMap((field) => (field.key === 'amountReceivedNow' ? [field, CARD_CHARGE] : [field]));

// The PO paper as the PO stands now: the saved paper, with what the PO itself holds since (supply, ready date, age,
// PO paper images) on top, so the form opens on today's truth and not on the day the paper was filled.
const editValues = (po, { patientAge = '' } = {}) => {
  const saved = po.paperValues && typeof po.paperValues === 'object' ? po.paperValues : {};
  const values = { cardCharge: saved.cardCharge ?? '' };
  for (const field of ALL_FIELDS) values[field.key] = saved[field.key] ?? blank(field);
  values.poNo = po.poNumber || '';
  values.paperImages = (po.paperImages || []).filter((file) => file?.url).map((file) => ({ url: String(file.url), fileName: file.fileName || 'PO paper' }));
  const supply = supplyOption(po.supplyPlan, po.supplyPart);
  if (supply) Object.assign(values, { supplyOrder: supply.label, supplyMonths: supply.custom ? String(supply.customMonths) : '', supplyDays: supply.custom ? String(supply.customDays) : '' });
  if (po.medicineReadyDate) values.medicineReadyDate = istDay(po.medicineReadyDate);
  if (String(patientAge || '').trim()) values.patientAge = String(patientAge).trim();
  if (AGE_BANDS[po.ageBand]) values.ageGroup = AGE_BANDS[po.ageBand];
  return values;
};

// Whether the PO's own treatment name and notes still say what its paper says. While they do, they follow the paper;
// once they differ (a PO made at conversion, or changed on its own) each has its own box.
const inStep = (po) => {
  const paper = po.paperValues && typeof po.paperValues === 'object' ? po.paperValues : {};
  return {
    packageName: (po.packageName || '') === short(paper.orderedTreatment, 200),
    notes: (po.notes || '') === String(paper.paymentNotes ?? '').trim().slice(0, 2000),
  };
};

const idTime = (id) => { try { return new mongoose.Types.ObjectId(String(id)).getTimestamp().getTime(); } catch { return 0; } };
// The phase payment that was saved from the paper when the PO was made: linked to the PO and added with it.
const paperPaymentOf = (po, stage) => {
  const received = Number(po.paperValues?.amountReceivedNow || 0);
  // A PO's own id carries the moment it was made, for one without a saved creation time.
  const made = po.createdAt ? new Date(po.createdAt).getTime() : idTime(po._id);
  if (!(received > 0) || !made) return null;
  const linked = new Set((po.paymentIds || []).map(String));
  const near = (stage?.payments || []).filter((p) => linked.has(String(p._id)) && Math.abs(idTime(p._id) - made) <= 10 * 60000);
  return near.find((p) => Number(p.amount) === received) || (near.length === 1 ? near[0] : null);
};

// What is closed on this PO now, each with the reason shown on the form ('' = open).
// accepted: the Medicine Department accepted the medicine request. phasePos: every PO of this PO's phase.
const editLocks = ({ po, stage, request = null, accepted = false, phasePos = [] }) => {
  const locks = { payment: '', plan: '', phase: '', exception: '' };
  const received = Number(po.paperValues?.amountReceivedNow || 0);
  const payment = paperPaymentOf(po, stage);
  if (!(received > 0)) locks.payment = 'No payment was entered with this PO. Add one with "Add payment" on the PO page.';
  else if (!payment) locks.payment = 'The payment entered with this PO is not found on it any more. Correct payments on the payment itself, in Patient Details.';
  else if (payment.approvalStatus === 'approved') locks.payment = 'The payment entered with this PO is verified. A verified payment is corrected by cancelling or refunding it, on the payment itself.';
  else if (payment.approvalStatus !== 'pending') locks.payment = 'The payment entered with this PO is cancelled.';
  else if (Number(payment.amount) !== received) locks.payment = 'The payment entered with this PO was edited on its own afterwards. Correct it on the payment itself, in Patient Details.';

  if (accepted) locks.plan = 'The Medicine Department has accepted the medicine request, so the supply and the patient age stay as they are. The ready date can still be changed.';

  const linked = new Set((po.paymentIds || []).map(String));
  const own = (stage?.payments || []).filter((p) => linked.has(String(p._id)));
  if (po.source === 'conversion') locks.phase = 'This PO was made when the patient was converted: it stays in the phase of that visit.';
  else if (po.source !== 'manual') locks.phase = 'An older PO stays in its phase.';
  else if (request && request.status !== 'cancelled') locks.phase = 'Medicine is already requested on this PO. Revert the medicine request first to move the PO to another phase.';
  else if (po.previousPo || po.previousPoNumber) locks.phase = `This PO was made for the balance of ${po.previousPoNumber || 'another PO'}: it stays in that phase.`;
  else if (po.carriedForwardTo) locks.phase = `The balance of this PO was carried to ${po.carriedForwardToNumber || 'a newer PO'}: it stays in its phase.`;
  else if (own.some((p) => (p.refunds || []).length)) locks.phase = 'A payment on this PO has a refund: it stays in its phase.';
  else if (stage && paymentsOfPo(stage, po, phasePos).length > own.length) locks.phase = `Phase ${po.phase} has a payment that counts on this PO but is not linked to it. Settle that payment first.`;

  if (po.status !== 'pending') locks.exception = 'The exception payment is decided while the PO waits for verification.';
  else if (po.exceptionPayment?.required && po.exceptionPayment.approvedAt) locks.exception = 'The exception payment is already approved.';
  else if (!po.exceptionPayment?.required && po.detailsVerifiedAt) locks.exception = 'In Transit has already verified the PO details.';
  return locks;
};
// The paper boxes that stay as they are.
const lockedKeys = (locks) => [...(locks.payment ? PAYMENT_KEYS : []), ...(locks.plan ? PLAN_KEYS : [])];

// Files of the paper: the ones already on the PO are kept as they are (older ones were uploaded elsewhere); a new one
// must come from the PO upload.
const NEW_FILE = /^\/uploads\/payments\/[A-Za-z0-9._-]+$/;
const keepFiles = (raw, known = []) => {
  const byUrl = new Map((known || []).map((file) => [String(file.url), file]));
  const out = [];
  for (const file of Array.isArray(raw) ? raw : []) {
    const url = String(file?.url || '');
    if (!url || out.some((kept) => kept.url === url)) continue;
    if (byUrl.has(url)) out.push({ url, fileName: byUrl.get(url).fileName || 'File' });
    else if (NEW_FILE.test(url)) out.push({ url, fileName: short(file.fileName || 'File', 255) });
  }
  return out.slice(0, 30);
};

// The paper cleaned the same way as when a PO is made, so two papers can be compared box by box.
// known: the files already on the PO, by box. tolerant: an old paper that would not pass today is taken as it is.
const normalise = (raw, fee, known = {}, { tolerant = false, allowOverpaid = false } = {}) => {
  let values;
  try { values = cleanPurchase(raw, fee, { allowOverpaid }).values; } catch (error) { if (!tolerant) throw error; values = { ...raw }; }
  for (const key of FILE_KEYS) values[key] = keepFiles(raw?.[key], known[key]);
  if (values.mode === 'Cash') values.screenshots = [];
  return values;
};

const same = (field, a, b) => {
  const of = (value) => {
    if (field.type === 'check') return value === true || value === 'true' ? '1' : '';
    if (field.type === 'money') return value === '' || value === null || value === undefined ? '' : String(Number(value));
    if (field.type === 'files') return (Array.isArray(value) ? value : []).map((file) => file?.url || '').join('|');
    if (field.type === 'utrs' || field.type === 'splits') return JSON.stringify(Array.isArray(value) ? value : []);
    return String(value ?? '').trim();
  };
  return of(a) === of(b);
};
const show = (field, value, bankName = '') => {
  if (field.type === 'check') return value === true || value === 'true' ? 'Yes' : 'No';
  const list = Array.isArray(value) ? value : [];
  if (field.type === 'files') return list.length ? short(`${list.length} file${list.length === 1 ? '' : 's'} (${list.map((file) => file.fileName || 'file').join(', ')})`) : 'none';
  if (field.type === 'utrs') return list.length ? short(list.map((row) => `${row.utr || row.transactionId || '-'} (${rs(row.amount)})`).join(', ')) : 'none';
  if (field.type === 'splits') return list.length ? short(splitText({ splits: list })) : 'none';
  if (value === '' || value === null || value === undefined) return 'none';
  if (field.type === 'money') return rs(value);
  if (field.type === 'bank') return short(bankName) || 'selected';
  return short(value);
};

// What changed on the paper: [{ field, label, from, to }], in the order of the paper.
const paperChanges = (before, after, { bankBefore = '', bankAfter = '' } = {}) => COMPARED
  .filter((field) => !same(field, before[field.key], after[field.key]))
  .map((field) => ({ field: field.key, label: field.label, from: show(field, before[field.key], bankBefore), to: show(field, after[field.key], bankAfter) }));

// The payment entered with the PO, written again from the corrected paper. Who added it, its id and its
// verification state stay; who edited it is marked.
const PAYMENT_FIELDS = ['amount', 'date', 'paymentMode', 'payToBank', 'payToBankName', 'utr', 'transactionId', 'receivedBy', 'splits', 'paidByCard', 'cardCharge', 'utrEntries', 'screenshotUrl', 'screenshotFiles', 'notes'];
const rewritePayment = (payment, next, user, now = new Date()) => {
  for (const key of PAYMENT_FIELDS) payment[key] = next[key];
  payment.editedByName = user.name;
  payment.editedAt = now;
  return payment;
};

const plainOf = (doc) => (doc?.toObject ? doc.toObject() : { ...doc });
// Moves a PO that has no medicine request yet to another phase. Its payments go with it; what the old phase took
// from this PO (its PO number, total, package and paper) is given back, and the new phase takes them the way a new PO
// gives them. `otherOldPos`: the other POs left in the old phase, newest first. Returns lines for the log.
const movePhase = ({ po, from, to, otherOldPos = [], user, now = new Date() }) => {
  const also = [];
  const linked = new Set((po.paymentIds || []).map(String));
  const moving = (from.payments || []).filter((p) => linked.has(String(p._id)));
  if (moving.length) {
    for (const payment of moving) to.payments.push(plainOf(payment));
    from.payments = (from.payments || []).filter((p) => !linked.has(String(p._id)));
    also.push(`${moving.length} payment${moving.length === 1 ? '' : 's'} (${rs(moving.reduce((sum, p) => sum + Number(p.amount || 0), 0))}) moved to Phase ${to.number}`);
  }
  if (from.purchaseOrder === po.poNumber) {
    from.purchaseOrder = otherOldPos[0]?.poNumber || '';
    if (!otherOldPos.length) {
      if (Number(from.totalAmount || 0) === Number(po.amount || 0)) from.totalAmount = 0;
      if ((from.packageName || '') === (po.packageName || '')) from.packageName = '';
    }
  }
  if (from.poPaper?.values?.poNo === po.poNumber) from.poPaper = null;
  if (!String(to.purchaseOrder || '').trim()) to.purchaseOrder = po.poNumber;
  if (!Number(to.totalAmount || 0)) to.totalAmount = Number(po.amount || 0);
  if (!to.packageName && po.packageName) to.packageName = po.packageName;
  if (!to.poPaper && po.paperValues) {
    const { totals: paperTotals, ...values } = po.paperValues;
    to.poPaper = { values, totals: { ...(paperTotals || {}) }, savedAt: now, savedByName: user.name, source: 'purchase_order' };
  }
  if (!to.transit) to.transit = {};
  if (!to.transit.enteredAt) to.transit.enteredAt = now;
  if (po.medicineReadyDate && !to.transit.expectedReadyDate) to.transit.expectedReadyDate = po.medicineReadyDate;
  po.phase = to.number;
  return also;
};

module.exports = { PAYMENT_KEYS, PLAN_KEYS, editValues, inStep, paperPaymentOf, editLocks, lockedKeys, keepFiles, normalise, paperChanges, rewritePayment, movePhase, istDay };
