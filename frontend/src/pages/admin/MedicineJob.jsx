import { useCallback, useEffect, useMemo, useState } from 'react';
import useStaleState from '../../hooks/useStaleState.js';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Check, CheckCircle2, Clock3, ExternalLink, FileText, Lock, PauseCircle, BellRing, Pencil, Pill, PlayCircle, Printer, RefreshCw, RotateCcw, ShieldCheck, PackageCheck } from 'lucide-react';
import api from '../../api/axios.js';
import useLiveEvent from '../../api/useLiveEvent.js';
import Button from '../../components/ui/Button.jsx';
import Badge from '../../components/ui/Badge.jsx';
import Drawer from '../../components/ui/Drawer.jsx';
import { CompactAttachments } from '../../components/ui/Attachments.jsx';
import FormulationSheet from '../../components/medicine/FormulationSheet.jsx';
import { Chip, FieldLabel, poInput } from '../../components/purchaseOrders/CreatePurchaseOrderModal.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import BottleEditor from '../../components/medicine/BottleEditor.jsx';
import { ChitCorrection, ChitEditForm } from '../../components/medicine/ChitEditor.jsx';
import { ROLES, ROLE_LABELS, isAdminLike, roleAllowed } from '../../constants/roles.js';
import { AGE_BANDS, supplyKeyOf } from '../../constants/supplyPlans.js';
import SupplyChips from '../../components/medicine/SupplyChips.jsx';
import { customLengthOf, lengthText } from '../../constants/supplyPlans.js';
import { DelayChips, DelayTable, FixedNote } from '../../components/medicine/MedicineDelay.jsx';
import PatientFile from '../../components/medicine/PatientFile.jsx';
import { DosePaperUpload, DosePapersView } from '../../components/medicine/DosePapers.jsx';
import ChatQueries from '../../components/teamChat/ChatQueries.jsx';
import DoctorVerificationCheck from '../../components/medicine/DoctorVerificationCheck.jsx';
import MedicineBoxReceipt, { formatBoxReceiptTime } from '../../components/medicine/MedicineBoxReceipt.jsx';
import MedicineReleaseFlow from '../../components/medicine/MedicineReleaseFlow.jsx';
import TreatmentScopeCard from '../../components/medicine/TreatmentScopeCard.jsx';

const day = (v) => (v ? new Date(v).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '');
const pad2 = (n) => String(n).padStart(2, '0');
// Now as a datetime-local value (the latest a past moment can be).
const localNow = () => { const d = new Date(); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
const dateTime = (v) => (v ? new Date(v).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
const inputDay = (v) => (v ? new Date(v).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) : '');
const money = (v) => `Rs ${Number(v || 0).toLocaleString('en-IN')}`;
const num = (v) => (v == null || Number.isNaN(Number(v)) ? '-' : Number.isInteger(Number(v)) ? String(v) : String(Math.round(Number(v) * 1000) / 1000));
const URGENCY = { breached: ['Overdue', 'bg-[#8C3B2E]/10 text-[#8C3B2E]'], critical: ['Due within 24 h', 'bg-[#8C3B2E]/10 text-[#8C3B2E]'], risk: ['Due within 48 h', 'bg-amber-100 text-amber-900'], normal: ['On time', 'bg-emerald-100 text-emerald-800'] };
const ErrorText = ({ children }) => (children ? <p className="rounded-lg bg-[#8C3B2E]/8 px-3 py-2 text-sm text-[#8C3B2E]">{children}</p> : null);
const Section = ({ title, icon: Icon, action, children, tone }) => (
  <section className={`rounded-[14px] p-4 sm:p-[18px] ${tone === 'action' ? 'border-2 border-[#FDBA74] bg-gradient-to-b from-[#FFF7ED] to-white' : 'border border-[#E8DFCB] bg-white'}`}><div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h3 className={`flex items-center gap-2 font-display font-bold text-charcoal ${tone === 'action' ? 'text-[15px]' : 'text-[13.5px]'}`}>{Icon && <Icon size={16} className={tone === 'action' ? 'text-[#C2410C]' : 'text-sage'} />}{title}</h3>{action}</div>{children}</section>
);

// ManoVaidya chit card, as the Chit Book prints it. Under it: a correction made at packing, and (onEdit) the way to make one.
function ChitCard({ chit, patientName, checked, onToggle, disabled, onEdit }) {
  return (
    <div>
    <label className={`block cursor-pointer rounded-2xl border-[3px] bg-white p-3 text-[#1E1A26] transition ${checked ? 'border-emerald-600' : 'border-[#5F4B7E]'}`} style={{ fontFamily: '"Noto Sans Devanagari", system-ui, sans-serif' }}>
      <div className="flex items-center gap-2"><span className="text-xl font-extrabold tracking-tight text-[#5F4B7E]" style={{ fontFamily: 'system-ui, sans-serif' }}>ManoVaidya</span><span className="ml-auto font-bold">श्री</span><span className="flex h-6 w-6 items-center justify-center rounded-full border border-[#1E1A26] text-xs">{chit.chitNo}</span></div>
      <p className="text-center text-[10px] leading-tight">Your Mind and Soul Companion<br />मनोवैद्य आयुर्वेदिक चिकित्सालय</p>
      <p className="mt-2 rounded-full border border-[#8A8494] px-3 py-0.5 text-xs">नाम &nbsp;{patientName || chit.patientName || '______________'}</p>
      <p className="my-1 text-center text-base">{chit.when}</p>
      <p className="whitespace-pre-line text-sm leading-relaxed">{chit.dose}</p>
      {chit.note && <p className="text-center text-[9px]">{chit.note}</p>}
      <p className="mt-1 flex items-center justify-between font-mono text-[10px] text-[#8A8494]"><span>{chit.name} · पैक {chit.n}/{chit.of}</span><span className="flex items-center gap-1 font-sans text-xs font-semibold text-charcoal"><input type="checkbox" className="h-4 w-4 accent-emerald-600" checked={checked} disabled={disabled} onChange={onToggle} />Chit on pack</span></p>
    </label>
    <ChitCorrection chit={chit} />
    {onEdit && <button type="button" onClick={onEdit} className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-sage hover:underline print:hidden"><Pencil size={12} />Correct this chit</button>}
    </div>
  );
}

const STATUS_TONE = { ok: 'bg-emerald-100 text-emerald-800', short: 'bg-[#8C3B2E]/10 text-[#8C3B2E]', missing: 'bg-[#8C3B2E]/10 text-[#8C3B2E]', manual: 'bg-amber-100 text-amber-900' };
const STATUS_TEXT = { ok: 'OK', short: 'Short', missing: 'Not in Stocks', manual: 'Enter actual' };

// The stock match of a job: the item takes the wider first column, the four after it share the rest equally.
function StockTable({ rows }) {
  const head = 'px-4 py-2.5 text-[11px] font-bold uppercase tracking-wide text-charcoal/55';
  const amount = 'whitespace-nowrap px-4 py-3 text-right font-mono tabular-nums text-charcoal';
  return (
    <div className="overflow-x-auto rounded-lg border border-cardline">
      <table className="w-full min-w-[720px] table-fixed text-sm">
        <colgroup><col className="w-[36%]" /><col className="w-[16%]" /><col className="w-[16%]" /><col className="w-[16%]" /><col className="w-[16%]" /></colgroup>
        <thead className="bg-offwhite-200"><tr><th className={`${head} text-left`}>Item</th><th className={`${head} text-right`}>Needed</th><th className={`${head} text-right`}>In stock</th><th className={`${head} text-right`}>After</th><th className={`${head} text-center`}>Status</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.code} className="border-t border-cardline align-top">
            <td className="px-4 py-3">
              <b className="break-words font-mono text-charcoal">{r.code}</b>{r.formulaOf && <span className="ml-1.5 inline-block rounded bg-sage/15 px-1.5 py-0.5 text-[10px] font-bold text-sage">component of {r.formulaOf}</span>}
              <div className="mt-0.5 break-words text-xs text-charcoal/55">{r.for}</div>
              {r.itemCode && r.itemCode !== r.code && <div className="mt-0.5 break-words text-xs font-semibold text-teal-800">From Stocks: {r.itemCode} · {r.itemName}</div>}
              {r.status === 'missing' && <div className="mt-0.5 break-words text-xs text-[#8C3B2E]">No item in use in Stocks has this code or name</div>}
            </td>
            <td className={amount}>{num(r.qty)} <span className="text-charcoal/60">{r.unit}</span>{r.convertible && r.stockUnit && r.stockUnit !== r.unit ? <div className="text-xs text-charcoal/55">= {num(r.needInStock)} {r.stockUnit}</div> : null}</td>
            <td className={amount}>{r.available == null ? <span className="text-charcoal/40">-</span> : <>{num(r.available)} <span className="text-charcoal/60">{r.stockUnit}</span></>}</td>
            <td className={`${amount} ${r.balance != null && r.balance < 0 ? 'font-bold !text-[#8C3B2E]' : ''}`}>{r.balance == null ? <span className="text-charcoal/40">-</span> : <>{num(r.balance)} <span className="text-charcoal/60">{r.stockUnit}</span></>}</td>
            <td className="px-4 py-3 text-center"><span className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-bold ${STATUS_TONE[r.status] || STATUS_TONE.ok}`}>{STATUS_TEXT[r.status] || STATUS_TEXT.ok}</span></td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

const InfoRow = ({ label, value, sub }) => (value === '' || value == null ? null : (
  <div className="grid grid-cols-[120px_minmax(0,1fr)] gap-2 py-1 text-sm">
    <span className="text-charcoal/55">{label}</span>
    <span className="min-w-0 break-words font-medium text-charcoal">{value}{sub && <span className="block text-xs font-normal text-charcoal/55">{sub}</span>}</span>
  </div>
));
// What was done in a completed stage: every ticked checklist line, every value filled and the notes, each with a green tick.
// Older jobs may still carry the removed formulation-check fields.
const FIELD_LABEL = { shortageAccepted: 'Shortage request raised (stock was short)', readyByDate: 'Medicine will be ready by', formulaRef: 'Doctor approval / formula reference', exceptions: 'Patient-specific changes', batchNo: 'Preparation batch / job reference', preparerName: 'Prepared by (operator)', unitLog: 'Per-unit fill log reference', kitLocation: 'Kit tray / location' };
const fieldText = (field, value) => {
  if (value === true) return 'Yes';
  if (field?.type === 'datetime') return dateTime(value) || String(value);
  if (field?.type === 'date' || /^\d{4}-\d{2}-\d{2}/.test(String(value))) return day(value) || String(value);
  return String(value);
};
// What changed on the sheet for this patient, line by line (master value -> new value).
function sheetChanges(f) {
  if (!f) return [];
  const unit = (l) => l.unit || '';
  return f.lines.filter((l) => l.edited || l.added || l.removed).map((l) => {
    const by = l.added?.byName || l.edited?.byName || '';
    if (l.added) return { kind: 'added', title: `Added: ${l.name}`, detail: [`${num(l.qty)} ${unit(l)}`, l.when, l.dose].filter(Boolean).join(' · '), by };
    if (l.removed) return { kind: 'removed', title: `Removed: ${l.name}`, detail: l.original?.qty ? `was ${num(l.original.qty)} ${l.original.unit || unit(l)}` : '', by };
    const o = l.original || {};
    const parts = [];
    if (o.qty !== undefined && o.qty !== l.qty) parts.push(`quantity ${num(o.qty)} → ${num(l.qty)} ${unit(l)}`);
    if (o.dose !== undefined && (o.dose || '') !== (l.dose || '')) parts.push(`dose: "${o.dose || '-'}" → "${l.dose || '-'}"`);
    if (o.containers && (o.containers || []).join('+') !== (l.containers || []).join('+')) parts.push(`packs ${o.containers.join(' + ')} → ${(l.containers || []).join(' + ')} दिन`);
    if (l.packsText && l.packsText !== (o.containers || l.containers || []).join(', ')) parts.push(`packs: "${l.packsText}"`);
    (l.components || []).forEach((c) => {
      const original = (o.components || []).find((item) => item.code === c.code);
      if (!original) return;
      if (original.name !== undefined && original.name !== c.name) parts.push(`${original.name} → ${c.name}`);
      if (original.qty !== c.qty) parts.push(`${c.name} ${num(original.qty)} → ${num(c.qty)} ${c.unit}`);
    });
    if (o.packed !== undefined && o.packed !== l.packed) parts.push(l.packed ? 'packed' : 'not packed');
    if (!parts.length && l.edited?.changes?.length) parts.push(l.edited.changes.join(', '));
    return { kind: 'changed', title: `Changed: ${l.name}`, detail: parts.join(' · '), by };
  });
}
const CHANGE_TONE = { added: 'border-emerald-300 bg-emerald-100/70 text-emerald-900', removed: 'border-[#8C3B2E]/30 bg-[#8C3B2E]/10 text-[#8C3B2E]', changed: 'border-amber-300 bg-amber-100/70 text-amber-900' };

// The sheet changes the Admin made after this step was done (user, 2026-12-18): the step stays done and says so.
function SheetChangesAfter({ job, stage }) {
  const after = (job.sheetChanges || []).filter((c) => stage.doneAt && new Date(c.at) > new Date(stage.doneAt));
  if (!after.length) return null;
  return (
    <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-amber-950">
      <p className="text-[11px] font-bold uppercase tracking-wide">Sheet changed by Admin after this step</p>
      <ul className="mt-1 space-y-1.5">
        {after.map((c, i) => (
          <li key={`${c.at}-${i}`} className="text-xs">
            <p className="font-semibold">{c.byName} · {dateTime(c.at)}{c.stageLabel ? ` · at "${c.stageLabel}"` : ''}</p>
            {(c.changes || []).length > 0 && <p>{c.changes.join(' · ')}</p>}
            {(c.stock || []).length > 0 && <p className="text-amber-900/80">Stock: {c.stock.join(' · ')}</p>}
            {c.note && <p className="text-amber-900/70">{c.note}</p>}
          </li>
        ))}
      </ul>
    </div>
  );
}

function DoneList({ stage, job }) {
  if (stage.snapshot?.oldFlow) return <p className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900">Done before the fulfilment timeline (old request). Nothing was recorded for this step.</p>;
  const items = [
    ...stage.checks.filter((_, i) => stage.checksDone?.[i] !== false).map((text) => ({ text })),
    ...Object.entries(stage.values || {}).filter(([k, v]) => k !== 'batchRefs' && v !== '' && v != null && v !== false).map(([k, v]) => {
      const field = stage.fields.find((f) => f.key === k);
      const fixed = k === 'readyByDate' && job.request?.readyByDate ? (job.request.readyByFixed ? 'Fixed by post counselling on the PO paper' : `Filled by ${job.request.readyBySetByName || job.request.requestedByName || 'In Transit'}`) : '';
      return { text: `${field?.label || FIELD_LABEL[k] || k}: ${fieldText(field, v)}`, sub: fixed };
    }),
    stage.notes ? { text: `Notes: ${stage.notes}`, sub: `by ${stage.doneByName}` } : null,
  ].filter(Boolean);
  // The doctor's step also lists every change made on the sheet for this patient, highlighted.
  const changes = stage.key === 'formula' ? sheetChanges(job.formulation) : [];
  if (!items.length && !changes.length) return null;
  return (
    <div>
      {stage.key === 'formula' && (
        <div className="mb-3">
          <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-amber-900">Changes on the sheet for this patient{changes.length ? ` (${changes.length})` : ''}</p>
          {changes.length ? (
            <ul className="space-y-1.5">
              {changes.map((c, i) => (
                <li key={i} className={`rounded-lg border px-3 py-2 ${CHANGE_TONE[c.kind]}`}>
                  <span className="block font-bold">{c.title}</span>
                  {c.detail && <span className="block text-xs">{c.detail}</span>}
                  {c.by && <span className="block text-[11px] opacity-75">by {c.by}</span>}
                </li>
              ))}
            </ul>
          ) : <p className="rounded-lg border border-emerald-200 bg-white/60 px-3 py-2 text-sm">No change: the sheet was verified as built from the Formulation Master.</p>}
        </div>
      )}
      <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-emerald-800">Done in this stage</p>
      <ul className="space-y-1.5">
        {items.map((item, i) => (
          <li key={i} className="flex gap-2">
            <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded bg-emerald-600 text-white" role="img" aria-label="Done"><Check size={12} strokeWidth={3} /></span>
            <span className="min-w-0"><span className="font-semibold text-emerald-900">{item.text}</span>{item.sub && <span className="block text-xs text-emerald-800/75">{item.sub}</span>}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// What earlier fulfilment steps wrote - the doctor's remarks, QC findings, remarks and notes of any step - in every
// later step, so the next person reads them before working. (The In Transit request's notes are not repeated here.)
const doctorRemarksOf = (job) => String(job.stages.find((s) => s.key === 'formula')?.values?.remarks || '').trim();
function EarlierNotes({ job, stage }) {
  const at = job.stages.findIndex((s) => s.key === stage.key);
  const rows = [];
  job.stages.slice(0, Math.max(at, 0)).forEach((s) => {
    if (s.state !== 'done') return;
    (s.fields || []).filter((f) => f.type === 'textarea' && String(s.values?.[f.key] ?? '').trim()).forEach((f) => rows.push({ key: `${s.key}-${f.key}`, step: `${s.n} · ${s.label}`, label: f.label, text: s.values[f.key], by: s.doneByName, at: s.doneAt }));
    if (String(s.notes || '').trim()) rows.push({ key: `${s.key}-notes`, step: `${s.n} · ${s.label}`, label: 'Notes', text: s.notes, by: s.doneByName, at: s.doneAt });
  });
  if (!rows.length) return null;
  return (
    <div className="rounded-lg border-2 border-sky-200 bg-sky-50 p-3">
      <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-sky-900">Remarks &amp; notes from earlier steps</p>
      <ul className="space-y-1.5">
        {rows.map((r) => (
          <li key={r.key} className="rounded-md bg-white/80 px-3 py-2 text-sm">
            <p className="text-[11px] font-semibold text-sky-900/80">{r.step} · {r.label}{r.by ? ` · ${r.by}` : ''}{r.at ? ` · ${dateTime(r.at)}` : ''}</p>
            <p className="whitespace-pre-line text-charcoal">{r.text}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

// Step 10: the doctor verifies steps 7, 8 and 9 together - what each recorded and the dose-paper pages.
const VERIFIED_BY_DOCTOR = ['pack1', 'photos', 'pack2'];
function VerifySteps({ job }) {
  return (
    <div className="space-y-3 rounded-lg border border-sage/30 bg-[#F3F6F2] p-3">
      <p className="text-sm font-bold text-charcoal">Verify packing and treatment-paper records</p>
      {VERIFIED_BY_DOCTOR.map((key) => {
        const st = job.stages.find((x) => x.key === key);
        if (!st) return null;
        return (
          <div key={key} className={`rounded-lg border p-3 text-sm ${st.state === 'done' ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-cardline bg-white text-charcoal/60'}`}>
            <p className="mb-1.5 font-bold">{st.n} · {st.label} <span className="font-normal opacity-75">{st.state === 'done' ? `· ${st.doneByName} · ${dateTime(st.doneAt)}` : '· not done'}</span></p>
            {st.state === 'done' && <DoneList stage={st} job={job} />}
            {key === 'photos' && st.state === 'done' && <div className="mt-2"><DosePapersView job={job} /></div>}
          </div>
        );
      })}
    </div>
  );
}

const SOURCE = { conversion:'post-counselling conversion', manual: 'added manually', legacy: 'older PO' };

// Step 0: everything the request brought from In Transit, and the patient's whole file from the Records Room.
function RequestStep({ job, onNext }) {
  const r = job.request || {};
  const sentBy = r.requestedByName ? `chosen by ${r.requestedByName}` : 'chosen by In Transit';
  return (
    <Section title="0 · Medicine request received" icon={FileText} action={<span className="text-xs text-charcoal/50">दवा अनुरोध · In Transit → Medicine Department</span>}>
      <p className="mb-3 text-sm text-charcoal/70">Read the request and the patient's file first. Then accept the order in stage 1.</p>
      <div className="grid gap-3 xl:grid-cols-2">
        <div className="rounded-lg border border-cardline bg-white/70 px-3 py-2">
          <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-charcoal/50">Request</p>
          <InfoRow label="Requested" value={dateTime(r.requestedAt || job.requestedAt)} sub={r.requestedByName ? `by ${r.requestedByName}` : ''} />
          <InfoRow label="Purchase order" value={job.poNumber ? <span>{job.purchaseOrderId ? <Link to={`/admin/purchase-orders/${job.purchaseOrderId}`} className="font-mono text-sage hover:underline">{job.poNumber}</Link> : job.poNumber}</span> : ''} sub={r.po ? [r.po.createdByName && `created by ${r.po.createdByName}`, SOURCE[r.po.source], dateTime(r.po.createdAt)].filter(Boolean).join(' · ') : ''} />
          <InfoRow label="Phase" value={`Phase ${job.phase}`} />
          <InfoRow label="Category" value={r.caseCategory || job.caseCategory || 'Not given'} sub={r.caseCategory ? sentBy : ''} />
          <InfoRow label="Supply" value={job.supplyLabel || 'Not set'} sub={job.fixedPlan?.supply ? 'Sent by post counselling (PO) · read-only' : job.supplyLabel ? sentBy : ''} />
          <InfoRow label="Age group" value={job.ageBandLabel || 'Not set'} sub={[job.fixedPlan?.ageBand ? 'Sent by post counselling (PO) · read-only' : job.ageBandLabel ? sentBy : '', r.patient?.age && `patient age ${r.patient.age}`].filter(Boolean).join(' · ')} />
          <InfoRow label="Ready by" value={day(r.readyByDate || job.readyByDate) || 'Not set'} sub={r.readyByDate ? `${r.readyByFixed ? 'Fixed by post counselling on the PO paper' : `Filled by ${r.readyBySetByName || r.requestedByName || 'In Transit'}${r.readyBySetAt ? ` · ${dateTime(r.readyBySetAt)}` : ''}`} · cannot be changed here` : ''} />
          <InfoRow label="Notes" value={r.notes || job.requestNotes || '-'} />
          <InfoRow label="Medicines" value={r.medicines || job.medicines} sub="Typed with an older request" />
        </div>
        <div className="rounded-lg border border-cardline bg-white/70 px-3 py-2">
          <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-charcoal/50">Patient</p>
          <InfoRow label="Name" value={job.patientName} />
          <InfoRow label="Patient ID" value={job.patientCode} />
          <InfoRow label="Age (this phase)" value={r.patient?.age} />
          <InfoRow label="Gender" value={r.patient?.gender} />
          <InfoRow label="Parent / relative" value={r.patient?.guardianName} />
          <InfoRow label="City" value={r.patient?.city} />
        </div>
      </div>
      <PatientFile documents={job.patientDocuments || []} className="mt-3" />
      {r.prescriptionFiles?.length > 0 && <CompactAttachments files={r.prescriptionFiles} label="Prescription (older request)" className="mt-2" />}
      {onNext && <Button className="mt-3" onClick={onNext}>Next: 1 · {job.stages[0]?.label}</Button>}
    </Section>
  );
}

// Preparation of sheet medicines with no Stocks item: draw from a picked item, or record it as made without Stocks.
function UnlinkedPrep({ job, picks, setPicks, disabled }) {
  const options = job.stockOptions || [];
  const set = (key, patch) => setPicks((o) => ({ ...o, [key]: { ...(o[key] || {}), ...patch } }));
  return (
    <div className="overflow-x-auto rounded-lg border border-sky-200">
      <table className="w-full text-sm"><thead className="bg-sky-50 text-[11px] uppercase tracking-wide text-sky-900/70"><tr><th className="px-3 py-2 text-left">Sheet medicine (not linked to Stocks)</th><th className="px-3 py-2 text-left">Drawn from</th><th className="px-3 py-2 text-right">Actual used</th></tr></thead>
        <tbody>{job.unlinked.map((u) => {
          const pick = picks[u.key] || {};
          const item = options.find((o) => o.code === pick.code);
          const sameUnit = !item || item.unit === u.unit || (u.unit === 'spoon' && item.unit === 'g' && item.gramsPerSpoon) || (u.unit === 'drop' && item.unit === 'ml' && item.dropsPerMl);
          return (
            <tr key={u.key} className="border-t border-sky-100 align-top">
              <td className="px-3 py-2"><b>{u.name}</b><div className="text-xs text-charcoal/55">Sheet: {num(u.qty)} {u.unit}{u.when ? ` · ${u.when}` : ''}</div></td>
              <td className="px-3 py-2">
                <select className={`${poInput} min-w-[14rem]`} value={pick.code || ''} onChange={(e) => set(u.key, { code: e.target.value })} disabled={disabled}>
                  <option value="">Made without Stocks (nothing drawn)</option>
                  {options.map((o) => <option key={o.code} value={o.code}>{o.code} - {o.name} ({o.available} {o.unit})</option>)}
                </select>
                {item && !sameUnit && <div className="mt-1 text-[11px] font-semibold text-amber-800">Enter the actual {item.unit} ({u.unit} to {item.unit} is not set in Stocks)</div>}
              </td>
              <td className="px-3 py-2 text-right"><input className={`${poInput} ml-auto w-32 text-right`} type="number" step="0.001" min="0" placeholder={item && item.unit !== u.unit ? '' : num(u.qty)} value={pick.actual ?? ''} onChange={(e) => set(u.key, { actual: e.target.value })} disabled={disabled} /><div className="text-[10px] text-charcoal/45">{item?.unit || u.unit}</div></td>
            </tr>
          );
        })}</tbody></table>
      <p className="px-3 py-2 text-xs text-charcoal/55">Pick the Stocks item to draw it from (Stocks go down and the ledger is written), or leave "Made without Stocks" to only record the quantity. Leave the quantity empty to use the sheet quantity.</p>
    </div>
  );
}

function StageWork({ job, stage, canAct, onDone, onError }) {
  const { user } = useAuth();
  const [err, setErr] = useState('');
  // Errors show at the top of the page and right above the button, so a rejected stage is never missed.
  const report = (message) => { setErr(message); onError(message); };
  const [checks, setChecks] = useState({});
  const [fields, setFields] = useState({});
  const [notes, setNotes] = useState('');
  const [consumption, setConsumption] = useState({});
  // Sheet medicines without a Stocks item: { [line key]: { code, actual } } (no code = made without Stocks).
  const [unlinkedPick, setUnlinkedPick] = useState({});
  const [chits, setChits] = useState({});
  // The chit being corrected (its key): the Medicine Department fixes what came wrong from the sheet.
  const [editingChit, setEditingChit] = useState('');
  const [files, setFiles] = useState({});
  // Step 9: papers added on the page (name per paper_<i>) and earlier papers to drop.
  const [paperRows, setPaperRows] = useState([]);
  const [removedPapers, setRemovedPapers] = useState([]);
  const [busy, setBusy] = useState(false);
  // The formulation sheet above is open for editing / has unsaved changes: the stage waits until it is saved.
  const [sheetUnsaved, setSheetUnsaved] = useState(false);
  useEffect(() => {
    setChecks({}); setNotes(''); setConsumption({}); setUnlinkedPick({}); setChits({}); setEditingChit(''); setFiles({}); setPaperRows([]); setRemovedPapers([]);
    setFields(stage.key === 'accept' ? { readyByDate: inputDay(job.readyByDate) } : {});
  }, [stage.key, job.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const allChecked = stage.checks.every((_, i) => checks[i]);
  // Step 2: the treatment components (section C of the purchase) are approved before the formulation is sent.
  const scopePending = stage.key === 'formula' && Boolean(job.treatmentScope) && !job.treatmentScope.missing && !job.treatmentScope.approval;
  const submit = async () => {
    if (sheetUnsaved) { report('पहले Formulation sheet save करें, फिर stage पूरा करें।'); return; }
    if (stage.key === 'photos') {
      const missing = paperRows.findIndex((r, i) => !r.name.trim() || !(files[`paper_${i}`] || []).length);
      if (missing >= 0) { report(paperRows[missing].name.trim() ? `Upload the pages of "${paperRows[missing].name.trim()}"` : 'Enter the name of each paper you added'); return; }
    }
    setBusy(true); report('');
    try {
      const body = new FormData();
      body.append('checks', JSON.stringify(stage.checks.map((_, i) => Boolean(checks[i]))));
      // A date and time typed in the browser goes as an exact moment.
      body.append('fields', JSON.stringify(Object.fromEntries(Object.entries(fields).map(([k, val]) => [k, stage.fields.find((x) => x.key === k)?.type === 'datetime' && val ? new Date(val).toISOString() : val]))));
      body.append('notes', notes);
      if (stage.key === 'prepare') body.append('consumption', JSON.stringify(job.consumption.filter((c) => !c.key).map((c) => ({ code: c.code, actual: consumption[c.code] === undefined || consumption[c.code] === '' ? null : Number(consumption[c.code]) }))));
      if (stage.key === 'prepare') body.append('unlinked', JSON.stringify((job.unlinked || []).map((u) => { const pick = unlinkedPick[u.key] || {}; return { key: u.key, code: pick.code || '', actual: pick.actual === undefined || pick.actual === '' ? null : Number(pick.actual) }; })));
      if (stage.key === 'photos') { body.append('papers', JSON.stringify(paperRows.map((r, slot) => ({ name: r.name.trim(), slot })))); body.append('removePapers', JSON.stringify(removedPapers)); }
      if (stage.key === 'fill') body.append('chits', JSON.stringify(job.chits.map((c) => ({ key: c.key, confirmed: c.confirmed || Boolean(chits[c.key]) }))));
      // Every chosen image goes under its slot (photoA, paper_0, paper_1, ...).
      Object.entries(files).forEach(([key, list]) => (list || []).forEach((file) => body.append(key, file)));
      const { data } = await api.post(`/medicine-jobs/${job.id}/stages/${stage.key}`, body);
      onDone(data.job, `${stage.n}. ${stage.label} saved.`);
    } catch (e) { report(e.response?.data?.message || 'Could not save this stage'); } finally { setBusy(false); }
  };
  const rebuild = async () => {
    if (job.formulation?.edited && !window.confirm('This sheet has patient-specific corrections. Rebuilding from the Formulation Master drops them. Continue?')) return;
    setBusy(true); report('');
    try { const { data } = await api.post(`/medicine-jobs/${job.id}/rebuild`); onDone(data.job, 'Sheet rebuilt from the current Formulation Master.'); }
    catch (e) { report(e.response?.data?.message || 'Could not rebuild the sheet'); } finally { setBusy(false); }
  };
  const field = (f) => {
    const v = fields[f.key] ?? '';
    const set = (value) => setFields((old) => ({ ...old, [f.key]: value }));
    if (f.type === 'select') return <FieldLabel key={f.key} label={f.label} required={f.required}><select className={poInput} value={v} onChange={(e) => set(e.target.value)} disabled={!canAct}><option value="">Select</option>{f.options.map((o) => <option key={o} value={o}>{o}</option>)}</select></FieldLabel>;
    if (f.type === 'textarea') return <FieldLabel key={f.key} label={f.label} required={f.required} className="sm:col-span-2"><textarea className={poInput} rows={2} value={v} onChange={(e) => set(e.target.value)} disabled={!canAct} /></FieldLabel>;
    if (f.type === 'datetime') return <FieldLabel key={f.key} label={f.label} required={f.required}><input className={poInput} type="datetime-local" max={localNow()} value={v} onChange={(e) => set(e.target.value)} disabled={!canAct} /></FieldLabel>;
    const fixed = f.key === 'readyByDate' && Boolean(job.readyByDate) && !isAdminLike(user);
    return <FieldLabel key={f.key} label={f.label} required={f.required}><input className={poInput} type={f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text'} {...(f.type === 'number' ? { min: 0, step: f.step || 'any', inputMode: 'decimal' } : {})} value={v} onChange={(e) => set(e.target.value)} disabled={!canAct || fixed} />{fixed && <FixedNote />}</FieldLabel>;
  };
  const unticked = stage.checks.filter((_, i) => !checks[i]).length;
  const missingFields = stage.fields.filter((f) => f.required && !String(fields[f.key] ?? '').trim()).map((f) => f.label);
  // A photo uploaded earlier (e.g. before a revert) counts.
  const missingFiles = (stage.files || []).filter((f) => f.required && !(files[f.key] || []).length && !(f.key === 'photoA' && (job.photos?.overview || []).length)).map((f) => f.label);
  const canFixChits = stage.key === 'fill' && canAct && roleAllowed([ROLES.ADMIN, ROLES.MEDICINE_DEPARTMENT], user);
  // A corrected chit is ticked again: its tick on this page is taken off.
  const chitSaved = (next, message) => {
    const text = (c) => [c.when, c.dose, c.note || ''].join('|');
    const before = new Map((job.chits || []).map((c) => [c.key, text(c)]));
    setChits((old) => Object.fromEntries(Object.entries(old).filter(([key]) => { const now = (next.chits || []).find((c) => c.key === key); return now && text(now) === before.get(key); })));
    setEditingChit('');
    onDone(next, message);
  };
  const chitsLeft = stage.key === 'fill' ? (job.chits || []).filter((c) => !c.confirmed && !chits[c.key]).length : 0;
  const notDone = [
    sheetUnsaved && 'पहले ऊपर की Formulation sheet save करें (Save) या Cancel करें। उसके बाद ही यह stage पूरा होकर अगले stage पर जाएगा।',
    Boolean(editingChit) && 'A chit is open for correction: save it or cancel first.',
    scopePending && 'ऊपर के Treatment & support components approve करें (जैसे हैं, या ticks बदलकर), तब formulation भेजी जाएगी।',
    unticked > 0 && `Checklist: ${unticked} point${unticked > 1 ? 's' : ''} पर tick बाकी है (${stage.checks.length - unticked} of ${stage.checks.length} ticked)।`,
    missingFields.length > 0 && `भरें: ${missingFields.join(', ')}`,
    missingFiles.length > 0 && `Photo upload करें: ${missingFiles.join(', ')}`,
    chitsLeft > 0 && `${chitsLeft} chit${chitsLeft > 1 ? 's' : ''} पर tick बाकी है (pack पर लगने के बाद tick करें)।`,
  ].filter(Boolean);
  const doctorRemarks = doctorRemarksOf(job);
  return (
    <div className="space-y-4">
      <EarlierNotes job={job} stage={stage} />
      {stage.key === 'formula' && (
        <p className="rounded-lg border border-sage/30 bg-sage/10 px-3 py-2 text-sm text-charcoal/80">Changes made here (dose, quantity, a medicine added or removed) are for <b>{job.patientName}</b>'s request only. The Formulation Master is not changed.</p>
      )}
      {['review', 'formula'].includes(stage.key) && job.formulation && (
        <div className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${job.masterOutdated ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-cardline bg-offwhite-200/60 text-charcoal/70'}`}>
          {job.formulation.custom ? <span>{customLengthOf(job.formulation.plan) ? `Custom supply of ${lengthText(job.formulation.days)}` : job.formulation.ageBandLabel}: no Formulation Master - this sheet is made for this patient.</span> : <span>Built from the Formulation Master {job.formulation.master?.version ? `v${job.formulation.master.version}` : '(document values)'}{job.formulation.master?.updatedByName ? ` · edited by ${job.formulation.master.updatedByName}` : ''}.{roleAllowed([ROLES.ADMIN, ROLES.DOCTOR], user) && <> <Link to="/admin/formulation-master" className="font-semibold text-sage hover:underline">Open Formulation Master</Link></>}</span>}
          {job.masterOutdated && <span className="flex items-center gap-2 font-semibold">The master changed since (now v{job.masterVersion}).{canAct && <Button size="sm" variant="outline" disabled={busy} onClick={rebuild}><RefreshCw size={13} />Rebuild sheet</Button>}</span>}
        </div>
      )}
      {stage.key === 'formula' && job.formulation?.customSupply && (
        <div className="rounded-lg border-2 border-sky-200 bg-sky-50 p-3 text-sm text-sky-950">
          <p className="font-bold">Custom supply of {lengthText(job.formulation.days)}: sample formulation from the Formulation Master</p>
          <p className="mt-1 text-[13px]">The quantities are the master's six-month quantities for {job.formulation.ageBandLabel} scaled to {job.formulation.days} days. Correct a dose or quantity, remove a medicine or add one with the edit button on the sheet below, then complete this step.</p>
        </div>
      )}
      {stage.key === 'formula' && job.formulation?.custom && (
        <div className="rounded-lg border-2 border-sky-200 bg-sky-50 p-3 text-sm text-sky-950">
          <p className="font-bold">{customLengthOf(job.formulation.plan) ? `Custom supply of ${lengthText(job.formulation.days)}` : job.formulation.ageBandLabel}: no Formulation Master - create this child's formulation</p>
          <p className="mt-1 text-[13px]">"Create formulation" below, add each medicine with its timing, dose and total quantity, save, then complete this step. It goes to the Medicine Department as you made it.</p>
        </div>
      )}
      {stage.key === 'review' && <p className="rounded-lg border border-sage/30 bg-sage/10 px-3 py-2 text-sm text-charcoal/80">The formulation exactly as the doctor sent it. Work from it as it is; anything unclear goes back to the doctor (Hold).</p>}
      {['review', 'formula'].includes(stage.key) && <FormulationSheet showSelectedGhrits remarks={stage.key === 'formula' ? String(fields.remarks ?? '').trim() : doctorRemarks} f={job.formulation} patientName={job.patientName} patientCode={job.patientCode} canEdit={stage.key === 'formula' && roleAllowed([ROLES.ADMIN, ROLES.DOCTOR], user)} jobId={job.id} stockOptions={job.stockOptions || []} onSaved={onDone} onError={report} onUnsavedChange={setSheetUnsaved} />}
      {stage.key === 'formula' && <TreatmentScopeCard job={job} canEdit={canAct && roleAllowed([ROLES.ADMIN, ROLES.DOCTOR], user)} onSaved={onDone} onError={report} />}
      {['review', 'stock', 'prepare'].includes(stage.key) && <BottleEditor job={job} canEdit={canAct && roleAllowed([ROLES.ADMIN, ROLES.MEDICINE_DEPARTMENT], user)} onSaved={onDone} onError={report} />}
      {stage.key === 'qc' && job.preparerName && (
        <p className="rounded-lg bg-offwhite-200/60 px-3 py-2 text-sm text-charcoal/70">
          Prepared by <b>{job.preparerName}</b>.
        </p>
      )}
      {stage.key === 'stock' && <>
        <StockTable rows={job.stockTable} />
        {(job.unlinked || []).length > 0 && <p className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900"><b>Not linked to Stocks:</b> {job.unlinked.map((u) => `${u.name} (${num(u.qty)} ${u.unit})`).join(', ')}. At preparation pick the Stocks item each one is drawn from, or record it as made without Stocks.</p>}
        {job.stockTable.some((r) => r.status === 'short') && <label className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"><input type="checkbox" className="mt-0.5 h-4 w-4 accent-amber-700" checked={Boolean(fields.shortageAccepted)} onChange={(e) => setFields((o) => ({ ...o, shortageAccepted: e.target.checked }))} disabled={!canAct} />Shortage request raised for the short items; continue (preparation will still need the stock).</label>}
      </>}
      {stage.key === 'prepare' && !job.consumption.filter((c) => !c.key).length && !(job.unlinked || []).length && <p className="rounded-lg border border-dashed border-cardline px-3 py-4 text-center text-sm text-charcoal/55">No medicine on the sheet is packed in this supply.</p>}
      {stage.key === 'prepare' && job.consumption.filter((c) => !c.key).length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-cardline">
          <table className="w-full text-sm"><thead className="bg-offwhite-200 text-[11px] uppercase tracking-wide text-charcoal/55"><tr><th className="px-3 py-2 text-left">Drawn from stock</th><th className="px-3 py-2 text-right">Per sheet</th><th className="px-3 py-2 text-right">Actual used</th></tr></thead>
            <tbody>{job.consumption.filter((c) => !c.key).map((c) => { const row = job.stockTable.find((r) => r.code === c.code); const needs = row && !row.convertible; return <tr key={c.code} className="border-t border-cardline"><td className="px-3 py-2"><b className="font-mono">{c.code}</b> <span className="text-xs text-charcoal/55">{c.name}</span>{c.formulaOf && <span className="ml-1.5 rounded bg-sage/15 px-1.5 py-0.5 text-[10px] font-bold text-sage">component of {c.formulaOf}</span>}{needs && <div className="text-[11px] font-semibold text-amber-800">Enter the actual {row.stockUnit} ({c.unit} to {row.stockUnit} not set in Stocks)</div>}</td><td className="px-3 py-2 text-right font-mono">{num(c.planned)} {c.unit}{row?.convertible && row.stockUnit !== c.unit ? ` = ${num(row.needInStock)} ${row.stockUnit}` : ''}</td><td className="px-3 py-2 text-right"><input className={`${poInput} ml-auto w-32 text-right`} type="number" step="0.001" min="0" placeholder={row?.convertible ? num(row.needInStock) : ''} value={consumption[c.code] ?? ''} onChange={(e) => setConsumption((o) => ({ ...o, [c.code]: e.target.value }))} disabled={!canAct} /><div className="text-[10px] text-charcoal/45">{row?.stockUnit || c.unit}</div></td></tr>; })}</tbody></table>
          <p className="px-3 py-2 text-xs text-charcoal/55">Leave a box empty to use the sheet quantity. Completing this stage reduces Stocks by the actual quantities and writes the ledger.</p>
        </div>
      )}
      {stage.key === 'prepare' && (job.unlinked || []).length > 0 && <UnlinkedPrep job={job} picks={unlinkedPick} setPicks={setUnlinkedPick} disabled={!canAct} />}
      {stage.key === 'fill' && (
        <div>
          <div className="mb-2 flex items-center justify-between"><p className="text-sm font-semibold text-charcoal">{job.chits.length} chits - tick each one once it is on its pack</p><button type="button" className="inline-flex items-center gap-1 text-xs font-semibold text-sage hover:underline" onClick={() => window.print()}><Printer size={13} />Print chits</button></div>
          {canFixChits && <p className="mb-2 rounded-lg border border-sage/30 bg-sage/10 px-3 py-2 text-xs text-charcoal/80 print:hidden">The chits are filled by themselves from the formulation sheet. If something came wrong on one (timing, dose or note), use <b>Correct this chit</b> under it. The sheet is not changed.</p>}
          <div className="grid items-start gap-3 sm:grid-cols-2 xl:grid-cols-3">{job.chits.map((c) => (editingChit === c.key
            ? <ChitEditForm key={c.key} job={job} chit={c} onSaved={chitSaved} onError={report} onClose={() => setEditingChit('')} />
            : <ChitCard key={c.key} chit={c} patientName={job.patientName} checked={c.confirmed || Boolean(chits[c.key])} disabled={!canAct || c.confirmed} onToggle={() => setChits((o) => ({ ...o, [c.key]: !o[c.key] }))} onEdit={canFixChits && !editingChit ? () => setEditingChit(c.key) : undefined} />))}</div>
        </div>
      )}
      {stage.key === 'pack1' && <DosePaperUpload part="overview" job={job} files={files} setFiles={setFiles} disabled={!canAct} />}
      {stage.key === 'photos' && <DosePaperUpload part="papers" job={job} files={files} setFiles={setFiles} rows={paperRows} setRows={setPaperRows} removed={removedPapers} setRemoved={setRemovedPapers} disabled={!canAct} />}
      {stage.key === 'final' && <VerifySteps job={job} />}
      {stage.key === 'release' && job.payment && (
        <div className={`rounded-lg px-3 py-2 text-sm ${job.payment.releasable ? 'bg-emerald-50 text-emerald-900' : 'bg-amber-50 text-amber-900'}`}>
          <b>{job.payment.waived && job.payment.releasable ? 'Payment waived (Known person).' : job.payment.releasable ? 'Payment cleared by In Transit.' : 'Release blocked.'}</b> Phase {job.phase}: {money(job.payment.amountPaid)} verified of {money(job.payment.totalAmount)}{job.payment.remaining > 0 ? `, balance ${money(job.payment.remaining)}` : ''}{job.payment.pendingCount ? `, ${job.payment.pendingCount} payment(s) pending verification` : ''}{!job.payment.patientApproved ? ', patient not approved' : ''}{job.payment.hold ? ', phase on hold' : ''}.
        </div>
      )}
      <div>
        <p className="mb-1.5 text-[10.5px] font-bold uppercase tracking-wide text-charcoal/60">Checklist · {stage.sop} <span className="normal-case tracking-normal text-charcoal/55">· {stage.checks.filter((_, i) => checks[i]).length} of {stage.checks.length} ticked</span></p>
        <ul className="space-y-1.5">{stage.checks.map((c, i) => <li key={i}><label className={`flex items-start gap-2.5 rounded-[10px] border px-3 py-2.5 text-[13px] ${checks[i] ? 'border-[#A7D3B8] bg-[#F6FBF7] text-charcoal/60 line-through decoration-[#A7D3B8]' : 'border-[#EFE3CF] bg-[#FBF7ED] text-charcoal'} ${canAct ? 'cursor-pointer hover:border-[#DED2BD]' : ''}`}><input type="checkbox" className="mt-0.5 h-[18px] w-[18px] shrink-0 accent-sage" checked={Boolean(checks[i])} disabled={!canAct} onChange={(e) => setChecks((o) => ({ ...o, [i]: e.target.checked }))} />{c}</label></li>)}</ul>
      </div>
      {stage.fields.length > 0 && <div className="grid gap-3 sm:grid-cols-2">{stage.fields.map(field)}</div>}
      <ErrorText>{err}</ErrorText>
      {canAct && notDone.length > 0 && (
        <div role="alert" className="rounded-lg border border-[#FDBA74] bg-[#FFF7ED] px-3 py-2 text-sm text-[#9A3412]">
          <p className="flex items-center gap-2 font-bold text-[#C2410C]"><Lock size={15} />Stage अभी complete नहीं होगा:</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-6">{notDone.map((reason) => <li key={reason}>{reason}</li>)}</ul>
        </div>
      )}
      {canAct ? <Button disabled={busy || !allChecked || scopePending || sheetUnsaved || Boolean(editingChit)} onClick={submit}><Check size={15} />{busy ? 'Saving...' : stage.key === 'release' ? 'Release to In Transit' : stage.key === 'final' ? 'Mark medicine ready' : 'Complete stage'}</Button>
        : <p className="flex items-center gap-2 text-sm text-charcoal/55"><Lock size={14} />This stage is completed by {stage.roles.map((r) => ROLE_LABELS[r]).join(' / ')}.</p>}
    </div>
  );
}

export default function MedicineJobPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [job, setJob] = useStaleState(`medicine-job:${id}`, null);
  const [view, setView] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [holdOpen, setHoldOpen] = useState(false);
  // Before accepting: an unclear request goes back to In Transit with what is unclear.
  const [returnOpen, setReturnOpen] = useState(false);
  const [returnText, setReturnText] = useState('');
  const [holdText, setHoldText] = useState('');
  const [ringNote, setRingNote] = useState('');
  const [supply, setSupply] = useState({ ageBand: '', supplyKey: '' });
  const [savingSupply, setSavingSupply] = useState(false);
  const canAct = roleAllowed([ROLES.ADMIN, ROLES.DOCTOR, ROLES.MEDICINE_DEPARTMENT], user);

  const load = useCallback(async () => {
    try { const { data } = await api.get(`/medicine-jobs/${id}`, { skipCache: true }); setJob(data.job); setError(''); }
    catch (err) { setError(err.response?.data?.message || 'Could not load the job'); }
  }, [id]);
  useEffect(() => { load(); }, [load]);
  // Live: when anyone changes this job (the doctor's sheet edit or sign-off, a stage done), this page reloads at once.
  useLiveEvent('medicine-job:changed', (payload) => { if (!payload || payload.id === id) load(); });
  // How the sheet starts: as chosen, or (older jobs) a blank one when the sheet was made empty, else the ready template.
  const sheetStartOf = (j) => j?.sheetStart || (j?.formulation?.custom ? 'blank' : 'template');
  useEffect(() => { if (job) setSupply({ ageBand: job.ageBand, supplyKey: supplyKeyOf(job.supplyPlan, job.supplyPart), sheet: sheetStartOf(job) }); }, [job?.id, job?.ageBand, job?.supplyPlan, job?.supplyPart, job?.sheetStart]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!notice) return undefined; const t = setTimeout(() => setNotice(''), 5000); return () => clearTimeout(t); }, [notice]);
  // The request and the activity log open from one header button, in a panel from the right (request on top, activity
  // below); the stage (and its formulation sheet) has the full width of the page.
  const [side, setSide] = useState(false);
  const done = (next, message) => { setJob(next); setNotice(message); setView(null); setHoldOpen(false); setHoldText(''); };
  // The Admin changes the formulation sheet at any step (user, 2026-12-18): stays on the step being looked at.
  const sheetSaved = (next, message) => { setJob(next); setNotice(message); setError(''); };
  const act = async (path, body) => { setError(''); try { const { data } = await api.post(`/medicine-jobs/${id}/${path}`, body); done(data.job, path === 'hold' ? 'Job put on hold.' : path === 'return' ? 'Sent back to In Transit with your note.' : path === 'ring-transit' ? 'Alarm rung.' : 'Job resumed.'); } catch (err) { setError(err.response?.data?.message || 'Could not save'); } };
  // Admin/Manager revert stages; the Doctor can reopen Prescription & formulation.
  const [revertKey, setRevertKey] = useState('');
  const [revertReason, setRevertReason] = useState('');
  const runRevert = async () => {
    setError('');
    try { const { data } = await api.post(`/medicine-jobs/${id}/revert`, { stage: revertKey, reason: revertReason }); setRevertKey(''); setRevertReason(''); done(data.job, 'Stage reverted.'); }
    catch (err) { setError(err.response?.data?.message || 'Could not revert this stage'); }
  };
  const saveSupply = async () => {
    if ((job.formulation?.edited || (supply.sheet === 'blank' && job.formulation?.lines?.length)) && !window.confirm('This rebuilds this patient\'s formulation sheet and replaces the medicines, doses and quantities on it now. Continue?')) return;
    setSavingSupply(true); setError('');
    try { const { data } = await api.patch(`/medicine-jobs/${id}/supply`, supply); done(data.job, 'Age group and supply saved; formulation rebuilt.'); }
    catch (err) { setError(err.response?.data?.message || 'Could not change the supply'); }
    finally { setSavingSupply(false); }
  };

  // `view`: a stage index, or 'request' for step 0. A job not accepted yet opens on step 0 (the request).
  const showRequest = Boolean(job) && (view === 'request' || (view == null && job.currentStage === 0 && job.status === 'open'));
  const showBoxReceipt = view === 'medicine-box';
  const shown = useMemo(() => (job && !showRequest && !showBoxReceipt ? job.stages[typeof view === 'number' ? view : Math.min(job.currentStage, job.totalStages - 1)] : null), [job, view, showRequest, showBoxReceipt]);
  if (!job) return <div className="space-y-3"><button type="button" onClick={() => navigate(-1)} className="inline-flex items-center gap-1.5 text-sm font-medium text-sage"><ArrowLeft size={15} /> Back</button>{error ? <ErrorText>{error}</ErrorText> : <p className="p-6 text-center text-sm text-charcoal/55">Loading job...</p>}</div>;
  const isCurrent = shown && shown.state === 'current';
  const stageCanAct = (canAct || [ROLES.IN_TRANSIT, ROLES.ASSISTANT_DOCTOR].includes(user?.role)) && isCurrent && !job.hold && job.status !== 'released' && roleAllowed(shown.roles, user);
  const [urgLabel, urgTone] = URGENCY[job.urgency?.level] || URGENCY.normal;
  // Supply / age group belong to the formulation check, so only that stage's owner changes them.
  // Post counselling supplies the initial values; the Doctor/Admin can correct them during formulation.
  const supplyLocked = savingSupply;
  const ageLocked = savingSupply;
  // While the doctor makes the formulation (step 2), the Medicine Department's step is locked and blurred.
  const waitingForDoctor = job.currentKey === 'formula' && job.status === 'open' && user?.role === ROLES.MEDICINE_DEPARTMENT;
  // Other departments' steps are locked; treatment papers are now done here by the Medicine Department.
  const RING_FOR = { qc: { who: 'the Manager', what: 'verify the quality check' }, /* photos: { who: 'the PCC', what: 'make the treatment papers' }, */ final: { who: 'the PCC', what: 'do the final verification check' } };
  const ringFor = job.status === 'open' && !job.hold && user?.role === ROLES.MEDICINE_DEPARTMENT ? RING_FOR[job.currentKey] : null;
  const waitingForTransit = Boolean(ringFor);
  const lockedStep = (waitingForDoctor && shown?.key === 'formula') || (waitingForTransit && shown?.key === job.currentKey);
  // The Admin (the Super Admin too; not the Manager) changes the formulation sheet at any step, ready / released too.
  const canFixSheet = user?.role === ROLES.ADMIN && job.status !== 'cancelled' && Boolean(job.formulation);
  const canChangeSupply = canAct && ['accept', 'formula'].includes(job.currentKey) && job.status === 'open' && roleAllowed(job.stages.find((s) => s.key === 'formula')?.roles || [], user);

  return (
    <div className="space-y-4">
      <button type="button" onClick={() => (window.history.state?.idx > 0 ? navigate(-1) : navigate('/admin/medicine-requests'))} className="inline-flex items-center gap-1.5 text-sm font-medium text-sage hover:text-charcoal"><ArrowLeft size={15} /> Back</button>
      <header className="flex flex-wrap items-center gap-3.5 rounded-[14px] border border-[#E8DFCB] bg-white px-4 py-3.5 sm:px-[18px]">
        <span className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#E9EFE9] text-sage sm:flex"><Pill size={19} /></span>
        <div className="min-w-[240px] flex-1">
          <div className="flex flex-wrap items-center gap-2"><h1 className="font-display text-[17px] font-extrabold text-charcoal">{job.patientName}</h1>{job.poNumber && <span className="rounded-full bg-[#E9EFE9] px-2.5 py-0.5 font-mono text-[11px] font-bold text-sage">PO {job.poNumber}</span>}{(job.caseCategory || job.supplyLabel || job.ageBandLabel) && <span className="rounded-full bg-[#FBF0DC] px-2.5 py-0.5 text-[11px] font-bold text-[#7C5B2E]">{[job.caseCategory, job.supplyLabel, job.ageBandLabel].filter(Boolean).join(' · ')}</span>}<Badge tone={job.status === 'released' ? 'inactive' : job.status === 'ready' ? 'teal' : 'amber'}>{job.status === 'released' ? 'Released' : job.status === 'ready' ? 'Medicine ready' : 'In fulfilment'}</Badge>{job.hold && <Badge tone="danger">On hold</Badge>}</div>
          <p className="mt-0.5 text-[12.5px] text-charcoal/65">{job.patientCode} · Phase {job.phase} · {job.supplyLabel || 'supply not set'} · {job.ageBandLabel || 'age group not set'} · requested {dateTime(job.requestedAt)}{job.requestedByName ? ` by ${job.requestedByName}` : ''}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {job.readyByDate && <span className={`rounded-full px-3 py-1.5 text-xs font-bold ${urgTone}`}>{urgLabel} · ready by {day(job.readyByDate)}</span>}
          {job.delay && <DelayChips delay={job.delay} show={['medicine', 'transit', 'dispatch']} />}
          <div className="w-40" title={`${job.progress}% done`}><p className="text-right text-[11px] text-charcoal/60">Stage {Math.min(job.currentStage + 1, job.totalStages)} of {job.totalStages} · <b className="text-charcoal">{job.progress}%</b></p><div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[#EFE3CF]"><div className="h-full rounded-full bg-sage transition-all" style={{ width: `${job.progress}%` }} /></div></div>
          <Button size="sm" variant="outline" aria-haspopup="dialog" onClick={() => setSide(true)}><FileText size={14} />Request &amp; activity{job.events?.length > 0 && <span className="rounded-full bg-[#E9EFE9] px-1.5 text-[10px] font-bold text-sage">{job.events.length}</span>}</Button>
          {job.purchaseOrderId && <Link to={`/admin/purchase-orders/${job.purchaseOrderId}`}><Button size="sm" variant="outline"><ExternalLink size={14} />PO</Button></Link>}
          {canAct && job.status === 'open' && job.currentStage === 0 && !job.returned && !job.hold && <Button size="sm" variant="outline" onClick={() => { setReturnOpen((v) => !v); setHoldOpen(false); }}><RotateCcw size={14} />Send back to In Transit</Button>}
          {canAct && job.status !== 'released' && !job.hold && <Button size="sm" variant="outline" onClick={() => setHoldOpen((v) => !v)}><PauseCircle size={14} />Hold</Button>}
        </div>
      </header>
      {job.delay && (job.delay.medicine?.daysLate > 0 || job.delay.transit?.daysLate > 0 || job.delay.dispatch?.daysLate > 0 || job.status === 'released') && (
        <details className="rounded-[14px] border border-[#E8DFCB] bg-white px-4 py-2.5" open={[job.delay.medicine, job.delay.transit, job.delay.dispatch].some((s) => s?.daysLate > 0)}>
          <summary className="cursor-pointer text-sm font-bold text-charcoal">Delays · expected vs actual</summary>
          <DelayTable delay={job.delay} className="mt-2" />
        </details>
      )}
      {job.oldFlow && job.status !== 'released' && <p className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900"><b>Old request</b> (made before the fulfilment timeline, no PO): the Admin and the Doctor can fill every step to move it on, with the Medicine Department.{!job.ageBand || !job.supplyPlan ? ' Set its age group and supply at step 2 first.' : ''}</p>}
      <ErrorText>{error}</ErrorText>
      {notice && <p className="flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800"><CheckCircle2 size={15} />{notice}</p>}
      {returnOpen && <div className="flex flex-wrap gap-2 rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] p-3"><input className={`${poInput} flex-1`} placeholder="What is unclear in the request? (e.g. supply 6 months or 1+5? age group?)" value={returnText} onChange={(e) => setReturnText(e.target.value)} /><Button size="sm" disabled={returnText.trim().length < 3} onClick={async () => { await act('return', { reason: returnText }); setReturnOpen(false); setReturnText(''); }}><RotateCcw size={14} />Send back</Button></div>}
      {job.returned && <div className="rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] p-3 text-sm text-[#7F1D1D]"><b>Sent back to In Transit:</b> {job.returned.reason} <span className="text-[#7F1D1D]/60">({job.returned.byName}, {dateTime(job.returned.at)})</span><p className="mt-1 text-xs">Waiting for In Transit to correct the request. It can be accepted once they send it again.</p></div>}
      {!job.returned && job.returns?.length > 0 && job.currentStage === 0 && (() => { const r = job.returns[job.returns.length - 1]; return <div className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900"><b>Corrected by In Transit</b>{r.resentByName ? ` (${r.resentByName}, ${dateTime(r.resentAt)})` : ''} · you had asked: {r.reason}</div>; })()}
      {holdOpen && <div className="flex flex-wrap gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3"><input className={`${poInput} flex-1`} placeholder="Reason for the hold (e.g. dose unclear, leak)" value={holdText} onChange={(e) => setHoldText(e.target.value)} /><Button size="sm" disabled={!holdText.trim()} onClick={() => act('hold', { reason: holdText })}>Put on hold</Button></div>}
      {/* An inactive patient is closed: the job stays as a record, and no step can be done until the patient is reactivated. */}
      {job.patientInactive && <div className="rounded-xl border border-cardline bg-[#F3EEE2] p-3 text-sm"><b>Patient inactive:</b> this job is closed and out of every queue. Reactivate the patient to continue it.</div>}
      {job.hold && <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#8C3B2E]/30 bg-[#8C3B2E]/5 p-3 text-sm"><span><b className="text-[#8C3B2E]">On hold:</b> {job.hold.reason} <span className="text-charcoal/50">({job.hold.byName}, {dateTime(job.hold.at)})</span></span>{canAct && <div className="flex gap-2"><input className={`${poInput} w-64`} placeholder="Corrective action taken" value={holdText} onChange={(e) => setHoldText(e.target.value)} /><Button size="sm" disabled={!holdText.trim()} onClick={() => act('resume', { note: holdText })}><PlayCircle size={14} />Resume</Button></div>}</div>}
      {job.formulation?.pending?.length > 0 && <div className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900"><b>Points the doctor still has to confirm:</b> {job.formulation.pending.join(' ')}</div>}

      <div className="grid items-start gap-3.5 lg:grid-cols-[260px_minmax(0,1fr)] 2xl:grid-cols-[270px_minmax(0,1fr)]">
        <nav className="flex gap-1 overflow-x-auto rounded-[14px] border border-[#E8DFCB] bg-white p-2 lg:sticky lg:top-4 lg:flex-col lg:self-start" aria-label="Stages">
          <button type="button" onClick={() => setView('request')} aria-current={showRequest ? 'step' : undefined} className={`grid shrink-0 grid-cols-[24px_minmax(0,1fr)] items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left text-[12.5px] transition lg:w-full ${showRequest ? 'bg-[#F3F6F2] ring-1 ring-sage/40' : 'hover:bg-[#FBF7ED]'}`}>
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#2F8F5B] text-[10px] font-extrabold text-white"><Check size={12} /></span>
            <span className="min-w-0"><span className="block truncate font-semibold text-charcoal">Request received</span><span className="block truncate text-[11px] text-charcoal/60">{[job.request?.requestedByName || job.requestedByName, dateTime(job.request?.requestedAt || job.requestedAt)].filter(Boolean).join(' · ')}</span></span>
          </button>
          {job.stages.map((s, i) => {
            const mine = s.state === 'current' && roleAllowed(s.roles, user);
            return (
              <div key={s.key} className="shrink-0 lg:w-full">
              <button type="button" onClick={() => setView(i)} aria-current={shown?.key === s.key ? 'step' : undefined} className={`grid w-full shrink-0 grid-cols-[24px_minmax(0,1fr)] items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left text-[12.5px] transition lg:w-full ${s.state === 'current' ? 'bg-[#FFF1E6] ring-1 ring-[#FDBA74]' : 'hover:bg-[#FBF7ED]'} ${shown?.key === s.key && s.state !== 'current' ? 'bg-[#F3F6F2] ring-1 ring-sage/40' : ''}`}>
                <span className={`flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-extrabold ${s.state === 'done' ? 'bg-[#2F8F5B] text-white' : s.state === 'current' ? 'bg-[#F97316] text-white' : 'border-[1.5px] border-[#D9CFBA] text-[#B4AA95]'}`}>{s.state === 'done' ? <Check size={12} /> : s.n}</span>
                <span className="min-w-0"><span className={`block truncate ${s.state === 'todo' ? 'text-[#8a9094]' : s.state === 'current' ? 'font-extrabold text-charcoal' : 'font-semibold text-charcoal'}`}>{s.label}</span><span className={`block truncate text-[11px] ${mine ? 'font-bold text-[#C2410C]' : s.state === 'todo' ? 'text-[#b4b9bc]' : 'text-charcoal/60'}`}>{s.state === 'done' ? `${s.doneByName} · ${dateTime(s.doneAt)}` : mine ? `Your stage · ${s.roles.map((r) => ROLE_LABELS[r]).join(' / ')}` : s.roles.map((r) => ROLE_LABELS[r]).join(' / ')}</span></span>
              </button>
              {s.key === 'final' && <button type="button" onClick={() => setView('medicine-box')} aria-current={showBoxReceipt ? 'step' : undefined} className={`grid w-full grid-cols-[24px_minmax(0,1fr)] items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left text-[12.5px] ${showBoxReceipt ? 'bg-[#F3F6F2] ring-1 ring-sage/40' : 'hover:bg-[#FBF7ED]'}`}>
                <span className={`flex h-6 w-6 items-center justify-center rounded-full ${job.boxReceipt?.status === 'received' ? 'bg-[#2F8F5B] text-white' : 'border-[1.5px] border-[#D9CFBA] text-[#B4AA95]'}`}>{job.boxReceipt?.status === 'received' ? <Check size={12} /> : <Clock3 size={12} />}</span>
                <span><span className={`block ${job.boxReceipt ? 'font-semibold text-charcoal' : 'text-[#8a9094]'}`}>Receive medicine box</span><span className={`block text-[11px] ${job.boxReceipt ? 'text-charcoal/60' : 'text-[#b4b9bc]'}`}>{job.boxReceipt?.status === 'received' ? `${job.boxReceipt.receivedByName} · ${formatBoxReceiptTime(job.boxReceipt.receivedAt)}` : job.boxReceipt ? 'Request pending with assigned final-check PCC' : 'Not requested'}</span></span>
              </button>}
              </div>
            );
          })}
        </nav>
        <main className="relative min-w-0 space-y-3.5">
          {waitingForDoctor && (
            <div className="sticky top-3 z-10 flex items-center gap-2 rounded-xl border-2 border-[#FDBA74] bg-[#FFF7ED] px-4 py-3 text-sm font-bold text-[#C2410C] shadow-sm">
              <Clock3 size={17} />Please contact or remind doctor sir to create formulation
              <span className="font-normal text-charcoal/70">· {job.patientName}'s formulation is with the doctor (step 2). Step 3 opens for you as soon as the doctor sends it.</span>
            </div>
          )}
          {waitingForTransit && shown?.key === job.currentKey && (
            <div className="absolute inset-x-0 top-24 z-20 mx-auto flex max-w-md flex-col items-center gap-2 rounded-2xl border-2 border-[#FDBA74] bg-white/95 px-5 py-6 text-center shadow-lg">
              <Clock3 size={26} className="text-[#C2410C]" />
              <p className="text-base font-extrabold text-[#C2410C]">Waiting for {ringFor.who} to {ringFor.what}</p>
              <p className="text-sm text-charcoal/70">Step {shown.n} is done by {ringFor.who}. Ring their alarm to call them now.</p>
              {job.transitAlarm?.stageKey === job.currentKey && <p className="text-xs text-charcoal/60">Last rung {dateTime(job.transitAlarm.at)} by {job.transitAlarm.byName}{job.transitAlarm.note ? ` · "${job.transitAlarm.note}"` : ''}</p>}
              <input className={`${poInput} mt-1`} placeholder={`Message for ${ringFor.who} (optional)`} value={ringNote} onChange={(e) => setRingNote(e.target.value)} />
              <Button className="bg-[#DC2626] hover:bg-[#B91C1C]" onClick={async () => { await act('ring-transit', { note: ringNote }); setRingNote(''); }}><BellRing size={15} />Ring alarm to {ringFor.who}</Button>
            </div>
          )}
          {waitingForDoctor && shown?.key === 'formula' && (
            <div className="absolute inset-x-0 top-24 z-20 mx-auto flex max-w-md flex-col items-center gap-2 rounded-2xl border-2 border-[#FDBA74] bg-white/95 px-5 py-6 text-center shadow-lg">
              <Clock3 size={26} className="text-[#C2410C]" />
              <p className="text-base font-extrabold text-[#C2410C]">Please contact or remind doctor sir to create formulation</p>
              <p className="text-sm text-charcoal/70">This step is the doctor's. You get the formulation in step 3 once the doctor sends it.</p>
            </div>
          )}
          <div className={lockedStep ? 'pointer-events-none select-none space-y-3.5 opacity-70 blur-[3px]' : 'space-y-3.5'} aria-hidden={lockedStep || undefined}>
          {showRequest && <><RequestStep job={job} onNext={() => setView(0)} /><ChatQueries jobId={job.id} compact /></>}
          {showBoxReceipt && <Section title="Receive medicine box" icon={PackageCheck}><MedicineBoxReceipt job={job} onSaved={setJob} /></Section>}
          {shown && (
            <Section tone={stageCanAct ? 'action' : undefined} title={`${shown.n} · ${shown.label}`} icon={shown.state === 'done' ? CheckCircle2 : shown.state === 'current' ? ShieldCheck : Clock3} action={<span className="text-xs text-charcoal/50">{shown.hi} · {shown.sop}</span>}>
              <p className="mb-3 text-sm text-charcoal/70">{shown.purpose}</p>
              {/* The Admin changes the sheet from any later step too; it is the same sheet every step works from. */}
              {canFixSheet && !['formula', 'review'].includes(shown.key) && job.stages.indexOf(shown) > job.stages.findIndex((st) => st.key === 'formula') && (
                <details className="mb-3 rounded-lg border border-amber-200 bg-amber-50/50 px-3 py-2">
                  <summary className="cursor-pointer text-sm font-bold text-charcoal">Formulation sheet · the Admin can change it here</summary>
                  <p className="mt-1 text-xs text-charcoal/65">{(job.consumption || []).some((c) => c.txId) ? 'Stock is already drawn: saving draws the extra stock or gives back what is no longer needed (ledger: Admin correction).' : 'Stock is not drawn yet: preparation draws from the changed sheet.'} Steps already done stay done and show the change.</p>
                  <div className="mt-2 overflow-x-auto"><FormulationSheet showSelectedGhrits remarks={doctorRemarksOf(job)} f={job.formulation} patientName={job.patientName} patientCode={job.patientCode} canEdit jobId={job.id} stockOptions={job.stockOptions || []} onSaved={sheetSaved} onError={setError} /></div>
                </details>
              )}
              {shown.state === 'done' ? (
                <div className="space-y-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold">Completed by {shown.doneByName} ({ROLE_LABELS[shown.doneByRole] || shown.doneByRole}) · {dateTime(shown.doneAt)}</p>
                    {(isAdminLike(user) || (user?.role === ROLES.DOCTOR && shown.key === 'formula')) && job.status !== 'cancelled' && (revertKey === shown.key
                      ? <span className="flex flex-wrap items-center gap-2"><input className={`${poInput} w-64`} placeholder="Why is this reverted?" value={revertReason} onChange={(e) => setRevertReason(e.target.value)} /><Button size="sm" disabled={!revertReason.trim()} onClick={runRevert}><RotateCcw size={13} />Revert to this stage</Button><Button size="sm" variant="outline" onClick={() => setRevertKey('')}>Cancel</Button></span>
                      : <button type="button" className="inline-flex items-center gap-1 text-xs font-semibold text-[#8C3B2E] hover:underline" title="Undo this stage and every stage after it" onClick={() => { setRevertKey(shown.key); setRevertReason(''); }}><RotateCcw size={12} />Revert</button>)}
                  </div>
                  <DoneList stage={shown} job={job} />
                  <SheetChangesAfter job={job} stage={shown} />
                  {['review', 'formula'].includes(shown.key) && <FormulationSheet showSelectedGhrits remarks={doctorRemarksOf(job)} f={job.formulation} patientName={job.patientName} patientCode={job.patientCode} canEdit={canFixSheet} jobId={job.id} stockOptions={job.stockOptions || []} onSaved={sheetSaved} onError={setError} />}
                  {shown.key === 'formula' && <TreatmentScopeCard job={job} done />}
                  {shown.key === 'stock' && (
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-800">{shown.snapshot?.stockTable ? 'Stock as matched at completion' : 'Stock now (the table at completion was not saved for this older job)'}</p>
                      <StockTable rows={shown.snapshot?.stockTable || job.stockTable} />
                    </div>
                  )}
                  {shown.key === 'prepare' && <ul className="font-mono text-xs">{job.consumption.map((c) => <li key={c.key || c.code}>{c.outside ? <>{c.name}: {num(c.actual)} {c.unit} made without Stocks (sheet {num(c.planned)})</> : <>{c.code}{c.key ? ` (${c.name})` : ''}: {num(c.actual)} {c.unit} drawn (sheet {num(c.planned)}{c.sheetUnit && c.sheetUnit !== c.unit ? ` ${c.sheetUnit}` : ''})</>}</li>)}</ul>}
                  {shown.key === 'fill' && <div className="grid items-start gap-3 sm:grid-cols-2 xl:grid-cols-3">{job.chits.map((c) => <ChitCard key={c.key} chit={c} patientName={job.patientName} checked disabled onToggle={() => {}} />)}</div>}
                  {shown.key === 'photos' && <DosePapersView job={job} />}
                  {shown.key === 'final' && <VerifySteps job={job} />}
                </div>
              ) : shown.state === 'todo' ? (
                <p className="flex items-center gap-2 text-sm text-charcoal/55"><Lock size={14} />Opens after "{job.stages[job.currentStage]?.label}". Done by {shown.roles.map((r) => ROLE_LABELS[r]).join(' / ')}.</p>
              ) : (
                <>
                  {/* The patient's whole file (Records Room): in step 0, and again next to the formulation check. */}
                  {['formula', 'review'].includes(shown.key) ? <PatientFile documents={job.patientDocuments || []} className="mb-4" /> : <button type="button" onClick={() => setView('request')} className="mb-3 inline-flex items-center gap-1 text-xs font-semibold text-sage hover:underline"><FileText size={13} />Request details & patient file (step 0)</button>}
                  {shown.key === 'formula' && canChangeSupply && (
                    <div className="mb-4 rounded-lg border border-cardline bg-offwhite-200/60 p-3">
                      <p className="mb-2 text-xs font-bold uppercase tracking-wide text-charcoal/50">Age group &amp; supply (choose as per the prescription)</p>
                      <div className="flex flex-wrap gap-1.5">{AGE_BANDS.map((b) => <Chip key={b.value} active={supply.ageBand === b.value} disabled={ageLocked && supply.ageBand !== b.value} onClick={() => !ageLocked && setSupply((s) => ({ ...s, ageBand: b.value }))}>{b.label}</Chip>)}</div>
                      <div className="mt-2"><SupplyChips value={supply.supplyKey} onChange={(key) => setSupply((s) => ({ ...s, supplyKey: key }))} locked={supplyLocked} /></div>
                      <p className="mb-1.5 mt-3 text-xs font-bold uppercase tracking-wide text-charcoal/50">Formulation sheet</p>
                      <div className="flex flex-wrap gap-1.5">
                        <Chip active={supply.sheet === 'template'} title="The Formulation Master's ready sheet for this age group and supply, to correct for this patient" onClick={() => setSupply((s) => ({ ...s, sheet: 'template' }))}>Development sheet (ready template)</Chip>
                        <Chip active={supply.sheet === 'blank'} title="An empty sheet: every medicine is added for this patient" onClick={() => setSupply((s) => ({ ...s, sheet: 'blank' }))}>New sheet (blank)</Chip>
                      </div>
                      <p className="mt-1.5 text-xs text-charcoal/60">{supply.sheet === 'blank' ? 'Starts empty: add every medicine for this patient with "Create formulation" / "Add medicine".' : supply.ageBand === '0-3' ? 'There is no Formulation Master for 0-3 years: the sheet starts from the 3-4 years master. Check every medicine and dose.' : 'Starts from the Formulation Master for this age group and supply (scaled to the days of a custom supply). Remove, add or correct medicines as needed.'}</p>
                      <p className="mt-2 text-xs text-charcoal/60">Doctor/Admin can correct the age group, supply and sheet before sending the formulation. Saving rebuilds the sheet for the new selection.</p>
                      {(supply.ageBand !== job.ageBand || supply.supplyKey !== supplyKeyOf(job.supplyPlan, job.supplyPart) || supply.sheet !== sheetStartOf(job)) && <Button size="sm" className="mt-2" disabled={savingSupply} onClick={saveSupply}>{savingSupply ? 'Saving...' : 'Save & build the sheet'}</Button>}
                    </div>
                  )}
                  {shown.key !== 'release' && !stageCanAct && !job.hold && job.status !== 'released' && <p className="mb-3 flex items-center gap-2 rounded-lg bg-offwhite-200 px-3 py-2 text-sm font-semibold text-charcoal/70"><Lock size={14} />View only: this stage is filled by {shown.roles.map((r) => ROLE_LABELS[r]).join(' / ')}.</p>}
                  {shown.key !== 'release' && <StageWork key={shown.key} job={job} stage={shown} canAct={stageCanAct} onDone={done} onError={setError} />}
                </>
              )}
              {shown.key === 'final' && <DoctorVerificationCheck key={job.id} job={job} />}
              {shown.key === 'release' && <MedicineReleaseFlow key={job.id} job={job} onSaved={setJob} />}
            </Section>
          )}
          </div>
        </main>
      </div>
      <Drawer slide open={side} onClose={() => setSide(false)} title={`Request & activity · ${job.patientName}`} widthClass="max-w-md">
        <section aria-label="Request">
          <h3 className="mb-2 flex items-center gap-2 font-display text-sm font-bold text-charcoal"><FileText size={15} className="text-sage" />Request</h3>
            <dl className="grid grid-cols-[104px_minmax(0,1fr)] gap-x-2.5 gap-y-2 text-sm">
              <dt className="text-charcoal/60">Category</dt><dd className="min-w-0 break-words font-medium text-charcoal">{job.caseCategory || '-'}</dd>
              {job.medicines && <><dt className="text-charcoal/60">Medicines</dt><dd className="min-w-0 break-words font-medium text-charcoal">{job.medicines}</dd></>}
              <dt className="text-charcoal/60">Notes</dt><dd className="min-w-0 break-words font-medium text-charcoal">{job.requestNotes || '-'}</dd>
              <dt className="text-charcoal/60">Requested</dt><dd className="min-w-0 break-words font-medium text-charcoal">{dateTime(job.requestedAt)} {job.requestedByName && `by ${job.requestedByName}`}</dd>
              <dt className="text-charcoal/60">Ready by</dt><dd className="min-w-0 break-words font-medium text-charcoal">{day(job.readyByDate) || 'not set'}</dd>
            </dl>
            {job.formulation?.pending?.length > 0 && <p className="mt-3 rounded-lg bg-[#FBF0DC] px-2.5 py-1.5 text-xs text-[#7C5B2E]">{job.formulation.pending.length} point(s) pending with the doctor</p>}
        </section>
        <section aria-label="Activity" className="mt-5 border-t border-cardline pt-4">
          <h3 className="mb-2 flex items-center gap-2 font-display text-sm font-bold text-charcoal"><Clock3 size={15} className="text-sage" />Activity{job.events?.length > 0 && <span className="rounded-full bg-[#E9EFE9] px-1.5 text-[10px] font-bold text-sage">{job.events.length}</span>}</h3>
          {!(job.events?.length > 0) && <p className="text-sm text-charcoal/55">No activity yet.</p>}
          <ol className="space-y-3">{(job.events || []).map((e, i) => <li key={i} className="border-b border-dashed border-cardline pb-3 text-sm last:border-b-0"><span className="block text-xs text-charcoal/55">{dateTime(e.at)} · {e.byName}</span><b className="font-semibold text-charcoal">{e.action}</b>{e.details ? <span className="break-words text-charcoal/70"> - {e.details}</span> : ''}</li>)}</ol>
        </section>
      </Drawer>
      {!canAct && <p className="flex items-center gap-2 text-xs text-charcoal/50"><AlertTriangle size={13} />Read-only view: the Medicine Department and the doctor complete these stages.</p>}
    </div>
  );
}
