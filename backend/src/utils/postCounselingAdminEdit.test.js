const { test } = require('node:test');
const assert = require('node:assert/strict');
const adminEdit = require('./postCounselingAdminEdit');
const { cleanRecord } = require('./postCounselingRecord');
const { cleanPurchase } = require('./purchaseOrderRecord');
const controller = require('../controllers/postCounselingRecordController');
const Management = require('../models/AppointmentManagementEntry');
const PackageNotBoughtPatient = require('../models/PackageNotBoughtPatient');
const PurchaseOrder = require('../models/PurchaseOrder');
const SalesSheetAudit = require('../models/SalesSheetAudit');

// Reference 18,000 + 68,000 + 18,000 = 104,000; approved 42,000 in two parts.
const record = (extra = {}) => cleanRecord({ components: { selected: ['dosDontsDiet', 'ayurvedicFormulations', 'panchakarmaKit'], ayurvedicPrice: '68000' }, otherComponent: 'Speech notes', e: { approvedProgramFee: '42000', paymentPlan: '2 Parts', part1Amount: '10000', part2Amount: '32000', otherPlan: 'second part in a month' }, b: { decision: 'Proceeding' }, ...extra });
const labels = (changes) => changes.map((change) => change.label);

test('package not purchased: every box of sections C and E can be corrected, and each change is named', () => {
  const saved = record();
  const sent = structuredClone(saved);
  sent.components.selected = ['dosDontsDiet', 'ayurvedicFormulations', 'regularFollowUps'];
  sent.components.ayurvedicPrice = '60000';
  sent.e.approvedProgramFee = '50000';
  sent.e.paymentPlan = 'Full';
  sent.e.part1Amount = '50000';
  sent.e.part2Amount = '';
  const after = adminEdit.editedRecord(saved, sent);
  assert.deepEqual(after.components.selected, ['dosDontsDiet', 'ayurvedicFormulations', 'regularFollowUps']);
  assert.equal(after.totals.referenceValue, 108000);
  assert.equal(after.totals.approvedProgramFee, 50000);
  assert.equal(after.e.concession, 58000);
  assert.equal(after.e.part1Due, 0);
  assert.equal(after.b.decision, 'Proceeding', 'the answers that are not on the form stay');
  const changes = adminEdit.recordChanges(saved, after);
  assert.deepEqual(labels(changes), ['Components added', 'Components removed', 'Customized Ayurvedic Formulations price', 'Reference value', 'Approved program fee', 'Payment plan', 'Part 1', 'Part 2']);
  assert.equal(changes.find((c) => c.field === 'approvedProgramFee').from, 'Rs 42,000');
  assert.equal(changes.find((c) => c.field === 'approvedProgramFee').to, 'Rs 50,000');
  assert.equal(changes.find((c) => c.field === 'part2Amount').to, 'none');
});

test('nothing changed gives no change; the same rules as the Post Counselor apply', () => {
  const saved = record();
  assert.deepEqual(adminEdit.recordChanges(saved, adminEdit.editedRecord(saved, structuredClone(saved))), []);
  const tooHigh = structuredClone(saved);
  tooHigh.e.approvedProgramFee = '200000';
  assert.throws(() => adminEdit.editedRecord(saved, tooHigh), /cannot be more than the selected components value/);
  const noPrice = structuredClone(saved);
  noPrice.components.ayurvedicPrice = '';
  assert.throws(() => adminEdit.editedRecord(saved, noPrice), /Enter the price/);
});

test('converted: the components change, the fee, plan and parts stay with the purchase order', () => {
  const saved = record();
  const sent = structuredClone(saved);
  sent.components.selected = ['dosDontsDiet'];
  sent.components.ayurvedicPrice = '';
  sent.otherComponent = 'Diet chart only';
  sent.e.approvedProgramFee = '1';
  sent.e.paymentPlan = 'Full';
  sent.e.part1Amount = '1';
  sent.e.otherPlan = 'corrected note';
  const after = adminEdit.editedRecord(saved, sent, { converted: true });
  assert.deepEqual(after.components.selected, ['dosDontsDiet']);
  assert.equal(after.totals.referenceValue, 18000);
  assert.equal(after.totals.approvedProgramFee, 42000, 'the PO value is not moved by the components');
  assert.equal(after.e.concession, 0);
  assert.equal(after.e.paymentPlan, '2 Parts');
  assert.equal(after.e.part1Amount, 10000);
  assert.equal(after.e.part2Amount, 32000);
  assert.deepEqual(labels(adminEdit.recordChanges(saved, after)), ['Components removed', 'Customized Ayurvedic Formulations price', 'Other doctor-recommended component', 'Reference value', 'Other approved plan / note']);
  const none = structuredClone(saved);
  none.components.selected = [];
  assert.throws(() => adminEdit.editedRecord(saved, none, { converted: true }), /at least one/);
});

test('converted, fee without a concession: it is pinned to what the PO was made for', () => {
  const saved = cleanRecord({ components: { selected: ['dosDontsDiet', 'panchakarmaKit'] }, e: { paymentPlan: 'Full' } });
  assert.equal(saved.e.approvedProgramFee, '');
  assert.equal(saved.totals.approvedProgramFee, 36000);
  const sent = structuredClone(saved);
  sent.components.selected = ['dosDontsDiet', 'panchakarmaKit', 'regularFollowUps'];
  const after = adminEdit.editedRecord(saved, sent, { converted: true });
  assert.equal(after.totals.referenceValue, 66000);
  assert.equal(after.totals.approvedProgramFee, 36000);
  assert.equal(after.e.concession, 30000);
});

test('after the doctor changed the components: the value stays on the Post Counselor ticks, what else the record carries stays', () => {
  const saved = { ...record(), componentScopes: { dosDontsDiet: '3 sessions' } };
  saved.components = { ...saved.components, selected: ['dosDontsDiet', 'ayurvedicFormulations'], postCounselorSelected: ['dosDontsDiet', 'ayurvedicFormulations', 'panchakarmaKit'] };
  const sent = structuredClone(saved);
  sent.components.selected = ['dosDontsDiet', 'ayurvedicFormulations', 'familyCounselling'];
  const after = adminEdit.editedRecord(saved, sent, { converted: true });
  assert.deepEqual(after.components.selected, ['dosDontsDiet', 'ayurvedicFormulations', 'familyCounselling']);
  assert.deepEqual(after.components.postCounselorSelected, ['dosDontsDiet', 'ayurvedicFormulations', 'panchakarmaKit']);
  assert.equal(after.totals.referenceValue, 104000, 'worked out from the Post Counselor ticks');
  assert.equal(after.components.ayurvedicPrice, 68000);
  assert.deepEqual(after.componentScopes, { dosDontsDiet: '3 sessions' });
  assert.deepEqual(labels(adminEdit.recordChanges(saved, after)), ['Components added']);
});

test('why it was not purchased: the reason cannot be emptied, only what differs is a change', () => {
  const row = { reason: 'Will decide later', notes: '' };
  assert.deepEqual(adminEdit.notPurchasedEdit(row, { reason: 'Will decide later', notes: '' }), { changes: [], set: {} });
  const edit = adminEdit.notPurchasedEdit(row, { reason: 'Fee too high', notes: 'call the father' });
  assert.deepEqual(edit.set, { reason: 'Fee too high', notes: 'call the father' });
  assert.deepEqual(labels(edit.changes), ['Why it was not purchased', 'Package Not Bought notes']);
  assert.throws(() => adminEdit.notPurchasedEdit(row, { reason: '  ' }), /why the package was not purchased/);
});

const paperOf = (rec, extra = {}) => cleanPurchase({ mode: 'Cash', amountReceivedNow: '10000', cashReceiver: 'Prachi', poDate: '2026-10-18', orderedTreatment: 'Autism / Phase 1', plan: '2 Parts', part1Amount: '10000', part2Amount: '32000', ...extra }, rec.totals.approvedProgramFee);

test('the record follows a purchase order the Admin changed: value, plan, parts and the paper', () => {
  const rec = record();
  const paper = paperOf(rec);
  const pc = { record: rec, purchase: { savedAt: new Date('2026-10-18'), savedByName: 'Abhishek', values: { ...paper.values, poNo: 'PO-9' }, totals: paper.totals } };
  const same = { poNumber: 'PO-9', amount: 42000, paperValues: { ...paper.values, poNo: 'PO-9', totals: paper.totals } };
  assert.deepEqual(adminEdit.fromPo(pc, same), {}, 'a PO that says what the record says changes nothing');

  const edited = cleanPurchase({ ...paper.values, plan: '3 Parts', part1Amount: '10000', part2Amount: '15000', part3Amount: '15000', orderedTreatment: 'Autism / Phase 1 (corrected)' }, 40000);
  const set = adminEdit.fromPo(pc, { poNumber: 'PO-9', amount: 40000, paperValues: { ...edited.values, poNo: 'PO-9', totals: edited.totals } });
  const next = set['postCounseling.record'];
  assert.equal(next.e.approvedProgramFee, 40000);
  assert.equal(next.totals.approvedProgramFee, 40000);
  assert.equal(next.totals.referenceValue, 104000);
  assert.equal(next.e.concession, 64000);
  assert.equal(next.e.paymentPlan, '3 Parts');
  assert.equal(next.e.part2Amount, 15000);
  assert.equal(next.e.part3Due, 0);
  assert.deepEqual(next.components, rec.components, 'the components are not touched');
  const bought = set['postCounseling.purchase'];
  assert.equal(bought.values.orderedTreatment, 'Autism / Phase 1 (corrected)');
  assert.equal(bought.totals.approvedProgramFee, 40000);
  assert.equal(bought.totals.outstandingBalance, 30000);
  assert.equal(bought.savedByName, 'Abhishek', 'who filled the paper stays');
});

test('an EMI plan stays on the record when the PO paper has no plan', () => {
  const rec = record({ e: { approvedProgramFee: '42000', paymentPlan: 'EMI' } });
  const paper = cleanPurchase({ mode: 'EMI', poDate: '2026-10-18' }, 42000);
  const pc = { record: rec, purchase: { values: { ...paper.values, poNo: 'PO-9' }, totals: paper.totals } };
  const set = adminEdit.fromPo(pc, { poNumber: 'PO-9', amount: 45000, paperValues: { ...paper.values, poNo: 'PO-9', totals: paper.totals } });
  assert.equal(set['postCounseling.record'].e.paymentPlan, 'EMI');
  assert.equal(set['postCounseling.record'].totals.approvedProgramFee, 45000);
});

// The handler, with the database stubbed.
const OID = 'a'.repeat(24);
const PNB = 'd'.repeat(24);
const admin = { _id: 'e'.repeat(24), role: 'admin', name: 'Asha' };
const fields = { patientName: 'Riddhima', age: '4', category: 'autism_adhd', fatherName: 'Rajnish', fatherNumber: '8800611900' };
const makeEntry = (kind, extra = {}) => {
  const rec = record();
  const paper = paperOf(rec);
  return {
    _id: OID, appointmentCode: 'APT-1', appointmentDate: '2026-10-18', values: new Map([['6abb6329297d3a5387593670', 'R-3440']]), salesValues: new Map(),
    registration: { status: 'sent', postCounselor: 'b'.repeat(24), postCounselorName: 'Abhishek', consultationDate: '2026-10-18', fields: new Map(Object.entries(fields)) },
    postCounseling: { savedAt: new Date(), savedByName: 'Abhishek', record: rec, purchase: { savedAt: new Date(), values: { ...paper.values, poNo: kind === 'converted' ? 'PO-9' : '' }, totals: paper.totals }, outcome: { kind, byName: 'Abhishek', at: new Date(), packageNotBought: kind === 'not_purchased' ? PNB : null } },
    ...extra,
  };
};
const run = async (body, entry, user = admin) => {
  const restore = [];
  const stub = (target, name, fn) => { const old = target[name]; target[name] = fn; restore.push(() => { target[name] = old; }); };
  const log = { updates: [], rowUpdates: [], audits: [] };
  const row = { _id: PNB, reason: 'Will decide later', notes: '', status: 'open', packageDetails: { approvedProgramFee: 42000, decision: 'Proceeding' } };
  stub(Management, 'findById', (id) => { const found = entry; return Object.assign(Promise.resolve(found), { select: () => ({ lean: async () => found }) }); });
  stub(Management, 'findOneAndUpdate', async (filter, update) => {
    log.updates.push(update);
    const pc = { ...entry.postCounseling, adminEdits: [...(entry.postCounseling.adminEdits || []), update.$push['postCounseling.adminEdits']] };
    for (const [key, value] of Object.entries(update.$set || {})) pc[key.replace('postCounseling.', '')] = value;
    return { ...entry, postCounseling: pc };
  });
  stub(Management, 'updateOne', async () => ({}));
  stub(PackageNotBoughtPatient, 'findById', (id) => Object.assign(Promise.resolve(row), { select: () => ({ lean: async () => row }) }));
  stub(PackageNotBoughtPatient, 'updateOne', async (filter, update) => { log.rowUpdates.push(update); return {}; });
  stub(PurchaseOrder, 'findOne', () => ({ select: () => ({ lean: async () => ({ _id: 'f'.repeat(24), poNumber: 'PO-9', status: 'pending' }) }) }));
  stub(SalesSheetAudit, 'create', async (doc) => { log.audits.push(doc); return {}; });
  const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(payload) { this.body = payload; } };
  let error = null;
  try { await controller.adminEditRecord({ params: { id: OID }, body, user, app: { get: () => null } }, res, (e) => { error = e; }); } finally { restore.forEach((fn) => fn()); }
  return { res, error, log };
};

test('Admin edit, package not purchased: the record, the PO paper and the reason are saved, the Package Not Bought record follows', async () => {
  const entry = makeEntry('not_purchased');
  const sent = structuredClone(entry.postCounseling.record);
  sent.e.approvedProgramFee = '40000';
  sent.e.part2Amount = '30000';
  const paper = { ...entry.postCounseling.purchase.values, amountReceivedNow: '8000', cashReceiver: 'Neha' };
  const { res, error, log } = await run({ record: sent, purchase: paper, notPurchased: { reason: 'Fee too high', notes: '' }, reason: 'Fee was typed wrong' }, entry);
  assert.equal(error, null);
  const update = log.updates[0];
  assert.equal(update.$set['postCounseling.record'].totals.approvedProgramFee, 40000);
  assert.equal(update.$set['postCounseling.purchase'].values.amountReceivedNow, 8000);
  assert.equal(update.$set['postCounseling.purchase'].values.part2Amount, 30000, 'the paper takes the plan from the record');
  assert.equal(update.$set['postCounseling.purchase'].totals.outstandingBalance, 32000);
  const kept = update.$push['postCounseling.adminEdits'];
  assert.equal(kept.reason, 'Fee was typed wrong');
  assert.equal(kept.byName, 'Asha');
  assert.deepEqual(labels(kept.changes), ['Approved program fee', 'Part 2', 'Amount received now (Rs)', 'Cash receiver / signature', 'Why it was not purchased']);
  const rowSet = log.rowUpdates[0].$set;
  assert.equal(rowSet.reason, 'Fee too high');
  assert.equal(rowSet.packageDetails.approvedProgramFee, 40000);
  assert.equal(rowSet.packageDetails.amountReceivedNow, 8000);
  assert.equal(rowSet.packageDetails.decision, 'Proceeding');
  assert.match(log.audits[0].action, /changed by the Admin/);
  assert.equal(res.body.adminEdit.allowed, true);
  assert.equal(res.body.adminEdit.notPurchased.reason, 'Will decide later', 'read from the stubbed row');
  assert.equal(res.body.adminEdits.length, 1);
  assert.equal(res.body.outcome.kind, 'not_purchased', 'the outcome stays');
});

test('Admin edit, converted: only the components change here; the money boxes stay and the PO is named for them', async () => {
  const entry = makeEntry('converted');
  const sent = structuredClone(entry.postCounseling.record);
  sent.components.selected = ['dosDontsDiet', 'ayurvedicFormulations'];
  sent.e.approvedProgramFee = '1000';
  const { res, error, log } = await run({ record: sent, purchase: { amountReceivedNow: '1' }, reason: 'Kit was not part of it' }, entry);
  assert.equal(error, null);
  const update = log.updates[0];
  assert.equal(update.$set['postCounseling.record'].totals.approvedProgramFee, 42000);
  assert.equal(update.$set['postCounseling.purchase'], undefined, 'the paper of a converted patient is the PO');
  assert.deepEqual(labels(update.$push['postCounseling.adminEdits'].changes), ['Components removed', 'Reference value']);
  assert.deepEqual(res.body.adminEdit.po, { id: 'f'.repeat(24), poNumber: 'PO-9', status: 'pending', editable: true });
});

test('Admin edit: a reason is needed, nothing changed is refused, and only the Admin may do it', async () => {
  const entry = makeEntry('not_purchased');
  const sent = structuredClone(entry.postCounseling.record);
  assert.match((await run({ record: sent, reason: '' }, entry)).error.message, /why the record is changed/);
  assert.match((await run({ record: sent, reason: 'check' }, entry)).error.message, /Nothing was changed/);
  const manager = await run({ record: sent, reason: 'check' }, entry, { _id: 'm'.repeat(24), role: 'manager', name: 'Manager' });
  assert.equal(manager.error.statusCode, 403);
  const open = makeEntry('not_purchased');
  open.postCounseling.outcome = {};
  assert.equal((await run({ record: sent, reason: 'check' }, open)).error.statusCode, 409);
});
