// The Admin changes a purchase order at any step: what counts as a change, what follows it, and what is kept.
const test = require('node:test');
const assert = require('node:assert/strict');
const { assertEditable, adminChanges, applyAdminChanges, changeLines, editRecord } = require('./poAdminEdit');
const { poPaymentSummary } = require('./poPayment');

const po = (extra = {}) => ({ poNumber: 'PO-1001', phase: 1, status: 'verified', amount: 50000, packageName: 'Six months', notes: '', paperImages: [{ url: '/a.jpg', fileName: 'a.jpg' }], paymentIds: [], ...extra });

test('a PO can be changed at any step, except a cancelled one and one that In Transit sent back', () => {
  for (const status of ['pending', 'verified']) assert.doesNotThrow(() => assertEditable(po({ status })), status);
  assert.throws(() => assertEditable(po({ status: 'cancelled' })), /cancelled/);
  assert.throws(() => assertEditable(po({ status: 'rejected' })), /sent this purchase order back/);
});

test('only what really differs is a change', () => {
  const order = po();
  assert.deepEqual(adminChanges(order, { amount: '50000', packageName: 'Six months', notes: '' }), [], 'sent as it is');
  assert.deepEqual(adminChanges(order, {}), [], 'nothing sent');
  assert.deepEqual(adminChanges(order, { amount: '' }), [], 'an empty value box leaves the value alone');
  const changes = adminChanges(order, { amount: '45,000', packageName: ' Six months plus ', notes: 'Discount agreed' }, [{ url: '/b.jpg', fileName: 'b.jpg' }]);
  assert.deepEqual(changes.map((c) => [c.field, c.from, c.to]), [
    ['amount', 'Rs 50,000', 'Rs 45,000'], ['packageName', 'Six months', 'Six months plus'], ['notes', 'none', 'Discount agreed'], ['paperImages', '1 image', '2 images'],
  ]);
  assert.deepEqual(changeLines(changes).slice(0, 2), ['PO value: Rs 50,000 -> Rs 45,000', 'Treatment / package: Six months -> Six months plus']);
  for (const bad of ['0', '-5', 'abc', '999999999999']) assert.throws(() => adminChanges(order, { amount: bad }), /valid PO value/, bad);
  // An old PO without a value: the other fields can be changed without touching it.
  assert.deepEqual(adminChanges(po({ amount: 0 }), { amount: '0', notes: 'checked' }).map((c) => c.field), ['notes']);
});

test('the new PO value is used by the balance, and the phase follows when it was taken from this PO', () => {
  const order = po({ paperValues: { mode: 'Online', amountReceivedNow: 20000, totals: { approvedProgramFee: 50000, poValue: 50000, outstandingBalance: 30000, partPayment: 20000, cardCharge: 0 } }, paymentIds: ['p1'] });
  const stage = { number: 1, purchaseOrder: 'PO-1001', totalAmount: 50000, packageName: 'Six months', payments: [{ _id: 'p1', amount: 20000, approvalStatus: 'approved' }], poPaper: { values: { mode: 'Online', amountReceivedNow: 20000 }, totals: { approvedProgramFee: 50000, poValue: 50000, outstandingBalance: 30000, partPayment: 20000, cardCharge: 0 }, savedByName: 'Meena' } };
  assert.equal(poPaymentSummary(stage, order, [order]).remaining, 30000);
  const also = applyAdminChanges(order, stage, adminChanges(order, { amount: '45000', packageName: 'Five months' }));
  assert.equal(order.amount, 45000);
  assert.deepEqual([order.paperValues.totals.approvedProgramFee, order.paperValues.totals.poValue, order.paperValues.totals.outstandingBalance, order.paperValues.totals.partPayment], [45000, 45000, 25000, 20000]);
  assert.equal(order.paperValues.mode, 'Online', 'the paper as it was filled stays');
  assert.deepEqual([stage.totalAmount, stage.packageName, stage.poPaper.totals.approvedProgramFee, stage.poPaper.savedByName], [45000, 'Five months', 45000, 'Meena']);
  assert.deepEqual(also, ['Phase 1 total Rs 50,000 -> Rs 45,000']);
  assert.equal(poPaymentSummary(stage, order, [order]).remaining, 25000, 'the balance of the PO follows at once');
  assert.equal(stage.payments[0].amount, 20000, 'no payment is touched');
});

test('a phase that does not follow this PO is left alone, and carried balances are named, not changed', () => {
  // The phase's own fields belong to another (the first) PO of the phase.
  const second = po({ poNumber: 'PO-1002', amount: 30000, previousPoNumber: 'PO-1001', carriedForwardAmount: 10000, carriedForwardToNumber: 'PO-1003' });
  const stage = { number: 1, purchaseOrder: 'PO-1001', totalAmount: 50000, packageName: 'Six months', payments: [] };
  const also = applyAdminChanges(second, stage, adminChanges(second, { amount: '28000', packageName: 'Rest of the months' }));
  assert.deepEqual([stage.totalAmount, stage.packageName], [50000, 'Six months']);
  assert.deepEqual(also, ['Rs 10,000 of this PO is on PO-1003; that PO was not changed', 'this PO was made for the balance of PO-1001; that PO was not changed']);
  assert.equal(second.carriedForwardAmount, 10000);
  // The phase total was changed by hand since: it is not overwritten.
  const first = po(); const edited = { number: 1, purchaseOrder: 'PO-1001', totalAmount: 60000, payments: [] };
  assert.deepEqual(applyAdminChanges(first, edited, adminChanges(first, { amount: '45000' })), []);
  assert.equal(edited.totalAmount, 60000);
  // A PO without a phase entry or a paper (an old one) is still changed.
  const old = po({ paperValues: null });
  assert.doesNotThrow(() => applyAdminChanges(old, null, adminChanges(old, { amount: '1000', notes: 'old PO' })));
  assert.deepEqual([old.amount, old.notes], [1000, 'old PO']);
});

test('more PO paper images are added, never taken away; the change is kept with who, when and why', () => {
  const order = po();
  const changes = adminChanges(order, { notes: 'Signed copy added' }, [{ url: '/b.jpg', fileName: 'b.jpg' }]);
  applyAdminChanges(order, null, changes);
  assert.deepEqual(order.paperImages.map((f) => f.fileName), ['a.jpg', 'b.jpg']);
  const at = new Date('2026-12-22T08:00:00.000Z');
  assert.deepEqual(editRecord(changes, { byName: 'Owner', byRole: 'superadmin', reason: 'Parent sent the signed copy', at }), {
    at, byName: 'Owner', byRole: 'superadmin', reason: 'Parent sent the signed copy',
    changes: [{ field: 'notes', label: 'Notes', from: 'none', to: 'Signed copy added' }, { field: 'paperImages', label: 'PO paper', from: '1 image', to: '2 images' }],
  });
});
