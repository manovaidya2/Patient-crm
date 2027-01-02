import { useEffect, useState } from 'react';
import { Camera, Check, FileText, Paperclip, X } from 'lucide-react';
import api from '../../api/axios.js';
import { workOutDues } from '../../utils/paymentParts.js';
import UtrRows, { isMultiUtr, utrTotal } from '../payments/UtrRows.jsx';
import SplitRows, { splitRowsFrom, splitTotal } from '../payments/SplitRows.jsx';
import CardChargeField, { cardAmountOf } from '../payments/CardChargeField.jsx';
import { CUSTOM_PICK_LABEL, ageBandFor, ageBandLabel, isCustomSupplyLabel } from '../../constants/supplyPlans.js';

const inputClass = 'w-full rounded-lg border border-cardline bg-offwhite-200 px-3 py-2 text-sm text-charcoal placeholder:text-charcoal/35 focus:border-sage focus:outline-none focus:ring-2 focus:ring-sage/20 disabled:opacity-60';
const serverBase = (import.meta.env.VITE_API_URL || 'http://localhost:5000/api').replace(/\/api\/?$/, '');
export const rupees = (value) => `Rs ${Number(value || 0).toLocaleString('en-IN')}`;

const SectionTitle = ({ letter, children, hint }) => (
  <div className="border-l-4 border-sage bg-sage/10 px-4 py-2.5"><h3 className="text-sm font-bold uppercase tracking-wide text-charcoal">{letter}. {children}</h3>{hint && <p className="text-xs text-charcoal/55">{hint}</p>}</div>
);
const Chip = ({ active, disabled, onClick, children }) => (
  <button type="button" disabled={disabled} aria-pressed={active} onClick={onClick} className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold transition ${active ? 'border-sage bg-sage text-white' : 'border-cardline bg-white text-charcoal/75 hover:border-sage/60'} disabled:opacity-60`}>{active && <Check size={12} />}{children}</button>
);
const Auto = ({ label, value }) => (
  <div><p className="mb-1 text-xs font-semibold text-charcoal/70">{label} <span className="font-normal text-charcoal/45">(auto)</span></p><p className="rounded-lg border border-cardline bg-offwhite-200 px-3 py-2 text-sm font-bold text-charcoal">{value}</p></div>
);

// The purchase order / payment paper (sections F, G, H). Used after post-counselling and when converting from Package Not Bought.
// It only shows and edits `values`; saving and converting belong to the screen that uses it.
// `planFromRecord`: the approved plan and its parts come from the post-counselling record (shown, not typed here).
// `lockedKeys`: boxes that stay as they are while the rest is edited (the Admin's "Edit PO").
const RECORD_PLAN_KEYS = ['plan', 'part1Amount', 'part2Amount', 'part3Amount'];
const PurchaseOrderForm = ({ defs, values, onChange, fee, contacts = {}, editable: formEditable, showEmi = false, onError, onUploading, uploadUrl = '/post-counseling/upload', planFromRecord = false, lockedKeys = [] }) => {
  const [banks, setBanks] = useState([]);
  const [uploading, setUploading] = useState(false);
  const open = (key) => Boolean(formEditable) && !lockedKeys.includes(key);

  useEffect(() => {
    api.get('/banks', { params: { active: 'true' } }).then(({ data }) => setBanks(data.banks || [])).catch(() => setBanks([]));
  }, []);
  useEffect(() => { onUploading?.(uploading); }, [uploading, onUploading]);

  // Several same-day UTRs: rows kept in values.utrEntries; the first row is also utrReference / transactionId.
  const utrRows = (values.utrEntries || []).length >= 2
    ? values.utrEntries.map((r) => ({ utr: r.utr || '', transactionId: r.transactionId || '', amount: r.amount ?? '' }))
    : [{ utr: values.utrReference || '', transactionId: values.transactionId || '', amount: '' }];
  const multiUtr = isMultiUtr(utrRows);
  const setUtrRows = (rows) => {
    const first = rows[0] || {};
    onChange('utrReference', first.utr || '');
    onChange('transactionId', first.transactionId || '');
    onChange('utrEntries', isMultiUtr(rows) ? rows : []);
    if (isMultiUtr(rows)) onChange('amountReceivedNow', String(utrTotal(rows)));
  };
  const received = Number(values.amountReceivedNow || 0);
  // The part paid by card (all of it on "Card (+3%)", the card parts of a split). Its charge has its own box and is
  // never typed into the amount received: the balance goes down by the amount only.
  const cardAmount = cardAmountOf({ mode: values.mode === 'Card (+3%)' ? 'card' : values.mode === 'Split' ? 'split' : '', amount: received, splitRows: values.splits });
  const chargeAfter = values.mode === 'Card (+3%)' ? 'amountReceivedNow' : values.mode === 'Split' && cardAmount > 0 ? 'splits' : '';
  // A split paper saved before the card charge box had no charge: it reads 0, not 3%.
  const chargeValue = values.cardCharge ?? (!open('cardCharge') && values.mode === 'Split' ? '0' : '');
  const outstanding = Math.max(Number(fee || 0) - received, 0);
  const visible = (field) => (!field.onlyFor || field.onlyFor.includes(values.mode)) && (!field.hideFor || !field.hideFor.includes(values.mode));

  // Each upload field keeps its own list: the PO paper image and the payment screenshots must never mix.
  const uploadFiles = (key) => async (event) => {
    const chosen = [...(event.target.files || [])];
    event.target.value = '';
    if (!chosen.length) return;
    setUploading(true); onError?.('');
    try {
      const body = new FormData();
      chosen.forEach((file) => body.append('screenshot', file));
      const { data } = await api.post(uploadUrl, body);
      onChange(key, [...(values[key] || []), ...data.files]);
    } catch (err) { onError?.(err.response?.data?.message || 'Screenshot could not be uploaded'); }
    finally { setUploading(false); }
  };

  const renderField = (field) => {
    if (!visible(field)) return null;
    const editable = open(field.key);
    const wrap = field.wide ? 'md:col-span-2' : '';
    if (field.type === 'bank') {
      return (
        <div key={field.key} className={wrap}>
          <p className="mb-1 text-xs font-semibold text-charcoal/70">{field.label}</p>
          <select disabled={!editable} value={values[field.key] || ''} onChange={(event) => onChange(field.key, event.target.value)} className={inputClass}>
            <option value="">{banks.length ? 'Select bank' : 'No active bank added'}</option>
            {banks.map((bank) => <option key={bank.id} value={bank.id}>{bank.displayName || bank.name}</option>)}
          </select>
        </div>
      );
    }
    if (field.type === 'files') {
      const files = values[field.key] || [];
      return (
        <div key={field.key} className={wrap}>
          <p className="mb-1 text-xs font-semibold text-charcoal/70">{field.label}</p>
          <div className="space-y-2">
            {editable && (
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-cardline bg-offwhite-200 px-3 py-2 text-sm font-semibold text-sage hover:border-sage/60">
                <Paperclip size={14} />{uploading ? 'Uploading...' : field.key === 'paperImages' ? 'Attach PO paper image' : 'Attach screenshots'}
                <input type="file" accept="image/*" multiple className="hidden" disabled={uploading} onChange={uploadFiles(field.key)} />
              </label>
            )}
            {editable && (
              <label className="ml-2 inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-cardline bg-offwhite-200 px-3 py-2 text-sm font-semibold text-sage hover:border-sage/60">
                <Camera size={14} />Take photo
                <input type="file" accept="image/*" capture="environment" className="hidden" disabled={uploading} onChange={uploadFiles(field.key)} />
              </label>
            )}
            {files.length > 0 ? (
              <ul className="flex flex-wrap gap-2">
                {files.map((file) => (
                  <li key={file.url} className="inline-flex items-center gap-1 rounded-full border border-cardline bg-white px-3 py-1 text-xs">
                    <FileText size={12} className="text-sage" />
                    <a href={`${serverBase}${file.url}`} target="_blank" rel="noreferrer" className="max-w-[180px] truncate font-semibold text-sage hover:underline">{file.fileName}</a>
                    {editable && <button type="button" aria-label={`Remove ${file.fileName}`} onClick={() => onChange(field.key, files.filter((item) => item.url !== file.url))} className="text-charcoal/50 hover:text-red-700"><X size={12} /></button>}
                  </li>
                ))}
              </ul>
            ) : <p className="text-xs text-charcoal/45">{field.key === 'paperImages' ? 'No PO paper image attached' : 'No screenshot attached'}</p>}
          </div>
        </div>
      );
    }
    // Split: the parts (online / cash / card); the amount received now is their total.
    if (field.type === 'splits') {
      const rows = (values.splits || []).length && 'ref' in values.splits[0] ? values.splits : splitRowsFrom({ splits: values.splits });
      return <div key={field.key} className="md:col-span-2"><p className="mb-1 text-xs font-semibold text-charcoal/70">{field.label}</p>{editable ? <SplitRows idPrefix="paper-split" rows={rows} onChange={(next) => { onChange('splits', next); onChange('amountReceivedNow', String(splitTotal(next))); }} /> : <p className="text-sm text-charcoal">{rows.map((r) => `${r.mode} ${rupees(r.amount)}${r.ref ? ` (${r.ref})` : ''}`).join(' + ')}</p>}</div>;
    }
    if (field.key === 'amountReceivedNow' && values.mode === 'Split') return <div key={field.key} className={wrap}><Auto label={`${field.label} (total of the parts)`} value={rupees(values.amountReceivedNow)} /></div>;
    // The UTR field shows all transfers; Transaction ID sits inside each transfer row.
    if (field.key === 'utrReference') return <div key={field.key} className="md:col-span-2"><UtrRows idPrefix="paper-utr" utrLabel={field.label} rows={utrRows} onChange={setUtrRows} disabled={!editable} /></div>;
    if (field.key === 'transactionId' || field.type === 'utrs') return null;
    if (field.key === 'amountReceivedNow' && multiUtr) return <div key={field.key} className={wrap}><Auto label={`${field.label} (total of UTRs)`} value={rupees(utrTotal(utrRows))} /></div>;
    if (planFromRecord && RECORD_PLAN_KEYS.includes(field.key)) {
      const raw = values[field.key];
      const shown = raw === '' || raw === null || raw === undefined ? '-' : field.type === 'money' ? rupees(raw) : raw;
      return <div key={field.key} className={wrap}><Auto label={field.label} value={shown} /></div>;
    }
    if (field.type === 'due') {
      const n = Number(field.key.match(/part(\d)Due/)?.[1]);
      const due = workOutDues(values, fee).dues[n];
      return <div key={field.key} className={wrap}><Auto label={field.label} value={due === '' ? '-' : rupees(due)} /></div>;
    }
    if (field.type === 'dueNote') return values[field.key] ? <div key={field.key} className={wrap}><Auto label={field.label} value={values[field.key]} /></div> : null;
    // Worked out from the age above as it is typed (the server works it out the same way when saving).
    if (field.type === 'ageGroup') return <div key={field.key} className={wrap}><Auto label={field.label} value={ageBandLabel(ageBandFor(values.patientAge)) || 'Enter the age (from 3 years)'} /></div>;
    if (field.type === 'auto') return <div key={field.key} className={wrap}><Auto label={field.label} value={values[field.key] || 'Generated on convert (PO-xxxx)'} /></div>;
    if (field.type === 'check') return <label key={field.key} className={`flex items-center gap-2 pt-6 text-sm font-semibold text-charcoal ${wrap}`}><input type="checkbox" disabled={!editable} checked={Boolean(values[field.key])} onChange={(event) => onChange(field.key, event.target.checked)} className="h-4 w-4 accent-sage" />{field.label}</label>;
    // The months / days of a custom supply are asked only once "Custom" is picked (the saved label reads "Custom: 4 months",
    // "Custom: 45 days").
    if (field.showWhen?.custom && !isCustomSupplyLabel(values[field.showWhen.key])) return null;
    const isOn = (option) => values[field.key] === option || (option === CUSTOM_PICK_LABEL && isCustomSupplyLabel(values[field.key]));
    return (
      <div key={field.key} className={wrap}>
        <p className="mb-1 text-xs font-semibold text-charcoal/70">{field.label}{field.key === 'mode' || field.required ? <span className="text-[#8C3B2E]"> *</span> : ''}</p>
        {field.type === 'single'
          ? <div className="flex flex-wrap gap-1.5">{field.options.map((option) => <Chip key={option} disabled={!editable} active={isOn(option)} onClick={() => onChange(field.key, isOn(option) ? '' : option)}>{option}</Chip>)}</div>
          : <input disabled={!editable} type={field.type === 'date' ? 'date' : field.type === 'time' ? 'time' : 'text'} inputMode={field.type === 'money' ? 'decimal' : field.numeric ? 'numeric' : undefined} value={values[field.key] ?? ''} onChange={(event) => onChange(field.key, event.target.value)} className={inputClass} />}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-3 md:grid-cols-3">
        <Auto label="Approved program fee" value={rupees(fee)} />
        <Auto label="Amount received now" value={rupees(received)} />
        <Auto label="Outstanding balance" value={rupees(outstanding)} />
      </div>

      <section className="space-y-3">
        <SectionTitle letter="F" hint="Payment collection & approved instalment plan">Payment collection</SectionTitle>
        {planFromRecord && <p className="rounded-lg bg-[#FBF7ED] px-3 py-2 text-xs text-charcoal/70">The approved plan and its parts come from the post-counselling record (section E). Each due is the balance left after that part. Change them on the record.</p>}
        <div className="grid gap-3 md:grid-cols-2">
          {defs.sectionF.flatMap((field) => [
            renderField(field),
            field.key === chargeAfter ? <CardChargeField key="cardCharge" id="paper-card-charge" cardAmount={cardAmount} value={chargeValue} onChange={(next) => onChange('cardCharge', next)} disabled={!open('cardCharge')} className={values.mode === 'Split' ? 'md:col-span-2' : ''} /> : null,
          ])}
          <Auto label="Outstanding balance (Rs)" value={rupees(outstanding)} />
        </div>
      </section>

      {(values.mode === 'EMI' || showEmi) && (
        <section className="space-y-3">
          <SectionTitle letter="G" hint="If applicable">EMI details</SectionTitle>
          <div className="grid gap-3 md:grid-cols-2">{defs.sectionG.map(renderField)}</div>
        </section>
      )}

      <section className="space-y-3">
        <SectionTitle letter="H" hint="The PO number is generated on convert and the PO goes to In Transit for verification">Purchase order &amp; patient / guardian consent</SectionTitle>
        <div className="grid gap-3 md:grid-cols-2">
          {defs.sectionH.map(renderField)}
          <Auto label="PO value (Rs)" value={rupees(fee)} />
          <Auto label="Part payment (Rs)" value={rupees(received)} />
          <Auto label="Balance (Rs)" value={rupees(outstanding)} />
          <div><p className="mb-1 text-xs font-semibold text-charcoal/70">Father's contact no.</p><p className="rounded-lg border border-cardline bg-offwhite-200 px-3 py-2 text-sm">{contacts.fatherNumber || '-'}</p></div>
          <div><p className="mb-1 text-xs font-semibold text-charcoal/70">Mother's contact no.</p><p className="rounded-lg border border-cardline bg-offwhite-200 px-3 py-2 text-sm">{contacts.motherNumber || '-'}</p></div>
        </div>
      </section>
    </div>
  );
};

export default PurchaseOrderForm;
