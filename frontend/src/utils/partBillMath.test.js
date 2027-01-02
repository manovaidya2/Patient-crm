import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withAmount, withCard, cardChargeFor } from './partBillMath.js';

const blank = { consultationFee: '', totalPayable: '', amountReceived: '', outstanding: '', cardCharge: '' };

test('outstanding follows the total and the amount received', () => {
  let d = withAmount(blank, 'totalPayable', '39000');
  assert.equal(d.outstanding, '39000');
  d = withAmount(d, 'amountReceived', '2436');
  assert.equal(d.outstanding, '36564');
  d = withAmount(d, 'totalPayable', '40000.50');
  assert.equal(d.outstanding, '37564.5');
  // More received than the total is never a negative outstanding.
  assert.equal(withAmount(d, 'amountReceived', '50000').outstanding, '0');
  // A cleared amount received counts as nothing received.
  assert.equal(withAmount(d, 'amountReceived', '').outstanding, '40000.5');
  // Without a total there is nothing to work out: the box is left as it is.
  assert.equal(withAmount({ ...blank, outstanding: '500' }, 'amountReceived', '100').outstanding, '500');
});

test('an outstanding typed by hand stays until the total or the amount received changes', () => {
  let d = withAmount(withAmount(blank, 'totalPayable', '39000'), 'amountReceived', '2436');
  d = withAmount(d, 'outstanding', '36000');
  assert.equal(d.outstanding, '36000');
  assert.equal(withAmount(d, 'consultationFee', '500').outstanding, '36000');
  // The amount received changes: the outstanding is worked out again.
  assert.equal(withAmount(d, 'amountReceived', '5000').outstanding, '34000');
});

test('the card charge is 3% of the amount received while the payment is by card', () => {
  assert.equal(cardChargeFor('2436'), '73.08');
  assert.equal(cardChargeFor(''), '');
  let d = withAmount(withAmount(blank, 'totalPayable', '39000'), 'amountReceived', '2436');
  assert.equal(d.cardCharge, '');
  d = withCard(d, true);
  assert.equal(d.cardCharge, '73.08');
  d = withAmount(d, 'amountReceived', '10000', { card: true });
  assert.deepEqual([d.cardCharge, d.outstanding], ['300', '29000']);
  // A charge typed by hand stays until the amount received changes.
  d = withAmount(d, 'cardCharge', '250', { card: true });
  assert.equal(withAmount(d, 'totalPayable', '40000', { card: true }).cardCharge, '250');
  assert.equal(withAmount(d, 'amountReceived', '20000', { card: true }).cardCharge, '600');
  // Not by card: the charge is cleared and stays out.
  d = withCard(d, false);
  assert.equal(d.cardCharge, '');
  assert.equal(withAmount(d, 'amountReceived', '5000').cardCharge, '');
});
