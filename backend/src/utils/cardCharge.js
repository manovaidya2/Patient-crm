// Card charge: the extra a patient pays when the payment is made by card (3% by default). It is kept on the payment in
// its own field (`cardCharge`) and is NEVER part of the payment `amount`, so a PO / phase balance goes down by the
// amount only (PO Rs 20,000, Rs 10,000 paid by card: Rs 10,300 collected, balance Rs 10,000, card charge Rs 300).
//
// A payment made fully by card is saved with paymentMode "online" (it reaches a bank like one) and `paidByCard: true`;
// a split payment can have card parts. The forms send paymentMode "card" for the first case.
const CARD_RATE = 0.03;

const fail = (message) => Object.assign(new Error(message), { statusCode: 400 });
const round2 = (n) => Math.round(Number(n || 0) * 100) / 100;
const isYes = (value) => value === true || value === 1 || ['true', '1', 'yes', 'on'].includes(String(value ?? '').trim().toLowerCase());

// What the forms send -> what is saved. "card" is a form choice only: saved as online + paidByCard.
const readCardMode = (paymentMode, paidByCard) => {
  if (paymentMode === 'card') return { paymentMode: 'online', paidByCard: true };
  return { paymentMode, paidByCard: paymentMode === 'online' && isYes(paidByCard) };
};

// The part of a payment that was paid by card: all of a card payment, the card parts of a split one.
const cardAmountOf = ({ paymentMode, paidByCard, amount, splits } = {}) => {
  if (paymentMode === 'split') return round2((splits || []).filter((part) => part?.mode === 'card').reduce((sum, part) => sum + Number(part.amount || 0), 0));
  return paymentMode === 'online' && paidByCard ? round2(amount) : 0;
};

const defaultCharge = (cardAmount) => round2(Number(cardAmount || 0) * CARD_RATE);

// The charge to save for a card amount: what was typed, or 3% when the box was left empty. No card part -> 0.
const chargeFor = (cardAmount, typed) => {
  if (!(Number(cardAmount) > 0)) return 0;
  const raw = String(typed ?? '').replace(/,/g, '').trim();
  if (raw === '') return defaultCharge(cardAmount);
  const charge = Number(raw);
  if (!Number.isFinite(charge) || charge < 0 || Math.abs(charge * 100 - Math.round(charge * 100)) > 1e-6) throw fail('Enter a valid card charge');
  if (charge > Number(cardAmount)) throw fail('The card charge cannot be more than the amount paid by card');
  return round2(charge);
};

// For a payment that is being saved: { paidByCard, cardCharge, cardAmount }.
const resolveCardCharge = ({ paymentMode, paidByCard, amount, splits, cardCharge }) => {
  const byCard = paymentMode === 'online' && Boolean(paidByCard);
  const cardAmount = cardAmountOf({ paymentMode, paidByCard: byCard, amount, splits });
  return { paidByCard: byCard, cardAmount, cardCharge: chargeFor(cardAmount, cardCharge) };
};

const rupees = (n) => `Rs ${Number(n || 0).toLocaleString('en-IN')}`;
// " + card charge Rs 300" for activity lines; empty when there is none.
const chargeText = (charge) => (Number(charge) > 0 ? ` + card charge ${rupees(charge)}` : '');

module.exports = { CARD_RATE, readCardMode, cardAmountOf, defaultCharge, chargeFor, resolveCardCharge, chargeText };
