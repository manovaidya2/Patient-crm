// The amounts of a part-payment bill that follow from each other (Invoices page):
//   outstanding = total agreed payable - amount received (never below 0)
//   card charge = 3% of the amount received, when the payment is by card
// Amounts are kept as the text of their boxes ('' = empty), with up to two decimals.
export const CARD_RATE = 0.03;
const filled = (value) => value !== '' && value != null && Number.isFinite(Number(value));
export const amountText = (value) => String(Math.round(Number(value) * 100) / 100);
export const cardChargeFor = (received) => (filled(received) ? amountText(Number(received) * CARD_RATE) : '');

// The bill's amounts after one box is typed in. `card`: the payment is by card (the charge is worked out).
// A box typed by hand keeps its value until one of the amounts it follows changes again.
export function withAmount(details, key, value, { card = false } = {}) {
  const next = { ...details, [key]: value };
  if (key === 'totalPayable' || key === 'amountReceived') {
    // Nothing received yet counts as 0, so the outstanding shows as soon as the total is in.
    if (filled(next.totalPayable)) next.outstanding = amountText(Math.max(Number(next.totalPayable) - (filled(next.amountReceived) ? Number(next.amountReceived) : 0), 0));
  }
  if (key === 'amountReceived' && card) next.cardCharge = cardChargeFor(value);
  return next;
}

// The bill's amounts after the card tick is set or cleared.
export const withCard = (details, card) => ({ ...details, cardCharge: card ? cardChargeFor(details.amountReceived) : '' });
