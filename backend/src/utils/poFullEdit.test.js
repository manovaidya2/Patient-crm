// The Admin edits the whole PO form: what the form opens on, what is closed and why, what counts as a change.
const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { editValues, inStep, paperPaymentOf, editLocks, lockedKeys, keepFiles, normalise, paperChanges, rewritePayment, movePhase, PAYMENT_KEYS, PLAN_KEYS } = require('./poFullEdit');

const made = new Date('2026-12-28T06:00:00.000Z');
const idAt = (date) => mongoose.Types.ObjectId.createFromTime(Math.floor(new Date(date).getTime() / 1000));
const payment = (extra = {}) => ({ _id: idAt(made), amount: 5000, approvalStatus: 'pending', paymentMode: 'cash', ...extra });
const order = (extra = {}) => ({
  _id: idAt(made), poNumber: 'PO-1001', phase: 1, status: 'pending', source: 'manual', amount: 40000, createdAt: made,
  packageName: 'Autism / Phase 1', notes: '', paperImages: [{ url: '/uploads/purchase-orders/old.jpg', fileName: 'old.jpg' }], paymentIds: [],
  supplyPlan: '1+5', supplyPart: 'first', ageBand: '4-12', medicineReadyDate: new Date('2026-12-31T18:30:00.000Z'),
  paperValues: { mode: 'Cash', amountReceivedNow: 5000, cashReceiver: 'Prachi', orderedTreatment: 'Autism / Phase 1', paymentNotes: '', supplyOrder: 'Full 6 months', patientAge: '6', guardianName: 'Parent', payToBankName: '' },
  ...extra,
});

test('the form opens on the PO as it stands now, not on the day the paper was filled', () => {
  const values = editValues(order(), { patientAge: '7' });
  assert.deepEqual([values.supplyOrder, values.medicineReadyDate, values.patientAge, values.ageGroup, values.poNo], ['1+5: First 1 month', '2027-01-01', '7', 'Above 4 - 12 years', 'PO-1001']);
  assert.deepEqual(values.paperImages, [{ url: '/uploads/purchase-orders/old.jpg', fileName: 'old.jpg' }]);
  assert.deepEqual([values.guardianName, values.consentTaken, values.screenshots, values.emiProvider], ['Parent', false, [], ''], 'a box never filled opens empty');
  const custom = editValues(order({ supplyPlan: 'C1m15d', supplyPart: 'full' }));
  assert.deepEqual([custom.supplyOrder, custom.supplyMonths, custom.supplyDays], ['Custom: 1 month 15 days', '1', '15']);
  // An old PO without a paper.
  const bare = editValues(order({ paperValues: null, supplyPlan: '', supplyPart: '', ageBand: '', medicineReadyDate: null }));
  assert.deepEqual([bare.supplyOrder, bare.medicineReadyDate, bare.patientAge, bare.mode], ['', '', '', '']);
  assert.deepEqual(inStep(order()), { packageName: true, notes: true });
  assert.deepEqual(inStep(order({ packageName: 'Six months', notes: 'changed on its own' })), { packageName: false, notes: false });
});

test('the payment entered with the PO is found by when it was added; it is open only while it waits and still matches the paper', () => {
  const p = payment();
  const later = payment({ _id: idAt('2026-12-29T06:00:00.000Z'), amount: 5000 });
  const po = order({ paymentIds: [later._id, p._id] });
  assert.equal(paperPaymentOf(po, { payments: [later, p] }), p, 'a payment added the next day is not the one of the paper');
  assert.equal(paperPaymentOf(order({ paymentIds: [later._id] }), { payments: [later] }), null);
  assert.equal(paperPaymentOf(order({ paymentIds: [p._id], createdAt: undefined }), { payments: [p] }), p, 'the PO id carries its creation time too');
  const lock = (pay, extra = {}) => editLocks({ po: order({ paymentIds: pay ? [pay._id] : [], ...extra }), stage: { payments: pay ? [pay] : [] } }).payment;
  assert.equal(lock(p), '');
  assert.match(lock(payment({ approvalStatus: 'approved' })), /is verified/);
  assert.match(lock(payment({ approvalStatus: 'cancelled' })), /is cancelled/);
  assert.match(lock(payment({ amount: 6000 })), /edited on its own/);
  assert.match(lock(null), /not found on it any more/);
  assert.match(lock(null, { paperValues: { amountReceivedNow: '' } }), /No payment was entered/);
  assert.deepEqual(lockedKeys({ payment: 'x', plan: '' }), PAYMENT_KEYS);
  assert.deepEqual(lockedKeys({ payment: '', plan: 'x' }), PLAN_KEYS);
});

test('the phase is closed for a PO that other records stand on; the exception only moves while the PO waits', () => {
  const p = payment();
  const stage = { number: 1, payments: [p] };
  const phase = (extra = {}, more = {}) => editLocks({ po: order({ paymentIds: [p._id], ...extra }), stage, ...more }).phase;
  assert.equal(phase(), '');
  assert.match(phase({ source: 'conversion' }), /converted/);
  assert.match(phase({ source: 'legacy' }), /older PO/);
  assert.match(phase({}, { request: { status: 'requested' } }), /Medicine is already requested/);
  assert.equal(phase({}, { request: { status: 'cancelled' } }), '');
  assert.match(phase({ previousPoNumber: 'PO-0900' }), /balance of PO-0900/);
  assert.match(phase({ carriedForwardTo: 'x', carriedForwardToNumber: 'PO-1100' }), /carried to PO-1100/);
  assert.match(editLocks({ po: order({ paymentIds: [p._id] }), stage: { number: 1, payments: [{ ...p, refunds: [{}] }] } }).phase, /refund/);
  // A payment of the phase that counts on this PO without being linked to it would be left behind.
  const loose = payment({ _id: idAt('2026-12-28T08:00:00.000Z') });
  assert.match(editLocks({ po: order({ paymentIds: [p._id], ownPaymentsOnly: true }), stage: { number: 1, payments: [p, loose] } }).phase, /not linked to it/);
  assert.match(editLocks({ po: order(), stage, accepted: true }).plan, /has accepted the medicine request/);
  const exception = (extra) => editLocks({ po: order(extra), stage }).exception;
  assert.equal(exception({}), '');
  assert.match(exception({ status: 'verified' }), /while the PO waits/);
  assert.match(exception({ exceptionPayment: { required: true, approvedAt: new Date() } }), /already approved/);
  assert.match(exception({ detailsVerifiedAt: new Date() }), /already verified the PO details/);
  assert.equal(exception({ detailsVerifiedAt: new Date(), exceptionPayment: { required: true } }), '', 'an open exception can still be taken off');
});

test('files already on the PO are kept wherever they were uploaded; a new one must come from the PO upload', () => {
  const known = [{ url: '/uploads/purchase-orders/old.jpg', fileName: 'old.jpg' }];
  const kept = keepFiles([{ url: '/uploads/purchase-orders/old.jpg', fileName: 'renamed.jpg' }, { url: '/uploads/payments/new-1.png', fileName: 'new.png' }, { url: '/uploads/payments/new-1.png' }, { url: 'https://evil.example/x.png' }, { url: '/uploads/purchase-orders/other.jpg' }], known);
  assert.deepEqual(kept, [{ url: '/uploads/purchase-orders/old.jpg', fileName: 'old.jpg' }, { url: '/uploads/payments/new-1.png', fileName: 'new.png' }]);
  assert.deepEqual(keepFiles(undefined, known), []);
});

test('only a box that really differs is a change, and it is written the way it reads', () => {
  const po = order();
  const base = editValues(po, { patientAge: '6' });
  const known = { paperImages: base.paperImages, screenshots: base.screenshots };
  const before = normalise(base, 40000, known, { tolerant: true, allowOverpaid: true });
  assert.deepEqual(paperChanges(before, normalise({ ...base }, 40000, known)), [], 'the form sent back as it is');
  const after = normalise({ ...base, amountReceivedNow: '6,000', guardianName: ' Father ', consentTaken: 'true', supplyOrder: 'Custom (months / days)', supplyMonths: '1', supplyDays: '15', poDate: '2026-12-28', paperImages: [] }, 40000, known);
  assert.deepEqual(paperChanges(before, after).map((c) => [c.field, c.from, c.to]), [
    ['amountReceivedNow', 'Rs 5,000', 'Rs 6,000'], ['paperImages', '1 file (old.jpg)', 'none'], ['supplyOrder', '1+5: First 1 month', 'Custom: 1 month 15 days'],
    ['poDate', 'none', '2026-12-28'], ['guardianName', 'Parent', 'Father'], ['consentTaken', 'No', 'Yes'],
  ]);
  // The bank is named, and a paper that would not pass today is still compared (taken as it is).
  const bank = paperChanges({ ...before, mode: 'Online', payToBank: '' }, { ...before, mode: 'Online', payToBank: 'a'.repeat(24) }, { bankAfter: 'HDFC Clinic' });
  assert.deepEqual(bank.map((c) => [c.label, c.from, c.to]), [['Paid to bank', 'none', 'HDFC Clinic']]);
  assert.doesNotThrow(() => normalise({ ...base, poDate: '28/12/2026' }, 40000, known, { tolerant: true }));
  assert.throws(() => normalise({ ...base, poDate: '28/12/2026' }, 40000, known), /valid date/);
  assert.throws(() => normalise({ ...base, amountReceivedNow: '50000' }, 40000, known), /cannot be more/);
  assert.doesNotThrow(() => normalise({ ...base, amountReceivedNow: '50000' }, 40000, known, { allowOverpaid: true }));
});

test('the payment is the same payment after the correction: its id, who added it and its verification state stay', () => {
  const id = idAt(made);
  const p = { _id: id, amount: 5000, paymentMode: 'cash', receivedBy: 'Prachi', approvalStatus: 'pending', recordedByName: 'Meena', notes: 'old' };
  const at = new Date('2026-12-28T09:00:00.000Z');
  rewritePayment(p, { _id: 'another', amount: 6000, paymentMode: 'online', utr: 'UTR-9', receivedBy: '', approvalStatus: 'approved', recordedByName: 'Someone else', notes: 'new', screenshotFiles: [{ url: '/a.png' }] }, { name: 'Owner' }, at);
  assert.deepEqual([p._id, p.amount, p.paymentMode, p.utr, p.receivedBy, p.notes, p.approvalStatus, p.recordedByName, p.editedByName, p.editedAt], [id, 6000, 'online', 'UTR-9', '', 'new', 'pending', 'Meena', 'Owner', at]);
});

test('moving the PO to another phase: its payments go along, another PO keeps the old phase, a phase in use is not overwritten', () => {
  const p = payment();
  const foreign = payment({ _id: idAt('2026-12-01T06:00:00.000Z'), amount: 9000 });
  const po = order({ paymentIds: [p._id] });
  const from = { number: 1, purchaseOrder: 'PO-1001', totalAmount: 40000, packageName: 'Autism / Phase 1', payments: [foreign, p], poPaper: { values: { poNo: 'PO-1001' } }, transit: {} };
  const to = { number: 2, purchaseOrder: 'PO-0900', totalAmount: 25000, packageName: 'Phase 2 old', payments: [], poPaper: { values: { poNo: 'PO-0900' } } };
  const also = movePhase({ po, from, to, otherOldPos: [{ poNumber: 'PO-1005' }], user: { name: 'Owner' }, now: made });
  assert.deepEqual(also, ['1 payment (Rs 5,000) moved to Phase 2']);
  assert.equal(po.phase, 2);
  assert.deepEqual([from.payments, from.purchaseOrder, from.totalAmount, from.packageName, from.poPaper], [[foreign], 'PO-1005', 40000, 'Autism / Phase 1', null], 'the old phase still has a PO: its total stays');
  assert.deepEqual([to.payments.map((x) => String(x._id)), to.purchaseOrder, to.totalAmount, to.packageName, to.poPaper.values.poNo], [[String(p._id)], 'PO-0900', 25000, 'Phase 2 old', 'PO-0900'], 'a phase already in use keeps its own');
  assert.deepEqual([to.transit.enteredAt, to.transit.expectedReadyDate], [made, po.medicineReadyDate]);
});
