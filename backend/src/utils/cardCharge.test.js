const test = require('node:test');
const assert = require('node:assert/strict');
const { readCardMode, cardAmountOf, defaultCharge, chargeFor, resolveCardCharge, chargeText } = require('./cardCharge');
const { cleanPurchase, totals } = require('./purchaseOrderRecord');
const { modeLabelOf, bankAmountOf } = require('./splitPayment');

test('"card" from a form is saved as online + paid by card', () => {
  assert.deepEqual(readCardMode('card'), { paymentMode: 'online', paidByCard: true });
  assert.deepEqual(readCardMode('online', 'true'), { paymentMode: 'online', paidByCard: true });
  assert.deepEqual(readCardMode('online'), { paymentMode: 'online', paidByCard: false });
  assert.deepEqual(readCardMode('cash', 'true'), { paymentMode: 'cash', paidByCard: false });
  assert.deepEqual(readCardMode('split', 'true'), { paymentMode: 'split', paidByCard: false });
});

test('the card amount is the whole card payment, or the card parts of a split one', () => {
  assert.equal(cardAmountOf({ paymentMode: 'online', paidByCard: true, amount: 10000 }), 10000);
  assert.equal(cardAmountOf({ paymentMode: 'online', paidByCard: false, amount: 10000 }), 0);
  assert.equal(cardAmountOf({ paymentMode: 'cash', paidByCard: true, amount: 10000 }), 0);
  assert.equal(cardAmountOf({ paymentMode: 'split', splits: [{ mode: 'online', amount: 5000 }, { mode: 'card', amount: 12000 }, { mode: 'card', amount: 500.5 }] }), 12500.5);
});

test('the charge is 3% when the box is empty, else what was typed', () => {
  assert.equal(defaultCharge(10000), 300);
  assert.equal(chargeFor(10000, ''), 300);
  assert.equal(chargeFor(10000, undefined), 300);
  assert.equal(chargeFor(10000, '250'), 250);
  assert.equal(chargeFor(10000, '0'), 0);
  assert.equal(chargeFor(10000, '1,250.50'), 1250.5);
  assert.equal(chargeFor(0, '300'), 0, 'no card part, no charge');
  assert.equal(chargeFor(3333, ''), 99.99);
});

test('a wrong card charge is refused', () => {
  assert.throws(() => chargeFor(10000, 'abc'), /valid card charge/);
  assert.throws(() => chargeFor(10000, '-5'), /valid card charge/);
  assert.throws(() => chargeFor(10000, '10.123'), /valid card charge/);
  assert.throws(() => chargeFor(10000, '10001'), /cannot be more/);
});

test('a payment being saved: the charge never touches the amount', () => {
  assert.deepEqual(resolveCardCharge({ paymentMode: 'online', paidByCard: true, amount: 10000, cardCharge: '' }), { paidByCard: true, cardAmount: 10000, cardCharge: 300 });
  assert.deepEqual(resolveCardCharge({ paymentMode: 'online', paidByCard: false, amount: 10000, cardCharge: '300' }), { paidByCard: false, cardAmount: 0, cardCharge: 0 });
  assert.deepEqual(resolveCardCharge({ paymentMode: 'cash', paidByCard: true, amount: 10000, cardCharge: '300' }), { paidByCard: false, cardAmount: 0, cardCharge: 0 });
  assert.deepEqual(
    resolveCardCharge({ paymentMode: 'split', amount: 15000, splits: [{ mode: 'cash', amount: 5000 }, { mode: 'card', amount: 10000 }], cardCharge: '320' }),
    { paidByCard: false, cardAmount: 10000, cardCharge: 320 },
  );
  assert.equal(chargeText(300), ' + card charge Rs 300');
  assert.equal(chargeText(0), '');
});

test('a card payment shows as "Card" and still counts as money in the bank', () => {
  assert.equal(modeLabelOf({ paymentMode: 'online', paidByCard: true }), 'Card');
  assert.equal(modeLabelOf({ paymentMode: 'online' }), 'Online');
  assert.equal(modeLabelOf({ paymentMode: 'cash', paidByCard: true }), 'Cash');
  assert.equal(bankAmountOf({ paymentMode: 'online', paidByCard: true, amount: 10000, cardCharge: 300 }), 10000);
});

const paper = (over) => ({ mode: 'Card (+3%)', amountReceivedNow: '10000', supplyOrder: '', patientAge: '8', ...over });

test('PO paper, paid by card: the balance goes down by the amount only', () => {
  const { values, totals: t } = cleanPurchase(paper(), 20000);
  assert.equal(values.amountReceivedNow, 10000);
  assert.equal(values.cardCharge, 300, 'an empty box means 3%');
  assert.equal(t.cardCharge, 300);
  assert.equal(t.outstandingBalance, 10000, 'Rs 20,000 less Rs 10,000, not less Rs 10,300');
  assert.equal(t.partPayment, 10000);
});

test('PO paper: a typed card charge is kept, a wrong one refused', () => {
  assert.equal(cleanPurchase(paper({ cardCharge: '250' }), 20000).totals.cardCharge, 250);
  assert.equal(cleanPurchase(paper({ cardCharge: '0' }), 20000).totals.cardCharge, 0);
  assert.throws(() => cleanPurchase(paper({ cardCharge: 'x' }), 20000), /valid card charge/);
  assert.throws(() => cleanPurchase(paper({ cardCharge: '10001' }), 20000), /cannot be more/);
});

test('PO paper: no card, no charge (a typed one is dropped)', () => {
  const online = cleanPurchase(paper({ mode: 'Online', cardCharge: '300' }), 20000);
  assert.equal(online.values.cardCharge, '');
  assert.equal(online.totals.cardCharge, 0);
  const cash = cleanPurchase(paper({ mode: 'Cash', cardCharge: '300' }), 20000);
  assert.equal(cash.totals.cardCharge, 0);
});

test('PO paper, split with a card part: the charge is on the card part only', () => {
  const splits = [{ mode: 'cash', amount: '4000', receivedBy: 'Asha' }, { mode: 'card', amount: '6000', utr: 'SLIP1' }];
  const auto = cleanPurchase(paper({ mode: 'Split', splits }), 20000);
  assert.equal(auto.values.amountReceivedNow, 10000);
  assert.equal(auto.totals.cardCharge, 180, '3% of the Rs 6,000 card part');
  assert.equal(auto.totals.outstandingBalance, 10000);
  assert.equal(cleanPurchase(paper({ mode: 'Split', splits, cardCharge: '200' }), 20000).totals.cardCharge, 200);
  const noCard = cleanPurchase(paper({ mode: 'Split', splits: [{ mode: 'cash', amount: '4000', receivedBy: 'Asha' }, { mode: 'online', amount: '6000', utr: 'U1' }] }), 20000);
  assert.equal(noCard.totals.cardCharge, 0);
});

test('an older PO paper (saved before the card charge box) reads as before', () => {
  assert.equal(totals({ mode: 'Card (+3%)', amountReceivedNow: 10000 }, 20000).cardCharge, 300);
  assert.equal(totals({ mode: 'Split', amountReceivedNow: 10000, splits: [{ mode: 'card', amount: 10000 }] }, 20000).cardCharge, 0);
  assert.equal(totals({ mode: 'Online', amountReceivedNow: 10000 }, 20000).cardCharge, 0);
});
