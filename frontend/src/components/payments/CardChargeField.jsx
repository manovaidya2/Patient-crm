import { useEffect, useRef, useState } from 'react';

// Card charge: the extra a patient pays when the payment is made by card (3% by default). It has its own box and is
// never typed into the payment amount, so the balance goes down by the amount only (PO Rs 20,000, Rs 10,000 paid by
// card: Rs 10,300 collected, balance Rs 10,000, card charge Rs 300). The server keeps the same rule (utils/cardCharge).
export const CARD_RATE = 0.03;
// The form choice for a payment made fully by card. The server saves it as online + "paid by card".
export const CARD_MODE = 'card';

const num = (value) => Number(String(value ?? '').replace(/,/g, '')) || 0;
const round2 = (n) => Math.round(n * 100) / 100;
const rupees = (n) => `Rs ${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

export const isOnlineLike = (mode) => mode === 'online' || mode === CARD_MODE;
export const cardChargeFor = (cardAmount) => round2(num(cardAmount) * CARD_RATE);
// The part of a payment paid by card: all of a "card" payment, the card parts of a split one.
export const cardAmountOf = ({ mode, amount, splitRows }) => {
  if (mode === CARD_MODE) return round2(num(amount));
  if (mode === 'split') return round2((splitRows || []).filter((row) => row.mode === 'card').reduce((sum, row) => sum + num(row.amount), 0));
  return 0;
};
// What goes to the server: the charge typed, or 3% of the card amount when the box is empty.
export const cardChargeToSend = (value, cardAmount) => {
  const typed = String(value ?? '').trim();
  return typed === '' ? String(cardChargeFor(cardAmount)) : typed;
};
// The mode and charge to start an edit with, from a saved payment. A payment saved before the card charge box keeps 0.
export const cardFormFrom = (payment) => {
  const mode = payment?.paidByCard ? CARD_MODE : payment?.paymentMode || 'online';
  const hasCard = mode === CARD_MODE || (payment?.splits || []).some((part) => part.mode === 'card');
  return { paymentMode: mode, cardCharge: hasCard ? String(payment?.cardCharge ?? 0) : '' };
};
// "Card charge Rs 300" for a payment line; empty when the payment has none.
export const cardChargeLabel = (payment) => (Number(payment?.cardCharge) > 0 ? `Card charge ${rupees(payment.cardCharge)}` : '');

const defaultInput = 'w-full rounded-lg border border-cardline bg-offwhite-200 px-3 py-2 text-sm text-charcoal placeholder:text-charcoal/35 focus:border-sage focus:outline-none focus:ring-2 focus:ring-sage/20 disabled:opacity-60';
const defaultLabel = 'mb-1 block text-xs font-semibold text-charcoal/70';

// value: '' means "3% of the card amount" (the box shows it); anything typed is kept as typed.
export default function CardChargeField({ id = 'cardCharge', cardAmount, value, onChange, disabled = false, className = '', inputClass = defaultInput, labelClass = defaultLabel }) {
  // While the box is being typed in it shows the text as typed; left empty it goes back to 3%.
  const [draft, setDraft] = useState(null);
  const auto = cardChargeFor(cardAmount);
  const empty = value === '' || value === null || value === undefined;
  const shown = draft !== null ? draft : empty ? (cardAmount > 0 ? String(auto) : '') : String(value);
  // The card amount changed and the charge was still 3% of the old amount: it keeps following 3%.
  const previous = useRef(cardAmount);
  useEffect(() => {
    if (previous.current === cardAmount) return;
    if (!disabled && !empty && num(value) === cardChargeFor(previous.current)) onChange('');
    previous.current = cardAmount;
  }, [cardAmount]); // eslint-disable-line react-hooks/exhaustive-deps
  const charge = draft !== null ? num(draft) : empty ? auto : num(value);
  const tooMuch = cardAmount > 0 && charge > cardAmount;
  return (
    <div className={className}>
      <label htmlFor={id} className={labelClass}>Card charge (Rs)</label>
      <input
        id={id} className={inputClass} inputMode="decimal" disabled={disabled} placeholder="0" value={shown}
        onFocus={() => setDraft(shown)} onBlur={() => setDraft(null)}
        onChange={(event) => { setDraft(event.target.value); onChange(event.target.value.trim()); }}
      />
      {cardAmount > 0 ? (
        <p className={`mt-1 text-xs leading-5 ${tooMuch ? 'text-[#8C3B2E]' : 'text-charcoal/60'}`}>
          {tooMuch
            ? 'The card charge cannot be more than the amount paid by card.'
            : <>3% of {rupees(cardAmount)} is {rupees(auto)}. Change it if the charge is different. The patient pays <b className="text-charcoal">{rupees(round2(cardAmount + charge))}</b> by card; only <b className="text-charcoal">{rupees(cardAmount)}</b> is taken off the balance.</>}
        </p>
      ) : <p className="mt-1 text-xs leading-5 text-charcoal/60">Enter the amount paid by card first. The card charge is kept apart from the amount.</p>}
    </div>
  );
}
