import { CheckSquare, Square } from 'lucide-react';

// The digital purchase order as a paper: the same on the parent's public page and on the staff side (where the
// signed consent and signature are shown under it). snapshot comes from the server (utils/digitalPo.snapshotOf).
export const rupees = (value) => `₹ ${Number(value || 0).toLocaleString('en-IN')}`;
const dayText = (day) => (day ? new Date(`${day}T00:00:00Z`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');
export const whenText = (value) => (value ? new Date(value).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '');

const Heading = ({ n, children }) => (
  <h2 className="mb-2 mt-5 flex items-baseline gap-2 border-b border-[#D9E2DC] pb-1 font-display text-[15px] font-bold text-[#173F33]"><span className="text-[#1F5F4A]">{n}.</span>{children}</h2>
);
// onChange: the preview before the link is made, where the Post Counselor can correct the value.
const editBox = 'mt-0.5 w-full rounded-md border border-[#9DB3A6] bg-white px-2 py-1 text-[14px] font-semibold text-charcoal outline-none focus:border-[#1F5F4A] focus:ring-2 focus:ring-[#1F5F4A]/15';
const Field = ({ label, value, onChange = null, maxLength = 120 }) => (
  <div className={`min-w-0 rounded-lg px-3 py-2 ${onChange ? 'bg-[#FFF8E6] ring-1 ring-[#E9D7A8]' : 'bg-[#F6F8F5]'}`}>
    <label className="block">
      <span className="block text-[10.5px] font-bold uppercase tracking-wide text-charcoal/50">{label}</span>
      {onChange
        ? <input value={value ?? ''} maxLength={maxLength} onChange={(e) => onChange(e.target.value)} className={editBox} />
        : <span className="block break-words text-[14px] font-semibold text-charcoal">{value || '—'}</span>}
    </label>
  </div>
);
const MoneyRow = ({ label, value, onChange = null, strong = false, note = '' }) => (
  <div className={`flex items-center justify-between gap-3 px-3 ${strong ? 'border-t-2 border-[#1F5F4A] bg-[#F2F7F4] py-2.5' : 'border-t border-[#E4EAE6] py-2 first:border-t-0'}`}>
    <span className={strong ? 'font-bold' : 'text-charcoal/70'}>{label}{note && <span className="block text-[11.5px] font-normal text-charcoal/50">{note}</span>}</span>
    {onChange
      ? <span className="flex items-center gap-1 rounded-md bg-[#FFF8E6] px-2 py-1 ring-1 ring-[#E9D7A8]"><span className="text-[13px] font-semibold text-charcoal/60">₹</span><input value={value ?? ''} inputMode="decimal" onChange={(e) => onChange(e.target.value)} aria-label={label} className="w-28 bg-transparent text-right text-[14px] font-bold tabular-nums outline-none" /></span>
      : <span className={`tabular-nums ${strong ? 'text-[16px] font-extrabold' : 'font-semibold'}`}>{rupees(value)}</span>}
  </div>
);
// Typed money as a number (commas and ₹ allowed); NaN when it is not a number.
export const typedMoney = (value) => {
  const raw = String(value ?? '').replace(/[,\s₹]/g, '');
  return raw === '' ? 0 : Number(raw);
};

// edit: { setPatient(key, value), setMoney(key, value), money: { poValue, firstPayment } } - the preview, editable.
export default function DigitalPoPaper({ snapshot, refNo, consentItems = [], signed = null, signatureSrc = '', edit = null, children = null }) {
  const s = snapshot || {};
  const p = s.patient || {};
  const v2 = Number(s.format) >= 2;
  const consentNo = v2 ? 3 : 4;
  const on = (key) => (edit ? (value) => edit.setPatient(key, value) : null);
  const poValue = edit ? edit.money.poValue : s.poValue;
  const firstPayment = edit ? edit.money.firstPayment : s.firstPayment;
  const tentative = edit ? typedMoney(edit.money.poValue) - typedMoney(edit.money.firstPayment) : s.tentativePayment;
  return (
    <article className="mx-auto w-full max-w-3xl rounded-2xl border border-[#D9E2DC] bg-white p-4 text-charcoal shadow-sm sm:p-7">
      <header className="flex items-start justify-between gap-3 border-b-2 border-[#1F5F4A] pb-3">
        <div className="flex min-w-0 items-center gap-3">
          <img src="/manovaidya-logo.jfif" alt="Manovaidya" className="h-11 w-11 shrink-0 rounded-lg object-cover" />
          <div className="min-w-0">
            <p className="font-display text-[17px] font-extrabold leading-tight tracking-tight text-[#173F33] sm:text-xl">MANOVAIDYA — PURCHASE ORDER</p>
            <p className="text-[12px] font-semibold text-charcoal/55">Digital · डिजिटल परचेज़ ऑर्डर</p>
          </div>
        </div>
        <div className="shrink-0 text-right text-[12px] text-charcoal/65">
          <p className="font-bold text-charcoal">{refNo}</p>
          <p>{dayText(s.date)}</p>
        </div>
      </header>

      <Heading n={1}>Patient &amp; phase</Heading>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Field label="Patient name" value={p.name} onChange={on('name')} />
        <Field label="Patient ID" value={p.patientId} />
        <Field label="Program" value={p.program} onChange={on('program')} maxLength={60} />
        <Field label="Age" value={p.age} onChange={on('age')} maxLength={20} />
        <Field label="Phase" value={p.phase ? `Phase ${p.phase}` : ''} />
        <Field label="Parent / guardian" value={p.parent} onChange={on('parent')} />
        <Field label="Post-counsellor" value={p.counsellor} />
      </div>

      {v2 ? (
        <>
          <Heading n={2}>Program value &amp; payment</Heading>
          <div className="overflow-hidden rounded-xl border border-[#D9E2DC] text-[14px]">
            <MoneyRow label="PO value" value={poValue} onChange={edit ? (value) => edit.setMoney('poValue', value) : null} />
            <MoneyRow label="First payment" value={firstPayment} onChange={edit ? (value) => edit.setMoney('firstPayment', value) : null} />
            <MoneyRow label="Tentative payment" value={Number.isFinite(tentative) ? tentative : 0} note="Left after the first payment" strong />
          </div>
        </>
      ) : <>
      <Heading n={2}>Treatment &amp; support components</Heading>
      <ul className="divide-y divide-[#E4EAE6] overflow-hidden rounded-xl border border-[#D9E2DC]">
        {(s.components || []).map((c) => (
          <li key={c.name} className="flex items-start justify-between gap-3 px-3 py-2.5">
            <div className="min-w-0">
              <p className="text-[14px] font-semibold">{c.name}</p>
              {c.scope && <p className="text-[12px] text-charcoal/60">{c.scope}</p>}
            </div>
            <p className="shrink-0 text-right text-[14px] font-bold tabular-nums">{c.value ? rupees(c.value) : <span className="text-[12px] font-semibold text-[#1F5F4A]">Included</span>}</p>
          </li>
        ))}
        {s.otherComponent && <li className="px-3 py-2.5 text-[13px]"><span className="font-semibold">Other doctor-recommended component:</span> {s.otherComponent}</li>}
      </ul>

      <Heading n={3}>Program value &amp; payment</Heading>
      <div className="overflow-hidden rounded-xl border border-[#D9E2DC] text-[14px]">
        <div className="flex justify-between gap-3 px-3 py-2"><span className="text-charcoal/70">Selected components value</span><span className="font-semibold tabular-nums">{rupees(s.referenceValue)}</span></div>
        {s.concession > 0 && <div className="flex justify-between gap-3 border-t border-[#E4EAE6] px-3 py-2"><span className="text-charcoal/70">Approved concession</span><span className="font-semibold tabular-nums text-[#1F6B41]">− {rupees(s.concession)}</span></div>}
        <div className="flex justify-between gap-3 border-t-2 border-[#1F5F4A] bg-[#F2F7F4] px-3 py-2.5"><span className="font-bold">Approved program fee</span><span className="text-[16px] font-extrabold tabular-nums">{rupees(s.approvedFee)}</span></div>
        {s.paymentPlan && <div className="flex justify-between gap-3 border-t border-[#E4EAE6] px-3 py-2"><span className="text-charcoal/70">Payment plan</span><span className="font-semibold">{s.paymentPlan}</span></div>}
        {(s.parts || []).map((part) => (
          <div key={part.part} className="flex flex-wrap justify-between gap-x-3 border-t border-[#E4EAE6] px-3 py-2">
            <span className="text-charcoal/70">Part {part.part}</span>
            <span className="font-semibold tabular-nums">{rupees(part.amount)}{part.due !== null && part.due !== undefined && <span className="ml-2 text-[12px] font-normal text-charcoal/55">balance after: {rupees(part.due)}</span>}</span>
          </div>
        ))}
        {s.otherPlan && <div className="border-t border-[#E4EAE6] px-3 py-2 text-[13px]"><span className="text-charcoal/70">Approved plan / note:</span> {s.otherPlan}</div>}
      </div>
      {s.note && <p className="mt-2 text-[12px] italic text-charcoal/55">{s.note}</p>}
      </>}

      {(signed || edit) && (
        <>
          <Heading n={consentNo}>Parent acknowledgement &amp; consent</Heading>
          <ul className="space-y-1.5">
            {consentItems.map((item) => {
              const ticked = (signed?.consents || []).includes(item.key);
              return (
                <li key={item.key} className="flex gap-2 text-[13px]">
                  {ticked ? <CheckSquare size={17} className="mt-0.5 shrink-0 text-[#1F5F4A]" /> : <Square size={17} className="mt-0.5 shrink-0 text-charcoal/40" />}
                  <span>{item.en}{item.hi && <span className="block text-[12px] text-charcoal/60">{item.hi}</span>}</span>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {edit && (
        <>
          <Heading n={consentNo + 1}>Signature</Heading>
          <p className="rounded-xl border border-dashed border-[#C9D5CD] px-3 py-6 text-center text-[12.5px] text-charcoal/55">The parent ticks every point above and signs here on the link.</p>
        </>
      )}
      {signed && (
        <>
          <Heading n={consentNo + 1}>Signature</Heading>
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:items-end">
            <div className="rounded-xl border border-[#D9E2DC] bg-white p-2">
              {signatureSrc ? <img src={signatureSrc} alt={`Signature of ${signed.signerName}`} className="mx-auto max-h-40 w-auto object-contain" /> : <p className="py-10 text-center text-[12px] text-charcoal/45">{signed.hasSignature === false ? 'No signature file' : 'Loading signature…'}</p>}
            </div>
            <div className="text-[13px]">
              <p className="font-bold">{signed.signerName}</p>
              <p className="text-charcoal/65">{signed.relation}{signed.signatureKind === 'photo' ? ' · signature photo uploaded' : ' · signed on the screen'}</p>
              <p className="text-charcoal/65">Signed {whenText(signed.at)}</p>
            </div>
          </div>
        </>
      )}

      {children}
    </article>
  );
}
