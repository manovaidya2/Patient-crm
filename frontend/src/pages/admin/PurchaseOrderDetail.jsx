import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import useStaleState from '../../hooks/useStaleState.js';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeft, Check, CheckCircle2, ClipboardList, Clock3, ExternalLink, FileText, IndianRupee, Layers,
  MessageCircle, PauseCircle, Pencil, Phone, PhoneCall, Pill, PlayCircle, Plus, RotateCcw, Send, ShieldCheck, Stethoscope, Trash2, Truck, UserRound, X,
} from 'lucide-react';
import api from '../../api/axios.js';
import { markPoDeleted } from '../../utils/deletedPos.js';
import UtrRows, { emptyUtrRow, isMultiUtr, utrTotal, utrEntriesPayload } from '../../components/payments/UtrRows.jsx';
import Button from '../../components/ui/Button.jsx';
import Badge from '../../components/ui/Badge.jsx';
import Modal from '../../components/ui/Modal.jsx';
import { CompactAttachments } from '../../components/ui/Attachments.jsx';
import { PoPipelineBoxes, PoStepStrip, PoTimeline, medicineTrack, poDateTime } from '../../components/purchaseOrders/PoPipeline.jsx';
import useLiveEvent from '../../api/useLiveEvent.js';
import CreatePurchaseOrderModal, { Chip, FieldLabel, poInput } from '../../components/purchaseOrders/CreatePurchaseOrderModal.jsx';
import SplitRows, { emptySplitRows, splitTotal, splitsPayload, splitHasOnline } from '../../components/payments/SplitRows.jsx';
import CardChargeField, { CARD_MODE, isOnlineLike, cardAmountOf, cardChargeToSend, cardChargeLabel } from '../../components/payments/CardChargeField.jsx';
import ProofPicker from '../../components/ui/ProofPicker.jsx';
import { ActionForm, AssignPccForm, CALL, FORMS, MODE, formKeyFor, sendAction } from '../../components/transit/TransitActions.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { DelayTable, FixedNote } from '../../components/medicine/MedicineDelay.jsx';
import PatientFile from '../../components/medicine/PatientFile.jsx';
import MedicineBoxReceipt from '../../components/medicine/MedicineBoxReceipt.jsx';
import MedicineReleaseFlow from '../../components/medicine/MedicineReleaseFlow.jsx';
import { DosePapersView } from '../../components/medicine/DosePapers.jsx';
import ChatQueries from '../../components/teamChat/ChatQueries.jsx';
import { ROLES, isAdminLike, roleAllowed } from '../../constants/roles.js';
import { CASE_CATEGORIES } from '../../constants/patientCategories.js';
import { AGE_BANDS, PO_STATUS, ageBandFor, ageBandLabel, supplyKeyOf } from '../../constants/supplyPlans.js';
import SupplyChips from '../../components/medicine/SupplyChips.jsx';
// Loaded only when the PO created step is opened (it pulls in the whole post-counselling form).
const PoPostCounselling = lazy(() => import('./PoPostCounselling.jsx'));

const money = (value) => `Rs ${Number(value || 0).toLocaleString('en-IN')}`;
const day = (value) => (value ? new Date(value).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '');
const inputDay = (value) => (value ? new Date(value).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) : '');
const VERIFY_ROLES = [ROLES.ADMIN, ROLES.MANAGER, ROLES.DOCTOR, ROLES.IN_TRANSIT];
const CREATE_ROLES = [ROLES.ADMIN, ROLES.MANAGER, ROLES.DOCTOR, ROLES.POST_COUNSELOR, ROLES.IN_TRANSIT];
const TRANSIT_ROLES = [ROLES.ADMIN, ROLES.MANAGER, ROLES.IN_TRANSIT];
// The quality check (fulfilment step 8) is the Manager's (and the admin's), not In Transit's.
const QC_ROLES = [ROLES.ADMIN, ROLES.MANAGER];
const MED_STATUS = { requested: 'Waiting for Medicine Dept', in_process: 'Being prepared', made: 'Medicine ready', sent_to_courier: 'Released', cancelled: 'Cancelled' };
// Transit steps that belong to handover / treatment start (order and medicine steps live on the PO itself).
const HANDOVER_ACTIONS = ['finish_calls', 'schedule_delivery', 'dispatch', 'confirm_received', 'assign_pcc', 'confirm_mode', 'schedule_visit', 'schedule_dispatch', 'start_treatment', 'log_call'];
const PCC_FORMS = ['assign_pcc', 'start_treatment'];

const Section = ({ title, icon: Icon, action, children, className = '' }) => (
  <section className={`rounded-[14px] border border-[#E8DFCB] bg-white p-4 sm:p-[18px] ${className}`}>
    <div className="mb-3 flex items-center justify-between gap-2"><h3 className="flex items-center gap-2 font-display text-[13.5px] font-bold text-charcoal">{Icon && <Icon size={16} className="text-sage" />}{title}</h3>{action}</div>
    {children}
  </section>
);
const Row = ({ label, value }) => (value === '' || value == null ? null : <div className="flex justify-between gap-3 py-0.5 text-sm"><span className="text-charcoal/55">{label}</span><span className="min-w-0 break-words text-right font-medium text-charcoal">{value}</span></div>);
const ErrorText = ({ children }) => (children ? <p className="rounded-lg bg-[#8C3B2E]/8 px-3 py-2 text-sm text-[#8C3B2E]">{children}</p> : null);

// Step 2 "Doctor verifies exception payment", done right here by the Doctor or the Admin (also on the Exception Payment page).
function ExceptionApprove({ po, onApproved }) {
  const [confirmed, setConfirmed] = useState(false);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pay = po.poPayment || {};
  const rupees = (v) => `Rs ${Number(v || 0).toLocaleString('en-IN')}`;
  const approve = async () => {
    setBusy(true); setError('');
    try { const { data } = await api.post(`/purchase-orders/${po.id}/exception-payment/approve`, { confirmed, notes }); onApproved(data.purchaseOrder); }
    catch (err) { setError(err.response?.data?.message || 'Could not approve this payment exception'); }
    finally { setBusy(false); }
  };
  return (
    <div className="space-y-2.5 text-sm">
      <p className="text-charcoal/75">PO value {rupees(po.amount)} · verified paid {rupees(pay.amountPaid)} · balance {rupees(pay.remaining)}{pay.pendingCount ? ` · ${pay.pendingCount} payment(s) pending verification` : ''}</p>
      {po.exceptionPayment?.reason && <p className="rounded-lg bg-[#FBF7ED] px-3 py-2">Exception reason: {po.exceptionPayment.reason}</p>}
      <p className="text-xs text-charcoal/60">Approving sends the PO on to "Verify PO details" and "Verify payment", even without a payment yet. The medicine is released / handed over after a payment as usual - unless the patient is tagged <b>Known person</b> (payment waived).</p>
      <label className="block text-xs font-semibold text-charcoal/70">Notes (optional)<textarea className={`${poInput} mt-1`} rows={2} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
      <label className="flex items-start gap-2"><input type="checkbox" className="mt-1 h-4 w-4 accent-sage" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />I reviewed this payment exception and approve sending the PO on.</label>
      {!confirmed && <p className="text-xs font-semibold text-[#9A3412]">Tick the box above to approve.</p>}
      <ErrorText>{error}</ErrorText>
      <Button disabled={busy || !confirmed} onClick={approve}><ShieldCheck size={15} />{busy ? 'Approving...' : 'Approve exception & send on'}</Button>
    </div>
  );
}
const smallLink = 'inline-flex items-center gap-1 text-xs font-semibold text-sage hover:underline';

// What each timeline step shows on the right: what is filled at that step, or where its status is seen.
const STEP_SECTIONS = {
  created: ['patient', 'po'],
  exception: ['patient', 'po', 'payments'],
  details: ['patient', 'po'],
  payment: ['payments'],
  requested: ['medicine'],
  accepted: ['medicine', 'job'],
  ready: ['final', 'medicine', 'job'],
  calls: ['handover'],
  scheduled: ['handover'],
  fullpay: ['payments'],
  release_request: ['release'],
  released: ['job'],
  handover: ['handover'],
  received: ['handover'],
  pcc: ['handover'],
  explained: ['handover'],
  started: ['handover'],
};
const STEP_STATE = {
  done: ['Done', 'bg-emerald-100 text-emerald-800'],
  current: ['Now', 'bg-[#FFF1E6] text-[#C2410C]'],
  failed: ['Stopped', 'bg-[#FDE2E1] text-[#9F1D1D]'],
  todo: ['Not reached yet', 'bg-[#F3EEE2] text-charcoal/60'],
};

// In Transit's checklist for a verification step ('details' or 'payment'), as [key, label] lines.
const verifyChecklist = (po, step) => (step === 'details'
  ? [['paper', `PO paper checked (${po.paperImages.length ? `${po.paperImages.length} image(s)` : 'no image attached'}) and matches the form below`], ['patient', 'Patient name, ID and contact numbers are correct'], ['order', `Phase ${po.phase}, medicine supply (${po.supplyLabel || 'not selected'}) and PO value ${money(po.amount)} are correct`]]
  : [['proof', po.linkedPayment.count ? `Payment proof matched: ${money(po.linkedPayment.pendingAmount || po.linkedPayment.verifiedAmount)} ${po.linkedPayment.pendingAmount ? 'pending ' : ''}on this PO (UTR / screenshot / cash receiver)` : 'There is no payment on this PO - confirmed']]);

// What was done in a finished step: the lines ticked and the actions taken, each shown in green.
function doneItems(step, po) {
  const med = po.medicine;
  const line = (...bits) => bits.filter(Boolean).join(' · ');
  const events = (actions) => (po.events || []).filter((e) => actions.includes(e.action)).map((e) => ({ text: e.action, sub: line(e.details, e.byName && `by ${e.byName}`, poDateTime(e.at)) }));
  // The lines as they were ticked. A PO verified before they were saved shows its checklist: verifying needs every line ticked.
  const ticked = (checks, key) => (checks?.length ? checks : verifyChecklist(po, key).map(([, label]) => label)).map((text) => ({ text }));
  let items = [];
  if (step.key === 'created') {
    items = [
      ...events(['PO created']),
      { text: `PO value ${money(po.amount)}`, sub: line(`Phase ${po.phase}`, po.supplyLabel, ageBandLabel(po.ageBand)) },
      po.paperImages?.length ? { text: `PO paper attached (${po.paperImages.length} image${po.paperImages.length === 1 ? '' : 's'})` } : null,
      po.medicineReadyDate ? { text: `Medicine expected by ${day(po.medicineReadyDate)}`, sub: 'Fixed by post counselling' } : null,
    ];
  } else if (step.key === 'details') {
    items = po.status === 'rejected' ? events(['PO rejected']) : [...ticked(po.detailsChecks, 'details'), po.approvalStatus === 'approved' ? { text: 'Patient approved' } : null, ...events(['PO details verify'])];
  } else if (step.key === 'payment') {
    items = [
      ...ticked(po.paymentChecks, 'payment'),
      ...po.payments.filter((p) => p.status === 'approved').map((p) => ({ text: `${money(p.amount)} verified`, sub: line(p.mode === 'split' ? p.modeLabel : p.mode === 'cash' ? `Cash${p.receivedBy ? ` - ${p.receivedBy}` : ''}` : `${p.paidByCard ? 'Card' : 'Online'}${p.utr ? ` - ${p.paidByCard ? 'Ref' : 'UTR'} ${p.utr}` : ''}`, cardChargeLabel(p), p.bank, day(p.date), p.approvedByName && `verified by ${p.approvedByName}`) })),
      ...events(['Payment verified']),
    ];
  } else if (step.key === 'requested' && med) {
    // Each value with where it came from: post counselling, the PO, or the person who sent the request.
    const sentBy = med.requestedByName ? `Chosen by ${med.requestedByName} when sending the request` : 'Chosen when sending the request';
    const onPo = `Set on the PO${po.createdByName ? ` by ${po.createdByName}` : ''}`;
    items = [
      { text: 'Medicine request sent to Medicine Department', sub: line(med.requestedByName && `by ${med.requestedByName}`, poDateTime(med.requestedAt)) },
      med.caseCategory ? { text: `Category: ${med.caseCategory}`, sub: med.caseCategory === po.patientCaseCategory ? `The patient's category from the Sales sheet · sent by ${med.requestedByName || 'In Transit'}` : sentBy } : null,
      { text: `Supply: ${po.supplyLabel || '-'}`, sub: po.fixedPlan?.supplyLocked ? onPo : sentBy },
      ageBandLabel(po.ageBand) ? { text: `Age group: ${ageBandLabel(po.ageBand)}`, sub: line(po.fixedPlan?.ageBandLocked ? onPo : sentBy, po.patientAge && `patient age ${po.patientAge}`) } : null,
      med.readyByDate ? {
        text: `Ready by: ${day(med.readyByDate)}`,
        sub: po.fixedPlan?.readyDate
          ? `Fixed by post counselling on the PO paper${po.createdByName ? ` (PO by ${po.createdByName})` : ''} · Medicine Department cannot change it`
          : line(`Filled by ${med.readyBySetByName || med.requestedByName || 'In Transit'}`, poDateTime(med.readyBySetAt || med.requestedAt), 'Medicine Department cannot change it'),
      } : null,
      med.medicines ? { text: `Medicines: ${med.medicines}` } : null,
      med.notes ? { text: `Notes: ${med.notes}`, sub: med.requestedByName && `by ${med.requestedByName}` } : null,
      // Every correction made before Medicine Department accepted it: what changed, by whom, when.
      ...(po.events || []).filter((e) => e.action === 'Medicine request edited').reverse().map((e) => ({ text: `Edited: ${e.details}`, sub: line(e.byName && `by ${e.byName}`, poDateTime(e.at)) })),
    ];
  } else if (step.jobStage) {
    // A fulfilment stage of the medicine job: what Medicine Department ticked and filled.
    items = [
      ...(step.jobStage.done || []).map((text) => ({ text })),
      { text: `Done by ${step.jobStage.doneByName || 'Medicine Department'}`, sub: poDateTime(step.jobStage.doneAt) },
      step.key === 'ready' && med?.medicineImages?.length ? { text: `${med.medicineImages.length} medicine photo${med.medicineImages.length === 1 ? '' : 's'} added` } : null,
    ];
  } else if (po.handover && ['calls', 'scheduled', 'pcc', 'fullpay', 'handover', 'received', 'explained', 'started'].includes(step.key)) {
    items = handoverItems(step, po, line);
  } else if (step.key === 'ready' && med?.medicineImages?.length) {
    items = [{ text: 'Medicine ready', sub: line(step.by && `by ${step.by}`, poDateTime(step.at)) }, { text: `${med.medicineImages.length} medicine photo${med.medicineImages.length === 1 ? '' : 's'} added` }];
  }
  items = items.filter(Boolean);
  return items.length ? items : [{ text: step.text || step.label, sub: line(step.by && `by ${step.by}`, poDateTime(step.at)) }];
}

// In Transit's handover steps as they were filled: each form field with its value (and the photos).
const MODE_NAME = { pickup: 'Self pickup', porter: 'Porter', courier: 'Courier', shipped: 'Porter / Courier' };
const CALL_NAME = { connected: 'Connected', not_reachable: 'Not reachable', busy: 'Busy', call_back: 'Call back later', wrong_number: 'Wrong number' };
function handoverItems(step, po, line) {
  const h = po.handover;
  const c = h.courier;
  const field = (label, value, sub) => (value ? { text: `${label}: ${value}`, sub } : null);
  switch (step.key) {
    case 'calls': return [
      ...(h.calls || []).map((c) => ({ text: `Call: ${CALL_NAME[c.outcome] || c.outcome}`, sub: line(c.notes, c.byName && `by ${c.byName}`, poDateTime(c.at)) })),
      h.callsDoneAt ? { text: 'Delivery schedule call marked done', sub: line(h.callsDoneByName && `by ${h.callsDoneByName}`, poDateTime(h.callsDoneAt)) } : null,
    ];
    case 'scheduled': return [
      field('How the patient gets the medicine', MODE_NAME[h.mode]),
      h.mode === 'pickup' ? field('Estimated self pickup date', poDateTime(h.pickupAt)) : field('Estimated delivery date', poDateTime(h.dispatchAt)),
      h.mode !== 'pickup' ? field('Courier / porter', h.plannedCourier) : null,
      h.mode !== 'pickup' ? field('Delivery address', h.plannedAddress) : null,
      field('Note', h.mode === 'pickup' ? h.pickupNote : h.planNote),
      { text: 'Schedule saved', sub: line(h.setByName && `by ${h.setByName}`, poDateTime(h.setAt)) },
    ];
    case 'pcc': return [
      field('PCC (Patient Care Coordinator)', h.pcc.name || step.text),
      field('Medicine explanation date & time', poDateTime(h.explanationAt)),
      field('Explanation mode', h.explanationMode && h.explanationMode[0].toUpperCase() + h.explanationMode.slice(1)),
      { text: 'Assigned', sub: line(h.pcc.byName && `by ${h.pcc.byName}`, poDateTime(h.pcc.at)) },
      h.pcc.ackAt ? { text: 'Seen by the PCC', sub: line(h.pcc.ackByName, poDateTime(h.pcc.ackAt)) } : null,
    ];
    case 'fullpay': return [
      { text: `PO value ${money(po.poPayment.totalAmount)} · verified paid ${money(po.poPayment.amountPaid)} · balance ${money(po.poPayment.remaining)}` },
      h.poPaperSignedAt ? { text: 'PO paper signed by patient', sub: line(h.poPaperSignedByName && `saved by ${h.poPaperSignedByName}`, poDateTime(h.poPaperSignedAt)) } : null,
      h.poPaperSignedNote ? { text: h.poPaperSignedNote } : null,
      ...h.approvedPayments.map((p) => ({ text: `${money(p.amount)} verified`, sub: line(p.mode === 'split' ? p.modeLabel : p.mode === 'cash' ? `Cash${p.receivedBy ? ` - ${p.receivedBy}` : ''}` : `${p.paidByCard ? 'Card' : 'Online'}${p.utr ? ` - ${p.paidByCard ? 'Ref' : 'UTR'} ${p.utr}` : ''}`, cardChargeLabel(p), p.bank, day(p.date), p.recordedByName && `added by ${p.recordedByName}`, p.approvedByName && `verified by ${p.approvedByName}`), files: p.files })),
    ];
    case 'handover': return h.mode === 'pickup' ? [
      field('Collected by', c.receivedByName), field('Phone', c.receiverPhone), field('Collected on', poDateTime(c.deliveredAt)), field('Note', c.notes),
      { text: 'Handed over at the clinic', sub: line(c.deliveredByName && `by ${c.deliveredByName}`), files: c.deliveryProofImages },
    ] : [
      field(h.mode === 'porter' ? 'Porter' : 'Courier partner', c.partner),
      field(h.mode === 'porter' ? 'Porter phone / booking ID' : 'Tracking number', c.tracking),
      field('Deliver to', c.receiverName), field('Receiver phone', c.receiverPhone), field('Address', c.address), field('Note', c.notes),
      { text: `Sent by ${MODE_NAME[h.mode] || 'courier'}`, sub: line(c.dispatchedByName && `by ${c.dispatchedByName}`, poDateTime(c.dispatchedAt)), files: c.packageImages },
    ];
    case 'received': return [
      field('Received by', c.receivedByName), field('Received on', poDateTime(c.deliveredAt)), field('Note', c.notes),
      { text: 'Receipt confirmed', sub: line(c.deliveredByName && `by ${c.deliveredByName}`), files: c.deliveryProofImages },
    ];
    case 'explained': return [
      field('Explained by', h.explanation.byName), field('Completed on', poDateTime(h.explanation.completedAt)), field('Explanation notes', h.explanation.note),
    ];
    case 'started': return [{ text: 'Treatment started', sub: line(h.activatedByName && `by ${h.activatedByName}`, poDateTime(h.activatedAt)) }];
    default: return [];
  }
}

// The chosen timeline step: where it stands, who did it and when, or what it is waiting for.
function StepHeader({ step, total, onAll, onRevert, po }) {
  const [label, tone] = STEP_STATE[step.state] || STEP_STATE.todo;
  const kicker = step.jobStage ? `Medicine Dept track · fulfilment step ${step.n} of ${po.medicineJob?.stages.length || ''}`
    : step.branch === 'medicine' ? 'Medicine Dept track' : step.branch === 'transit' ? 'In Transit track' : `Step ${step.n} of ${total}`;
  const doneLine = [step.text, step.by && `by ${step.by}`, poDateTime(step.at)].filter(Boolean).join(' · ');
  return (
    <div className="flex flex-wrap items-start justify-between gap-2 rounded-[14px] border border-[#E8DFCB] bg-white px-4 py-3">
      <div className="min-w-0">
        <p className="text-[11px] font-bold uppercase tracking-wide text-charcoal/50">{kicker}</p>
        <h2 className="flex flex-wrap items-center gap-2 text-base font-bold text-charcoal">{step.label}<span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${tone}`}>{label}</span></h2>
        {step.state !== 'todo' && doneLine && <p className="text-sm text-charcoal/65">{doneLine}</p>}
        {step.state !== 'done' && step.waitText && <p className="text-sm text-charcoal/65">{step.waitText}</p>}
      </div>
      <div className="flex items-center gap-3">
        {onRevert && step.state === 'done' && !step.phaseFact && step.key !== 'created' && !step.key.startsWith('job:') && <button type="button" onClick={() => onRevert(step)} className="inline-flex items-center gap-1 text-xs font-semibold text-[#8C3B2E] hover:underline" title="Admin: undo this step and every step after it"><RotateCcw size={13} />Revert</button>}
        <button type="button" onClick={onAll} className={smallLink}><Layers size={13} />All details</button>
      </div>
      {step.state === 'done' && (
        <div className="w-full rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5">
          <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-emerald-800">Done in this step</p>
          <ul className="space-y-1.5">
            {doneItems(step, po).map((item, i) => (
              <li key={i} className="flex gap-2 text-sm">
                {/* Every line done in the step gets the same green tick. */}
                <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded bg-emerald-600 text-white" role="img" aria-label="Done"><Check size={12} strokeWidth={3} /></span>
                <span className="min-w-0"><span className="font-semibold text-emerald-900">{item.text}</span>{item.sub && <span className="block text-xs text-emerald-800/75">{item.sub}</span>}{item.files?.length > 0 && <CompactAttachments files={item.files} label="Photos" className="mt-1" />}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}


// Fulfilment step 12, confirmed by In Transit on the Medicine Dept track: the packed parcel checked against the job.
// Done here, the medicine is ready (Medicine Department then releases it once the full payment is verified).
// Fulfilment step 8, In Transit's: the open kit is checked here (checklist, PASS / HOLD, findings). HOLD puts the job on
// hold for the Medicine Department to correct; they resume it and In Transit checks again.
function QualityCheckPanel({ po, onDone }) {
  const stage = po.medicineJob.stages.find((s) => s.key === 'qc');
  const [ticks, setTicks] = useState(() => stage.checks.map(() => false));
  const [result, setResult] = useState('');
  const [findings, setFindings] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const all = ticks.every(Boolean);
  const submit = async () => {
    if (result === 'HOLD' && !findings.trim()) { setError('Write what has to be corrected in Findings'); return; }
    setBusy(true); setError('');
    try {
      const body = new FormData();
      body.append('checks', JSON.stringify(ticks));
      body.append('fields', JSON.stringify({ result, findings }));
      body.append('notes', notes);
      await api.post(`/medicine-jobs/${po.medicineJob.id}/stages/qc`, body);
      await onDone(result === 'PASS' ? 'Quality check passed: the kit goes on to the treatment papers.' : 'Quality check on HOLD: sent back to the Medicine Department to correct.');
    } catch (err) { setError(err.response?.data?.message || 'Could not save the quality check'); } finally { setBusy(false); }
  };
  return (
    <Section title={`${stage.n} · ${stage.label}`} icon={ShieldCheck} action={<Link to={`/admin/medicine-jobs/${po.medicineJob.id}`} className={smallLink}><ExternalLink size={13} />Open in fulfilment</Link>} className="border-2 border-[#FDBA74]">
      <div className="space-y-3">
        <p className="text-sm text-charcoal/70">{stage.purpose}</p>
        <div className="rounded-lg border border-cardline bg-white/70 px-3 py-2"><p className="mb-1.5 text-sm font-semibold text-charcoal">Photo of the open kit (Packing-1)</p><DosePapersView job={po.medicineJob} /></div>
        <p className="text-[11px] font-bold uppercase tracking-wide text-charcoal/50">Checklist · {ticks.filter(Boolean).length} of {ticks.length} ticked</p>
        <div className="space-y-1.5">
          {stage.checks.map((check, i) => (
            <label key={check} className={`flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2 text-sm ${ticks[i] ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-[#E8DFCB] bg-[#FBF7ED] text-charcoal'}`}>
              <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[#2F8F5B]" checked={ticks[i]} onChange={(e) => setTicks((list) => list.map((v, n) => (n === i ? e.target.checked : v)))} />
              <span>{check}</span>
            </label>
          ))}
        </div>
        <div>
          <p className="mb-1.5 text-sm font-semibold text-charcoal">QC result<span className="text-red-700"> *</span></p>
          <div className="flex gap-2"><Chip active={result === 'PASS'} onClick={() => setResult('PASS')}>PASS</Chip><Chip active={result === 'HOLD'} onClick={() => setResult('HOLD')}>HOLD - send back</Chip></div>
        </div>
        <FieldLabel label={result === 'HOLD' ? 'Findings / deviations (what to correct)' : 'Findings / deviations'} required={result === 'HOLD'}><textarea className={poInput} rows={2} value={findings} onChange={(e) => setFindings(e.target.value)} /></FieldLabel>
        <FieldLabel label="Notes"><input className={poInput} value={notes} onChange={(e) => setNotes(e.target.value)} /></FieldLabel>
        <ErrorText>{error}</ErrorText>
        <Button disabled={busy || !all || !result} onClick={submit}><Check size={15} />{busy ? 'Saving...' : result === 'HOLD' ? 'Save - HOLD' : 'Save quality check'}</Button>
      </div>
    </Section>
  );
}

// Required at "Verify payment": the PO paper signed by the patient. Ticking only marks it; the step is saved with the
// button, together with the payment as it stands then (payments can still be added first). The note saved says how many
// months of medicine went for how much payment, and the balance left on this PO.
function PoSignedTick({ po, onDone }) {
  const role = useAuth().user?.role;
  const signedAt = po.handover?.poPaperSignedAt;
  const [ticked, setTicked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const canTick = TRANSIT_ROLES.includes(role);
  const pay = po.poPayment || {};
  const pending = (po.phasePendingPayments || []).filter((p) => p.onThisPo).length || pay.pendingCount || 0;
  const paidOk = !pending && (Number(pay.amountPaid || 0) > 0 || Number(pay.remaining || 0) <= 0);
  const rs = (n) => `Rs ${Number(n || 0).toLocaleString('en-IN')}`;
  const preview = `${po.supplyText ? `${po.supplyText} of medicine (${po.supplyLabel})` : 'Medicine'} given for ${rs(pay.amountPaid)} paid of ${rs(pay.totalAmount)}; balance ${rs(pay.remaining)} on ${po.poNumber}`;
  const save = async (signed) => {
    setBusy(true); setError('');
    try {
      const body = new FormData();
      body.append('action', 'po_paper_signed');
      body.append('signed', String(signed));
      await api.patch(`/transit/${po.patientId}/${po.phase}`, body);
      setTicked(false);
      await onDone(signed ? `Step saved: ${preview}.` : 'Tick removed.');
    } catch (err) { setError(err.response?.data?.message || 'Could not save'); } finally { setBusy(false); }
  };
  if (signedAt) return (
    <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm">
      <p className="font-semibold text-emerald-900">PO paper signed by patient</p>
      <p className="text-xs text-emerald-800">Saved by {po.handover.poPaperSignedByName} · {poDateTime(signedAt)}</p>
      {po.handover.poPaperSignedNote && <p className="mt-1 text-xs font-semibold text-charcoal">{po.handover.poPaperSignedNote}</p>}
      {canTick && <button type="button" disabled={busy} onClick={() => save(false)} className="mt-1 text-xs font-semibold text-[#8C3B2E] hover:underline">Remove the tick</button>}
      <ErrorText>{error}</ErrorText>
    </div>
  );
  return (
    <div className={`space-y-2 rounded-lg border px-3 py-2 ${ticked ? 'border-sage/50 bg-sage/5' : 'border-[#FDBA74] bg-[#FFF7ED]'}`}>
      <label className="flex cursor-pointer items-start gap-2.5 text-sm font-semibold text-charcoal">
        <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[#2F8F5B]" checked={ticked} disabled={busy || !canTick} onChange={(e) => setTicked(e.target.checked)} />
        <span>PO paper signed by patient<span className="text-red-700"> *</span><span className="block text-xs font-normal text-charcoal/60">Tick it, add any payment still to come, then save the step.</span></span>
      </label>
      <p className="rounded-md bg-white/70 px-2.5 py-1.5 text-xs text-charcoal"><b>Will be saved:</b> {preview}</p>
      {pending > 0 && <p className="text-xs font-semibold text-[#C2410C]">Verify the pending payment{pending === 1 ? '' : 's'} first.</p>}
      {!pending && !paidOk && <p className="text-xs font-semibold text-[#C2410C]">Add and verify a payment first.</p>}
      <ErrorText>{error}</ErrorText>
      {canTick && <Button size="sm" disabled={busy || !ticked || !paidOk} onClick={() => save(true)}><Check size={14} />{busy ? 'Saving...' : 'Save step with this payment'}</Button>}
    </div>
  );
}

function RejectBox({ po, onDone, onBack }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const reject = async () => {
    setBusy(true); setError('');
    try { const { data } = await api.post(`/purchase-orders/${po.id}/reject`, { reason }); onDone(data.purchaseOrder, `Sent back to ${po.source === 'conversion' ? 'the Post Counselor' : 'the creator'}. They correct it and send it again.`); }
    catch (err) { setError(err.response?.data?.message || 'Could not reject'); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-2 rounded-lg border border-[#8C3B2E]/25 bg-[#8C3B2E]/5 p-3">
      <ErrorText>{error}</ErrorText>
      <FieldLabel label="What has to be corrected?" required><input className={poInput} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. amount does not match the screenshot, wrong supply" /></FieldLabel>
      <div className="flex gap-2"><Button variant="danger" disabled={busy || !reason.trim()} onClick={reject}><RotateCcw size={15} />Send back</Button><Button variant="outline" onClick={onBack}>Back</Button></div>
    </div>
  );
}

// Step 1: PO paper and patient details. Step 2: payment proof. Each is its own button.
function VerifyPanel({ po, onDone }) {
  const step = po.detailsVerified ? 'payment' : 'details';
  const checksFor = verifyChecklist(po, step);
  const [checks, setChecks] = useState({});
  const [rejecting, setRejecting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { setChecks({}); setRejecting(false); }, [step]);
  const run = async () => {
    setBusy(true); setError('');
    try {
      const { data } = await api.post(`/purchase-orders/${po.id}/verify-${step}`, { checks: checksFor.map(([, label]) => label) });
      onDone(data.purchaseOrder, step === 'details' ? 'PO details verify. Now verify the payment.' : `Payment verified and added to Phase ${po.phase} payments. You can request the medicine now.`);
    } catch (err) { setError(err.response?.data?.message || 'Could not verify'); } finally { setBusy(false); }
  };
  const allChecked = checksFor.every(([key]) => checks[key]);
  return (
    <div className="space-y-3">
      <div className="flex gap-3"><ShieldCheck size={20} className="mt-0.5 shrink-0 text-sage" /><div>
        <p className="text-[11px] font-bold uppercase tracking-wide text-sage">Step {step === 'details' ? 1 : 2} of 2</p>
        <h3 className="text-base font-bold text-charcoal">{step === 'details' ? 'Verify the PO details' : 'Verify the payment'}</h3>
        <p className="text-sm text-charcoal/65">{step === 'details' ? `Check the PO paper and patient details below.${po.approvalStatus === 'pending' ? ' The patient is approved with this step.' : ''}` : `The payment is already saved in Phase ${po.phase} payments of the patient${po.phasePayment.amountPaid ? ' (with the earlier payments of this phase)' : ''}. Verifying makes it count in the phase balance.`}</p>
      </div></div>
      <ErrorText>{error}</ErrorText>
      <div className="space-y-1.5 text-sm">
        {checksFor.map(([key, label]) => <label key={key} className="flex items-start gap-2"><input type="checkbox" className="mt-0.5 h-4 w-4 accent-sage" checked={Boolean(checks[key])} onChange={(e) => setChecks((c) => ({ ...c, [key]: e.target.checked }))} />{label}</label>)}
      </div>
      {!rejecting ? (
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy || !allChecked} onClick={run}><Check size={15} />{busy ? 'Saving...' : step === 'details' ? 'Verify PO details' : 'Verify payment'}</Button>
          <Button variant="outline" disabled={busy} onClick={() => setRejecting(true)}><RotateCcw size={15} />Send back to {po.source === 'conversion' ? 'Post Counselor' : 'creator'}</Button>
        </div>
      ) : <RejectBox po={po} onDone={onDone} onBack={() => setRejecting(false)} />}
    </div>
  );
}

// `edit`: correct the request already sent (allowed until Medicine Department accepts it), with `onCancel`.
function MedicineRequestForm({ po, onDone, edit = false, onCancel }) {
  const { user } = useAuth();
  const admin = isAdminLike(user);
  // Fixed in post counselling: In Transit passes them on as they are (only the admin can change them).
  const supplyLocked = Boolean(edit ? po.fixedPlan?.paperSupply : po.fixedPlan?.supplyLocked) && !admin;
  const dateLocked = Boolean(po.fixedPlan?.readyDate) && !admin;
  const ageLocked = Boolean(edit ? po.fixedPlan?.paperAgeBand : po.fixedPlan?.ageBandLocked) && !admin;
  const med = po.medicine || {};
  const [values, setValues] = useState({
    supplyKey: supplyKeyOf(po.supplyPlan, po.supplyPart), ageBand: po.ageBand || po.suggestedAgeBand || '',
    caseCategory: (edit && med.caseCategory) || po.patientCaseCategory || '', readyByDate: inputDay(edit ? med.readyByDate || po.medicineReadyDate : po.medicineReadyDate), notes: edit ? med.notes || '' : '',
  });
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (key, value) => setValues((v) => ({ ...v, [key]: value }));
  const submit = async (event) => {
    event.preventDefault();
    if (!values.supplyKey) { setError('Select the medicine supply'); return; }
    if (!values.ageBand) { setError('Select the age group'); return; }
    if (!values.caseCategory) { setError('Select the category: Autism, ADHD, Autism + ADHD, Mental Health or Other'); return; }
    setBusy(true); setError('');
    try {
      if (edit) {
        const { data } = await api.patch(`/purchase-orders/${po.id}/medicine-request`, values);
        onDone(data.purchaseOrder, 'Medicine request updated.');
        return;
      }
      const body = new FormData();
      Object.entries(values).forEach(([key, value]) => { if (value) body.append(key, value); });
      files.forEach((file) => body.append('prescription', file));
      const { data } = await api.post(`/purchase-orders/${po.id}/medicine-request`, body);
      onDone(data.purchaseOrder, 'Medicine request sent to Medicine Department.');
    } catch (err) { setError(err.response?.data?.message || (edit ? 'Could not update the request' : 'Could not send the request')); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="flex gap-3"><Pill size={20} className="mt-0.5 shrink-0 text-sage" /><div><h3 className="text-base font-bold text-charcoal">{edit ? 'Edit the medicine request' : 'Request medicine from Medicine Department'}</h3><p className="text-sm text-charcoal/65">{edit ? 'Possible until Medicine Department accepts the request. The changes go to its fulfilment job too.' : 'Confirm the supply and the age group; Medicine Department prepares by this category.'}</p></div></div>
      <ErrorText>{error}</ErrorText>
      <div><p className="mb-1 text-sm font-medium text-charcoal">Category<span className="text-red-700"> *</span> {po.patientCaseCategory && <span className="font-normal text-charcoal/50">(patient's category: {po.patientCaseCategory})</span>}</p><div className="flex flex-wrap gap-1.5">{CASE_CATEGORIES.map((c) => <Chip key={c} active={values.caseCategory === c} onClick={() => set('caseCategory', c)}>{c}</Chip>)}</div></div>
      <div><p className="mb-1 text-sm font-medium text-charcoal">Medicine supply<span className="text-red-700"> *</span></p><SupplyChips value={values.supplyKey} onChange={(key) => set('supplyKey', key)} locked={supplyLocked} />{supplyLocked && <FixedNote />}</div>
      <div><p className="mb-1 text-sm font-medium text-charcoal">Age group<span className="text-red-700"> *</span> {po.patientAge && <span className="font-normal text-charcoal/50">(patient age {po.patientAge})</span>}</p><div className="flex flex-wrap gap-1.5">{AGE_BANDS.map((b) => <Chip key={b.value} active={values.ageBand === b.value} disabled={ageLocked && values.ageBand !== b.value} onClick={() => !ageLocked && set('ageBand', b.value)}>{b.label}{b.value === po.suggestedAgeBand ? ' (by age)' : ''}</Chip>)}</div>{ageLocked && <FixedNote />}</div>
      <div className="grid gap-3 sm:grid-cols-2">
        <FieldLabel label="Medicine ready-by date" required><input className={poInput} type="date" required readOnly={dateLocked} disabled={dateLocked} value={values.readyByDate} onChange={(e) => set('readyByDate', e.target.value)} />{dateLocked && <FixedNote />}</FieldLabel>
        <div className="sm:col-span-2"><p className="mb-1 text-sm text-charcoal/65">No prescription upload: the Medicine Department reads the patient's whole file from the Records Room.</p><PatientFile documents={po.patientDocuments || []} /></div>
        <FieldLabel label="Notes for Medicine Department" className="sm:col-span-2"><input className={poInput} value={values.notes} onChange={(e) => set('notes', e.target.value)} /></FieldLabel>
      </div>
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>{edit ? <Check size={15} /> : <Send size={15} />}{busy ? (edit ? 'Saving...' : 'Sending...') : edit ? 'Save changes' : 'Send medicine request'}</Button>
        {edit && onCancel && <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>Cancel</Button>}
      </div>
    </form>
  );
}

function PlanEditModal({ po, onClose, onDone }) {
  // The age group is never picked: it follows the age entered here.
  const [values, setValues] = useState({ medicineReadyDate: inputDay(po.medicineReadyDate), supplyKey: supplyKeyOf(po.supplyPlan, po.supplyPart), patientAge: po.patientAge || '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (key, value) => setValues((v) => ({ ...v, [key]: value }));
  const submit = async (event) => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const { data } = await api.patch(`/purchase-orders/${po.id}/plan`, values);
      onDone(data.purchaseOrder, 'Ready date, supply and age group updated.');
      onClose();
    } catch (err) { setError(err.response?.data?.message || 'Could not save'); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={() => !busy && onClose()} title={`Change plan · ${po.poNumber}`} className="max-w-lg">
      <form onSubmit={submit} className="space-y-3">
        <p className="text-sm text-charcoal/65">Decided in post counselling. In Transit and the Medicine Department work to these and cannot change them. They can be changed here until the Medicine Department accepts the request.</p>
        <ErrorText>{error}</ErrorText>
        <FieldLabel label="Medicine ready expected date" required><input className={poInput} type="date" required value={values.medicineReadyDate} onChange={(e) => set('medicineReadyDate', e.target.value)} /></FieldLabel>
        <div><p className="mb-1 text-sm font-medium text-charcoal">Medicine supply</p><SupplyChips value={values.supplyKey} onChange={(key) => set('supplyKey', key)} /></div>
        <FieldLabel label="Patient age (this phase)" required><input className={poInput} required value={values.patientAge} onChange={(e) => set('patientAge', e.target.value)} placeholder="e.g. 6" /></FieldLabel>
        <p className="text-sm text-charcoal/70">Age group: <b className="text-charcoal">{ageBandLabel(ageBandFor(values.patientAge)) || 'enter the age (from 3 years)'}</b></p>
        <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Save'}</Button></div>
      </form>
    </Modal>
  );
}

// The Admin (the Super Admin works as one) changes a PO at any step, also after it was verified. No step is undone;
// the change is kept on the PO with who, when and why.
function AdminEditModal({ po, onClose, onDone }) {
  const [values, setValues] = useState({ amount: String(po.amount || ''), packageName: po.packageName || '', notes: po.notes || '', reason: '' });
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (key, value) => setValues((v) => ({ ...v, [key]: value }));
  const value = Number(String(values.amount).replace(/,/g, ''));
  const valueChanged = values.amount.trim() !== '' && Number.isFinite(value) && value !== Number(po.amount || 0);
  const paid = Number(po.poPayment?.amountPaid || 0); const carried = Number(po.carriedForward?.amount || 0);
  const submit = async (event) => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const body = new FormData();
      Object.entries(values).forEach(([key, v]) => body.append(key, v));
      files.forEach((f) => body.append('paper', f));
      const { data } = await api.patch(`/purchase-orders/${po.id}/admin-edit`, body);
      onDone(data.purchaseOrder, 'Purchase order changed. The change is kept in its history.');
      onClose();
    } catch (err) { setError(err.response?.data?.message || 'Could not save the change. Try again.'); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={() => !busy && onClose()} title={`Edit PO · ${po.poNumber}`} className="max-w-lg">
      <form onSubmit={submit} className="space-y-3">
        <p className="text-sm text-charcoal/65">Only the Admin can do this, at any step. The steps already done stay done: nothing is sent for checking again. Who changed it, when and why is kept on the PO.</p>
        <ErrorText>{error}</ErrorText>
        <div className="grid gap-3 sm:grid-cols-2">
          <FieldLabel label="PO value (Rs)"><input className={poInput} inputMode="decimal" value={values.amount} onChange={(e) => set('amount', e.target.value)} /></FieldLabel>
          <FieldLabel label="Treatment / package"><input className={poInput} maxLength={200} value={values.packageName} onChange={(e) => set('packageName', e.target.value)} /></FieldLabel>
          <FieldLabel label="Notes" className="sm:col-span-2"><input className={poInput} maxLength={2000} value={values.notes} onChange={(e) => set('notes', e.target.value)} /></FieldLabel>
          <FieldLabel label="Add PO paper image" className="sm:col-span-2"><input className={`${poInput} text-xs`} type="file" multiple accept="image/*,application/pdf" onChange={(e) => setFiles([...e.target.files])} /></FieldLabel>
        </div>
        {valueChanged && value > 0 && (
          <p className={`rounded-lg px-3 py-2 text-sm ${value < paid + carried ? 'bg-[#FFF1E6] text-[#C2410C]' : 'bg-[#FBF7ED] text-charcoal/75'}`}>
            PO value {money(po.amount)} → <b>{money(value)}</b>. Paid on this PO: {money(paid)}{carried > 0 ? `, carried to ${po.carriedForward.poNumber}: ${money(carried)}` : ''}. Balance after the change: <b>{money(Math.max(value - carried - paid, 0))}</b>.
            {value < paid + carried && ' More than the new value is already paid. No payment is changed here: a refund is made on the payment itself, in Patient Details.'}
          </p>
        )}
        <FieldLabel label="Why is it changed?" required><input className={poInput} required minLength={3} maxLength={500} value={values.reason} onChange={(e) => set('reason', e.target.value)} placeholder="For example: discount agreed with the parent" /></FieldLabel>
        <p className="text-xs text-charcoal/55">The ready date, the supply and the age group are changed with “Change plan”. A payment is corrected on the payment itself.</p>
        <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Save changes'}</Button></div>
      </form>
    </Modal>
  );
}

function EditRejectedForm({ po, onDone }) {
  const { user } = useAuth();
  // The supply is the Post Counselor's decision: they and the admin change it; In Transit cannot.
  const supplyLocked = Boolean(po.fixedPlan?.supplyLocked) && !isAdminLike(user) && user?.role !== ROLES.POST_COUNSELOR;
  const pending = po.status === 'pending';
  const [values, setValues] = useState({ supplyKey: supplyKeyOf(po.supplyPlan, po.supplyPart), amount: String(po.amount || ''), notes: po.notes || '' });
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (event) => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const body = new FormData();
      Object.entries(values).forEach(([key, value]) => body.append(key, value));
      files.forEach((file) => body.append('paper', file));
      const { data } = await api.patch(`/purchase-orders/${po.id}`, body);
      onDone(data.purchaseOrder, pending ? 'Saved. In Transit checks the corrected PO.' : 'Corrected and sent to In Transit again.');
    } catch (err) { setError(err.response?.data?.message || 'Could not save'); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      {pending
        ? <div className="flex gap-3"><Pencil size={20} className="mt-0.5 shrink-0 text-sage" /><div><h3 className="text-base font-bold text-charcoal">Edit the PO</h3><p className="text-sm text-charcoal/65">In Transit has not checked it yet, so you can still correct it. Once In Transit verifies the details it is locked; In Transit can send it back to you if something is wrong.</p></div></div>
        : <div className="flex gap-3"><AlertTriangle size={20} className="mt-0.5 shrink-0 text-[#8C3B2E]" /><div><h3 className="text-base font-bold text-charcoal">Sent back by In Transit - correct and send again</h3><p className="text-sm text-[#8C3B2E]">{po.rejectReason} <span className="text-charcoal/50">({po.rejectedByName}, {poDateTime(po.rejectedAt)})</span></p></div></div>}
      <ErrorText>{error}</ErrorText>
      <div><SupplyChips value={values.supplyKey} onChange={(key) => setValues((v) => ({ ...v, supplyKey: key }))} locked={supplyLocked} />{supplyLocked && <FixedNote />}</div>
      <div className="grid gap-3 sm:grid-cols-2">
        <FieldLabel label="PO amount (Rs)"><input className={poInput} value={values.amount} onChange={(e) => setValues((v) => ({ ...v, amount: e.target.value }))} /></FieldLabel>
        <FieldLabel label="Add PO paper image"><input className={`${poInput} text-xs`} type="file" multiple accept="image/*,application/pdf" onChange={(e) => setFiles([...e.target.files])} /></FieldLabel>
        <FieldLabel label="Notes" className="sm:col-span-2"><input className={poInput} value={values.notes} onChange={(e) => setValues((v) => ({ ...v, notes: e.target.value }))} /></FieldLabel>
      </div>
      <Button type="submit" disabled={busy}>{pending ? <Check size={15} /> : <RotateCcw size={15} />}{busy ? 'Saving...' : pending ? 'Save changes' : 'Save and send to In Transit again'}</Button>
    </form>
  );
}

function AddPaymentModal({ po, open, onClose, onDone }) {
  const [values, setValues] = useState({ paymentAmount: '', paymentMode: 'online', paymentDate: inputDay(new Date()), utr: '', receivedBy: '', paymentNotes: '', cardCharge: '' });
  const [utrRows, setUtrRows] = useState([emptyUtrRow()]);
  // "Card": a payment made fully by card (the server saves it as online + paid by card); its card charge has its own box.
  const onlineLike = isOnlineLike(values.paymentMode);
  const multiUtr = onlineLike && isMultiUtr(utrRows);
  const [splitRows, setSplitRows] = useState(emptySplitRows);
  const split = values.paymentMode === 'split';
  // The part paid by card: its charge is kept apart, so the PO balance goes down by the amount only.
  const cardAmount = cardAmountOf({ mode: values.paymentMode, amount: multiUtr ? utrTotal(utrRows) : values.paymentAmount, splitRows });
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (key, value) => setValues((v) => ({ ...v, [key]: value }));
  const submit = async (event) => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const body = new FormData();
      const first = utrRows[0] || {};
      const send = { ...values, cardCharge: cardAmount > 0 ? cardChargeToSend(values.cardCharge, cardAmount) : '', ...(onlineLike ? { utr: first.utr || '', transactionId: first.transactionId || '', utrEntries: utrEntriesPayload(utrRows) } : {}), ...(multiUtr ? { paymentAmount: String(utrTotal(utrRows)) } : {}), ...(split ? { paymentAmount: String(splitTotal(splitRows)), splits: splitsPayload(splitRows) } : {}) };
      Object.entries(send).forEach(([key, value]) => { if (value) body.append(key, value); });
      files.forEach((file) => body.append('screenshot', file));
      const { data } = await api.post(`/purchase-orders/${po.id}/payments`, body);
      onDone(data.purchaseOrder, `Payment saved in Phase ${po.phase} payments. In Transit verifies it.`);
    } catch (err) { setError(err.response?.data?.message || 'Could not save the payment'); } finally { setBusy(false); }
  };
  return (
    <Modal open={open} onClose={() => !busy && onClose()} title={`Add payment to ${po.poNumber}`} className="max-w-lg">
      <form onSubmit={submit} className="space-y-3">
        <ErrorText>{error}</ErrorText>
        <div className="grid gap-3 sm:grid-cols-2">
          <FieldLabel label={multiUtr ? 'Amount (total of UTRs)' : split ? 'Amount (total of the parts)' : values.paymentMode === CARD_MODE ? 'Amount (Rs, without card charge)' : 'Amount (Rs)'} required><input className={poInput} required={!multiUtr && !split} disabled={multiUtr || split} inputMode="decimal" value={multiUtr ? utrTotal(utrRows) : split ? splitTotal(splitRows) : values.paymentAmount} onChange={(e) => set('paymentAmount', e.target.value)} /></FieldLabel>
          <div><p className="mb-1 text-sm font-medium text-charcoal">Mode</p><div className="flex flex-wrap gap-1.5"><Chip active={values.paymentMode === 'online'} onClick={() => set('paymentMode', 'online')}>Online</Chip><Chip active={values.paymentMode === 'cash'} onClick={() => set('paymentMode', 'cash')}>Cash</Chip><Chip active={values.paymentMode === CARD_MODE} onClick={() => set('paymentMode', CARD_MODE)}>Card</Chip><Chip active={split} onClick={() => set('paymentMode', 'split')}>Split</Chip></div></div>
          <FieldLabel label="Payment date"><input className={poInput} type="date" value={values.paymentDate} onChange={(e) => set('paymentDate', e.target.value)} /></FieldLabel>
          {split ? <div className="sm:col-span-2"><p className="mb-1 text-xs text-charcoal/60">Paid the same day in parts (online / cash / card): saved as one payment of the total.</p><SplitRows idPrefix="po-split" rows={splitRows} onChange={setSplitRows} /></div>
            : onlineLike
            ? <div className="sm:col-span-2"><UtrRows idPrefix="po-utr" utrLabel="UTR / reference" rows={utrRows} onChange={setUtrRows} /></div>
            : <FieldLabel label="Cash received by" required><input className={poInput} required value={values.receivedBy} onChange={(e) => set('receivedBy', e.target.value)} /></FieldLabel>}
          {(cardAmount > 0 || values.paymentMode === CARD_MODE) && <CardChargeField id="po-card-charge" className="sm:col-span-2" cardAmount={cardAmount} value={values.cardCharge} onChange={(next) => set('cardCharge', next)} inputClass={poInput} labelClass="mb-1 block text-sm font-medium text-charcoal" />}
          {(onlineLike || split) && <ProofPicker className="sm:col-span-2" label={split || values.paymentMode === CARD_MODE ? 'Payment screenshot / card slip' : 'Payment screenshot'} required={!split || splitHasOnline(splitRows)} files={files} setFiles={setFiles} />}
          <FieldLabel label="Note" className="sm:col-span-2"><input className={poInput} value={values.paymentNotes} onChange={(e) => set('paymentNotes', e.target.value)} /></FieldLabel>
        </div>
        <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Save payment'}</Button></div>
      </form>
    </Modal>
  );
}

// The full PO paper as it was filled (sections F, G, H) with its images and screenshots.
function PaperDetails({ po }) {
  if (!po.paper) return <p className="text-sm text-charcoal/50">The full PO paper was not saved for this older PO.</p>;
  return (
    <div className="space-y-4">
      {po.paper.totals?.length > 0 && <div className="grid gap-2 sm:grid-cols-3">{po.paper.totals.map((t) => <div key={t.label} className="rounded-lg bg-offwhite-200 px-3 py-2"><p className="text-[10px] font-semibold uppercase tracking-wide text-charcoal/50">{t.label}</p><p className="text-sm font-bold text-charcoal">{t.value}</p></div>)}</div>}
      {po.paper.sections.map((section) => (
        <div key={section.letter}>
          <p className="mb-1.5 border-l-4 border-sage bg-sage/10 px-3 py-1.5 text-xs font-bold uppercase tracking-wide text-charcoal">{section.letter}. {section.title}</p>
          <div className="grid gap-x-6 sm:grid-cols-2">{section.rows.map((row) => <Row key={row.label} label={row.label} value={row.value} />)}</div>
          {/* The PO paper image is already shown above as "PO paper"; list only files not shown there. */}
          {section.files.map((f) => {
            const shown = new Set((po.paperImages || []).map((file) => file.url));
            const files = (f.files || []).filter((file) => !shown.has(file.url));
            return files.length ? <CompactAttachments key={f.label} files={files} label={f.label} className="mt-1.5" /> : null;
          })}
        </div>
      ))}
    </div>
  );
}

// What the chosen In Transit step needs now: its form (a transit action), or why it cannot be done yet.
function trackWork(key, item) {
  const courier = item.courier;
  const shipped = Boolean(courier) && ['dispatched', 'delivered'].includes(courier.status);
  const delivered = courier?.status === 'delivered';
  const released = item.medicine?.status === 'sent_to_courier';
  // A verified payment and none pending is enough; a balance can be collected on a next PO.
  const paid = !item.payment.pendingCount && (item.payment.amountPaid > 0 || item.payment.remaining <= 0);
  switch (key) {
    case 'calls': return item.callsDone?.done ? {} : item.hasConnectedCall ? { action: 'finish_calls' } : { action: 'log_call' };
    case 'scheduled': return shipped ? { wait: 'The medicine has already left; the schedule is final.' } : !item.callsDone?.done ? { wait: 'Finish the "Call for delivery schedule" step first.' } : { action: 'schedule_delivery' };
    case 'fullpay': if (!item.mode) return { wait: 'Schedule the delivery first (step "Schedule delivery").' }; return {};
    case 'handover':
      if (!(item.poPaperSigned?.done)) return { wait: 'Tick "PO paper signed by patient" at Verify payment first.' };
      if (!item.mode) return { wait: 'Schedule the delivery first (step "Schedule delivery").' };
      if (!released && !shipped && !delivered) return { wait: 'Waiting for the medicine release: request it at the step "Request medicine release"; then Medicine Department checks the payment and releases the parcel (Medicine Dept track).' };
      if (!paid) return { wait: 'Verify the payment (none pending) before the handover.' };
      return item.mode === 'pickup' ? (delivered ? {} : { action: 'confirm_received' }) : (shipped ? {} : { action: 'dispatch' });
    case 'received': return !shipped ? { wait: 'Dispatch the medicine first.' } : delivered ? {} : { action: 'confirm_received' };
    // Self pickup fixes the explanation before the payment and handover; porter / courier after the dispatch.
    case 'pcc': return item.explanation.completedAt ? {} : !item.mode ? { wait: 'Schedule the delivery first (step "Schedule delivery").' } : item.mode !== 'pickup' && !(item.courier && ['dispatched', 'delivered'].includes(item.courier.status)) ? { wait: 'Dispatch the medicine first (the step before this one).' } : { action: 'assign_pcc' };
    case 'explained': return item.explanation.completedAt ? {} : { wait: 'The assigned PCC completes the explanation on the Medicine Explanations page.' };
    default: return {};
  }
}
const TRACK_STEPS = ['calls', 'scheduled', 'fullpay', 'handover', 'pcc', 'received', 'explained', 'started'];
// Steps where In Transit calls the patient (with follow-ups): the delivery schedule call, scheduling and dispatch / handover.
const CALL_STEP_FORM = { calls: 'log_call', scheduled: 'log_call_scheduled', handover: 'log_call_handover' };
const CALL_STEP_NAME = { calls: 'Delivery schedule call', scheduled: 'Schedule delivery', handover: 'Dispatch / handover' };
const lateText = (days) => `${days} day${days === 1 ? '' : 's'} late`;

// Handover and treatment start of this PO's medicine: calls, delivery mode, pickup or dispatch, receipt, explanation.
// `step`: the In Transit step chosen on the timeline - its own form shows, whatever step the case is on.
function HandoverPanel({ po, step, onChanged }) {
  const [item, setItem] = useState(null);
  const [quick, setQuick] = useState(null);
  const [holdOpen, setHoldOpen] = useState(false);
  const [holdReason, setHoldReason] = useState('');
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try { const { data } = await api.get(`/transit/${po.patientId}/${po.phase}`, { skipCache: true }); setItem(data.item); setError(''); }
    catch (err) { setError(err.response?.data?.message || 'Could not load the handover details'); }
  }, [po.patientId, po.phase]);
  useEffect(() => { load(); }, [load, po.medicine?.status]);
  const done = (next) => { setItem(next); setQuick(null); setHoldOpen(false); setHoldReason(''); onChanged(); };
  const act = async (action, values = {}) => {
    setError('');
    try { done(await sendAction(item, action, values)); } catch (err) { setError(err.response?.data?.message || 'Could not save'); }
  };
  if (!item) return <Section title="Handover & treatment start" icon={Truck}>{error ? <ErrorText>{error}</ErrorText> : <p className="text-sm text-charcoal/50">Loading...</p>}</Section>;
  const courier = item.courier;
  const shipped = courier && courier.status !== 'pending';
  // A next supply of a running treatment (the "5" of 1 + 5) is open work again until the patient has it.
  const open = (!item.activated || item.refill) && !item.onHold && !item.removed;
  const focus = step && TRACK_STEPS.includes(step.key) ? step : null;
  // The delivery schedule (date, self pickup or porter / courier) can still be changed until the handover / dispatch.
  const handedOver = Boolean(courier) && ['dispatched', 'delivered'].includes(courier.status);
  const reschedule = focus?.key === 'scheduled' && focus.state === 'done' && !handedOver;
  const callStep = focus && CALL_STEP_FORM[focus.key] ? focus.key : null;
  const stepCalls = callStep ? item.calls.filter((c) => (c.step || 'calls') === callStep) : item.calls;
  const callFollowUp = callStep ? (item.callFollowUps || []).find((f) => f.step === callStep) : null;
  const work = reschedule ? { action: 'schedule_delivery' } : focus && focus.state !== 'done' ? trackWork(focus.key, item) : {};
  const next = !open ? null : focus ? work.action || null : HANDOVER_ACTIONS.includes(item.nextAction) ? item.nextAction : null;
  return (
    <Section title={focus ? focus.label : 'Handover & treatment start'} icon={Truck} action={open && !focus && <button type="button" className={smallLink} onClick={() => setHoldOpen((v) => !v)}><PauseCircle size={13} />Hold</button>}>
      <div className="space-y-3">
        <ErrorText>{error}</ErrorText>
        {holdOpen && <div className="flex flex-wrap gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3"><input className={`${poInput} flex-1`} placeholder="Exception / reason for hold" value={holdReason} onChange={(e) => setHoldReason(e.target.value)} /><Button size="sm" disabled={!holdReason.trim()} onClick={() => act('hold', { reason: holdReason })}>Put on hold</Button></div>}
        {item.onHold && <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"><span><b>On hold:</b> {item.hold?.reason} ({item.hold?.by})</span><Button size="sm" onClick={() => act('resume')}><PlayCircle size={14} />Resume</Button></div>}
        {item.planNotice && <p className={`flex items-start gap-2 rounded-lg px-3 py-2 text-sm font-semibold ${item.planNoticeWarn ? 'bg-amber-50 text-amber-900' : 'bg-emerald-50 text-emerald-800'}`}><CheckCircle2 size={15} className="mt-0.5 shrink-0" />{item.planNotice}</p>}
        {item.activated && !item.refill && <p className="flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800"><CheckCircle2 size={15} />Treatment started {poDateTime(item.explanation.completedAt)}{item.explanation.completedBy ? ` by ${item.explanation.completedBy}` : ''}</p>}
        {item.refill && <p className="flex items-start gap-2 rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-900"><CheckCircle2 size={15} className="mt-0.5 shrink-0" /><span><b>Next supply of a running treatment (supply {item.supplyRound}).</b> Only the hand-over is needed: call, schedule, payment, release and receipt. The medicine is not explained again. Once the patient has this medicine the PCC fills <b>its medicine start date</b> on the <Link to="/admin/medicine-explanations" className="font-semibold underline">Medicine Explanations</Link> page, and the treatment plan goes on from that day.</span></p>}
        {!focus && item.alerts.filter((a) => !a.text.startsWith('On hold')).map((a) => <p key={a.text} className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold ${a.type === 'danger' ? 'bg-[#8C3B2E]/10 text-[#8C3B2E]' : a.type === 'warning' ? 'bg-amber-50 text-amber-900' : 'bg-sky-50 text-sky-900'}`}><AlertTriangle size={15} />{a.text}</p>)}

        {/* The call with the patient comes first: the schedule below is fixed on a connected call. Calls (with follow-ups)
            are also logged while scheduling the delivery and on the dispatch / handover day, until that step is done. */}
        {focus && callStep && callFollowUp && <p className={`flex flex-wrap items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold ${callFollowUp.overdue ? (callFollowUp.lateDays ? 'bg-[#8C3B2E]/10 text-[#8C3B2E]' : 'bg-amber-50 text-amber-900') : 'bg-sky-50 text-sky-900'}`}><Clock3 size={15} />Follow-up call {callFollowUp.overdue ? 'due' : 'set for'} {poDateTime(callFollowUp.dueAt)}{callFollowUp.lateDays > 0 && <span className="rounded-full bg-[#8C3B2E] px-2 py-0.5 text-[11px] text-white">{lateText(callFollowUp.lateDays)}</span>}</p>}
        {open && (!focus || (callStep && focus.state !== 'done')) && <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => setQuick(focus ? CALL_STEP_FORM[focus.key] : 'log_call')}><PhoneCall size={14} />{callFollowUp ? 'Log follow-up call' : 'Log call'}</Button>
          {item.pcc?.assigned && !item.explanation.completedAt && !focus && <Button size="sm" variant="outline" onClick={() => setQuick('assign_pcc')}><Stethoscope size={14} />Change PCC</Button>}
        </div>}
        {(!focus || callStep) && <div>
          <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-charcoal/45">Calls with the patient{focus ? ` - ${CALL_STEP_NAME[focus.key]}` : ''}</p>
          {stepCalls.length ? (
            <ol className="relative space-y-2 border-l border-cardline pl-4">
              {stepCalls.map((c, i) => (
                <li key={i} className="relative text-sm">
                  <span className={`absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full ${c.outcome === 'connected' ? 'bg-emerald-600' : 'bg-amber-500'}`} />
                  <p className="font-semibold text-charcoal">{CALL[c.outcome]} <span className="font-normal text-charcoal/50">{poDateTime(c.at)} - {c.byName}</span>{!focus && c.step !== 'calls' && <span className="ml-1.5 rounded bg-[#F3EEE2] px-1.5 py-0.5 text-[10.5px] font-semibold text-charcoal/60">{CALL_STEP_NAME[c.step]}</span>}</p>
                  <p className="text-charcoal/75">{c.notes}</p>
                  {c.dueAt && <p className={`text-xs font-semibold ${c.lateDays ? 'text-[#8C3B2E]' : 'text-emerald-700'}`}>Follow-up of {poDateTime(c.dueAt)}: {c.lateDays ? `done ${lateText(c.lateDays)}` : 'done on time'}</p>}
                  {c.nextCallAt && <p className="text-xs font-semibold text-amber-800">Call again {poDateTime(c.nextCallAt)}</p>}
                </li>
              ))}
            </ol>
          ) : <p className="text-sm text-charcoal/50">No calls yet.</p>}
        </div>}

        {next ? (
          <div className="rounded-xl border-2 border-sage/40 bg-sage/5 p-3">
            {reschedule && <p className="mb-2 rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-900"><b>Change the schedule:</b> the date or self pickup / porter / courier can be changed until the medicine is handed over or dispatched.</p>}
            {PCC_FORMS.includes(next) ? <AssignPccForm item={item} onDone={done} /> : <ActionForm key={`${item.key}-${next}`} formKey={formKeyFor(next, item)} item={item} onDone={done} />}
          </div>
        ) : open && focus ? (work.wait && <p className="flex gap-2 rounded-lg bg-[#FBF7ED] px-3 py-2 text-sm text-charcoal/75"><Clock3 size={15} className="mt-0.5 shrink-0 text-sage" />{work.wait}</p>)
          : open && <p className="text-sm text-charcoal/65">{['contact', 'handover', 'treatment'].includes(item.group)
          ? <><b className="text-charcoal">{item.step.label}.</b> {item.step.waitText || ''}{item.nextAction === 'add_payment' ? ' Use "Add payment" in the Payments section, then verify it.' : ''}</>
          : <>The medicine is with Medicine Department. You can already log calls with the patient; the delivery and explanation schedule, payment and handover follow once it is released.</>}</p>}


        {!focus && <><div className="grid gap-x-6 sm:grid-cols-2">
          <Row label="Delivery mode" value={MODE_NAME[item.mode] || 'Not confirmed'} />
          <Row label="Estimated self pickup" value={poDateTime(item.visit.at)} />
          <Row label="Estimated delivery" value={poDateTime(item.deliveryPlan?.at)} />
          <Row label="Planned carrier" value={item.deliveryPlan?.courier} />
          <Row label={item.mode === 'porter' ? 'Porter' : 'Courier'} value={shipped ? [courier.courierPartner, courier.trackingNumber].filter(Boolean).join(' / ') : ''} />
          <Row label="Received by" value={courier?.receivedByName ? `${courier.receivedByName}, ${poDateTime(courier.deliveredAt)}` : ''} />
          <Row label="Medicine explanation" value={item.explanation.at ? `${poDateTime(item.explanation.at)}${item.explanation.mode ? ` (${item.explanation.mode})` : ''}${item.explanation.ackAt ? ' · seen by PCC' : ''}` : ''} />
          <Row label="PCC" value={item.assignments.assistantDoctor?.name ? `${item.assignments.assistantDoctor.name}${item.pcc?.assigned ? ` (assigned ${poDateTime(item.pcc.at)} by ${item.pcc.byName})` : ' (on the patient record - confirm or change at the PCC step)'}` : ''} />
        </div>
        {shipped && <><CompactAttachments files={courier.packageImages} label="Package" /><CompactAttachments files={courier.deliveryProofImages} label="Delivery proof" /></>}</>}

      </div>
      <Modal open={Boolean(quick)} onClose={() => setQuick(null)} title={quick ? (PCC_FORMS.includes(quick) ? 'Assign PCC (Patient Care Coordinator)' : FORMS[formKeyFor(quick, item)]?.title) : ''} className="max-w-lg">
        {PCC_FORMS.includes(quick) ? <AssignPccForm item={item} onDone={done} /> : quick && <ActionForm compact formKey={formKeyFor(quick, item)} item={item} onDone={done} onCancel={() => setQuick(null)} />}
      </Modal>
    </Section>
  );
}

export function PurchaseOrderView({ poId, showPatientLink = true }) {
  const { user } = useAuth();
  const role = user?.role;
  const canCreate = CREATE_ROLES.includes(role);
  const [po, setPo] = useStaleState(`purchase-order:${poId}`, null);
  const canVerify = VERIFY_ROLES.includes(role) && !po?.exceptionPayment?.pending;
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [payOpen, setPayOpen] = useState(false);
  const [balancePoOpen, setBalancePoOpen] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);
  const [adminEditOpen, setAdminEditOpen] = useState(false);
  // Admin undo of a timeline step (and every later one), with a reason.
  const [revert, setRevert] = useState(null);
  const [revertReason, setRevertReason] = useState('');
  const [reverting, setReverting] = useState(false);
  const runRevert = async () => {
    setReverting(true); setError('');
    try { const { data } = await api.post(`/purchase-orders/${po.id}/revert`, { step: revert.key, reason: revertReason }); setRevert(null); setRevertReason(''); done(data.purchaseOrder, `Reverted: ${revert.label}.`); }
    catch (err) { setError(err.response?.data?.message || 'Could not revert this step'); } finally { setReverting(false); }
  };
  const [busyPayment, setBusyPayment] = useState('');
  const [editingRequest, setEditingRequest] = useState(false);
  // Admin: delete this PO with everything on it (kept as a copy on the server).
  const navigate = useNavigate();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteReason, setDeleteReason] = useState('');
  const [deleting, setDeleting] = useState(false);
  const runDelete = async () => {
    setDeleting(true); setError('');
    try { await api.delete(`/purchase-orders/${po.id}`, { data: { reason: deleteReason } }); markPoDeleted(po.id); navigate('/admin/purchase-orders', { replace: true }); }
    catch (err) { setError(err.response?.data?.message || 'Could not delete the purchase order'); setDeleteOpen(false); } finally { setDeleting(false); }
  };
  // The timeline step shown on the right (null: follow the step the PO is on now).
  const [picked, setPicked] = useState(null);

  const load = useCallback(async () => {
    try { const { data } = await api.get(`/purchase-orders/${poId}`, { skipCache: true }); setPo(data.purchaseOrder); setError(''); }
    catch (err) { setError(err.response?.data?.message || 'Could not load the purchase order'); }
  }, [poId]);
  useEffect(() => { setPicked(null); load(); }, [load]);
  useEffect(() => { const timer = setInterval(load, 30000); window.addEventListener('focus', load); return () => { clearInterval(timer); window.removeEventListener('focus', load); }; }, [load]);
  useEffect(() => { if (!notice) return undefined; const t = setTimeout(() => setNotice(''), 6000); return () => clearTimeout(t); }, [notice]);
  useLiveEvent('medicine-job:changed', (payload) => { if (!payload || !po?.medicineJob || payload.id === po.medicineJob.id) load(); });

  // After an action the right side moves on to the step the PO is on now.
  const done = (next, message) => { setPo(next); setNotice(message); setPayOpen(false); setPicked(null); };
  // A PO still waiting for verification: In Transit checks the details and the payment right here, in one go.
  const verifyPoHere = async (payment) => {
    if (!window.confirm(`Verify ${po.poNumber}: the PO details and its payment(s) (${money(po.linkedPayment.pendingAmount || payment.amount)}) together?`)) return;
    setBusyPayment(payment.id); setError('');
    try {
      const together = 'Checked from the payment card (PO details and payment together)';
      if (!po.detailsVerifiedAt) await api.post(`/purchase-orders/${po.id}/verify-details`, { checks: [together] });
      const { data } = await api.post(`/purchase-orders/${po.id}/verify-payment`, { checks: [`${together}: payment proof of ${money(po.linkedPayment.pendingAmount || payment.amount)} matched`] });
      setPo(data.purchaseOrder); setPicked(null);
      setNotice(`${po.poNumber} verified with its payment.`);
    } catch (err) { setError(err.response?.data?.message || 'Could not verify'); await load(); } finally { setBusyPayment(''); }
  };
  const cancelPayment = async (payment) => {
    const reason = window.prompt(`Why is the payment of ${money(payment.amount)} cancelled? (e.g. duplicate entry)`);
    if (!reason?.trim()) return;
    setBusyPayment(payment.id); setError('');
    try { await api.patch(`/patients/${po.patientId}/stages/${po.phase}/payments/${payment.id}/cancel`, { reason: reason.trim() }); await load(); setNotice(`Payment of ${money(payment.amount)} cancelled.`); }
    catch (err) { setError(err.response?.data?.message || 'Could not cancel the payment'); } finally { setBusyPayment(''); }
  };
  const verifyPayment = async (payment) => {
    setBusyPayment(payment.id); setError('');
    try { await api.patch(`/patients/${po.patientId}/stages/${po.phase}/payments/${payment.id}/approve`); await load(); setNotice(`Payment of ${money(payment.amount)} verified in Phase ${po.phase} payments.`); }
    catch (err) { setError(err.response?.data?.message || 'Could not verify the payment'); } finally { setBusyPayment(''); }
  };
  // Brings a paused phase back: the admin restores a removed one, In Transit resumes one on hold.
  const resumePhase = async (how) => {
    setError('');
    try {
      if (how === 'restore') await api.post(`/transit/${po.patientId}/${po.phase}/restore`);
      else await api.patch(`/transit/${po.patientId}/${po.phase}`, { action: 'resume' });
      await load(); setNotice(how === 'restore' ? `Phase ${po.phase} is back in In Transit.` : `Phase ${po.phase} resumed.`);
    } catch (err) { setError(err.response?.data?.message || 'Could not bring the phase back'); }
  };
  const activatePhase = async () => {
    if (!window.confirm(`Make Phase ${po.phase} the current phase of ${po.patientName}?`)) return;
    try { const { data } = await api.post(`/purchase-orders/${po.id}/activate-phase`); done(data.purchaseOrder, `Phase ${po.phase} is now the current phase.`); }
    catch (err) { setError(err.response?.data?.message || 'Could not change the phase'); }
  };

  if (!po) return error ? <ErrorText>{error}</ErrorText> : <p className="p-6 text-center text-sm text-charcoal/55">Loading purchase order...</p>;
  const status = PO_STATUS[po.status] || PO_STATUS.pending;
  const med = po.medicine;
  let next = null;
  if (po.status === 'pending' && canVerify) next = <VerifyPanel po={po} onDone={done} />;
  else if (po.status === 'pending' && !po.detailsVerified && canCreate) next = <EditRejectedForm po={po} onDone={done} />;
  else if (po.status === 'rejected' && canCreate) next = <EditRejectedForm po={po} onDone={done} />;
  else if (po.canRequestMedicine && canVerify) next = <MedicineRequestForm po={po} onDone={done} />;
  const waiting = !next && !med && po.step.state !== 'done' && (
    <div className="flex gap-3"><Clock3 size={20} className="mt-0.5 shrink-0 text-sage" /><div><h3 className="text-base font-bold text-charcoal">{po.step.label}</h3><p className="text-sm text-charcoal/65">{po.step.waitText || po.requestBlockedReason || 'Waiting for the next team.'}</p></div></div>
  );
  const showHandover = TRANSIT_ROLES.includes(role) && med && med.status !== 'cancelled' && po.isPhaseCurrentRequest;
  const myTurn = roleAllowed(po.actionBy || [], role);
  // Timeline as a filter: the chosen step (default: the step the PO is on now) decides what the right side shows.
  // After the split each track has its own "now" step: open the one that is this role's work.
  const mine = (po.openSteps || []).find((s) => roleAllowed(s.actionBy, role));
  const currentKey = mine?.key || po.steps.find((s) => s.state === 'current' || s.state === 'failed')?.key || 'all';
  const track = medicineTrack(po.steps, po.medicineJob);
  const stepOf = (key) => track.find((s) => s.key === key) || po.steps.find((s) => s.key === key);
  const selected = picked && (picked === 'all' || stepOf(picked)) ? picked : currentKey;
  const selectedStep = stepOf(selected);
  const show = (part) => selected === 'all' || (STEP_SECTIONS[selected.startsWith('job:') ? 'ready' : selected] || []).includes(part);
  // The step the action box (verify / edit / request form, or "waiting for") belongs to.
  const actionKey = next ? (po.status === 'pending' ? (po.detailsVerified ? 'payment' : 'details') : po.status === 'rejected' ? 'details' : 'requested') : po.step.key;
  // "Waiting for ..." is already said by the step header, so it shows on its own only under "All details".
  const showAction = next ? selected === 'all' || selected === actionKey : waiting && selected === 'all';
  const canRevert = isAdminLike(role) && !['rejected', 'cancelled'].includes(po.status);

  return (
    <div className="po-compact space-y-3">
      <header className="flex flex-wrap items-center gap-3 rounded-[14px] border border-[#E8DFCB] bg-white px-4 py-3.5 sm:px-[18px]">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#E9EFE9] font-display text-[11px] font-extrabold text-sage" aria-hidden="true">PO</span>
        <div className="min-w-0 flex-1 basis-[calc(100%-56px)] sm:basis-auto">
          <div className="flex flex-wrap items-center gap-2"><h1 className="font-mono text-[17px] font-bold text-charcoal">{po.poNumber}</h1><Badge tone={status.tone}>{po.status === 'pending' && po.detailsVerified ? 'Details verified - payment pending' : status.label}</Badge>{po.supplyLabel && <Badge tone="teal">{po.supplyLabel}</Badge>}{po.refill && <Badge tone="purple">Next supply · treatment running</Badge>}{po.ageBand && <Badge tone="amber">{ageBandLabel(po.ageBand)}</Badge>}{po.previousPo && (po.previousPo.id ? <Link to={`/admin/purchase-orders/${po.previousPo.id}`} className="rounded-full bg-sky-50 px-2.5 py-0.5 text-[11px] font-bold text-sky-900 hover:underline">Balance of {po.previousPo.poNumber}</Link> : <span className="text-xs font-semibold text-sky-900">balance of {po.previousPo.poNumber}</span>)}{po.carriedForward && <Link to={`/admin/purchase-orders/${po.carriedForward.id}`} className="rounded-full bg-violet-50 px-2.5 py-0.5 text-[11px] font-bold text-violet-900 hover:underline">Rs {Number(po.carriedForward.amount).toLocaleString('en-IN')} carried to {po.carriedForward.poNumber}</Link>}</div>
          <p className="mt-0.5 text-[12.5px] text-charcoal/65"><b className="text-charcoal">{po.patientName}</b> · {po.patientCode} · Phase {po.phase}{po.currentStage === po.phase ? ' (current)' : ` · current is Phase ${po.currentStage}`} · <b className="text-charcoal">{money(po.amount)}</b>{po.guardianName ? ` · ${po.guardianName}` : ''}</p>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          {myTurn && <button type="button" onClick={() => setPicked(null)} title="Show this step" className="inline-flex items-center gap-1.5 rounded-full border border-[#FDBA74] bg-[#FFF1E6] px-3 py-1.5 text-[11.5px] font-bold text-[#C2410C] hover:border-[#F97316]"><span className="h-2 w-2 rounded-full bg-[#F97316]" aria-hidden="true" />Your action · {(mine || po.step).label}</button>}
          <Button size="sm" variant="outline" onClick={() => navigate(`/admin/team-chat?po=${po.id}`)} title="Ask someone about this PO (medicine overdue, payment, delivery...) - goes to one person with the patient and PO details"><MessageCircle size={14} />Raise query</Button>
          {po.patientPhone && <a href={`tel:${po.patientPhone}`}><Button size="sm" variant="outline"><Phone size={14} />{po.patientPhone}</Button></a>}
          {showPatientLink && <Link to={`/admin/patients/${po.patientId}`}><Button size="sm" variant="outline"><ExternalLink size={14} />Patient</Button></Link>}
          {canVerify && po.status === 'verified' && po.currentStage !== po.phase && <Button size="sm" variant="outline" onClick={activatePhase}><Layers size={14} />Make Phase {po.phase} current</Button>}
          {canCreate && po.status === 'verified' && !po.carriedForward && Number(po.poPayment?.remaining) > 0 && <Button size="sm" variant="outline" onClick={() => setBalancePoOpen(true)} title="A new PO whose value is this PO's unpaid balance (e.g. the next months of medicine)"><Plus size={14} />New PO for the balance</Button>}
          {role === ROLES.ADMIN && <Button size="sm" variant="outline" className="border-[#8C3B2E]/40 text-[#8C3B2E] hover:bg-[#8C3B2E]/5" onClick={() => { setDeleteReason(''); setDeleteOpen(true); }}><Trash2 size={14} />Delete PO</Button>}
        </div>
      </header>
      {po.knownPerson && <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900"><b>Known person</b> (patient tag): payment waived - the medicine goes on to release and handover without waiting for a payment.</div>}
      {po.exceptionPayment && <div className={`rounded-lg border p-3 text-sm ${po.exceptionPayment.pending ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-emerald-200 bg-emerald-50 text-emerald-900'}`}>
        {po.exceptionPayment.pending ? <>Exception payment: waiting for the Doctor's (or Admin's) approval before the next PO step. {(role === ROLES.DOCTOR || role === ROLES.ADMIN) && <button type="button" className="font-semibold underline" onClick={() => setPicked('exception')}>Approve it in step 2</button>}</> : <>Exception payment approved by {po.exceptionPayment.approvedByName} · {poDateTime(po.exceptionPayment.approvedAt)}</>}
      </div>}
      <details className="rounded-[14px] border border-[#E8DFCB] bg-white px-4 py-2.5" open={(po.patientDocuments || []).length > 0}>
        <summary className="cursor-pointer text-sm font-bold text-charcoal">Patient file (Records Room) · {(po.patientDocuments || []).length ? `${po.patientDocuments.length} document${po.patientDocuments.length === 1 ? '' : 's'}` : 'not scanned yet'}</summary>
        <PatientFile documents={po.patientDocuments || []} className="mt-2" />
      </details>
      {(po.phaseHold || po.phaseRemoved) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-orange-300 bg-orange-50 px-3 py-2 text-sm font-semibold text-orange-900">
          <span className="flex items-center gap-2"><AlertTriangle size={15} />{po.requestBlockedReason || `Phase ${po.phase} is ${po.phaseRemoved ? 'removed from In Transit' : 'on hold'}.`}</span>
          {po.phaseRemoved ? isAdminLike(role) && <Button size="sm" onClick={() => resumePhase('restore')}><RotateCcw size={14} />Restore to In Transit</Button>
            : TRANSIT_ROLES.includes(role) && <Button size="sm" onClick={() => resumePhase('resume')}><PlayCircle size={14} />Resume</Button>}
        </div>
      )}
      <ErrorText>{error}</ErrorText>
      {notice && <p className="flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800"><CheckCircle2 size={15} />{notice}</p>}

      <PoPipelineBoxes groups={po.groups} steps={po.steps} selected={selected} onSelect={setPicked} />

      <div className="grid items-start gap-3.5 xl:grid-cols-[minmax(0,460px)_minmax(0,1fr)]">
        <div className="hidden xl:sticky xl:top-3 xl:block xl:max-h-[calc(100vh-1.5rem)] xl:overflow-y-auto">
          <Section title="Timeline" icon={Clock3} action={<span className="text-[11.5px] font-medium text-charcoal/60">{po.steps.filter((s) => s.state === 'done').length} of {po.steps.length} done</span>}>
            <button type="button" aria-pressed={selected === 'all'} onClick={() => setPicked('all')} className={`mb-3 flex w-full items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold ${selected === 'all' ? 'border-sage bg-sage text-white' : 'border-cardline bg-white text-sage hover:border-sage/60'}`}><Layers size={13} />All details</button>
            <PoTimeline steps={po.steps} job={po.medicineJob} selected={selected} onSelect={setPicked} onRevert={canRevert ? setRevert : undefined} />
          </Section>
        </div>
        <div className="min-w-0 space-y-3.5">
          <div className="xl:hidden"><PoStepStrip steps={po.steps.flatMap((s) => s.key === 'ready' && track.some((entry) => entry.auxiliary) ? [s, ...track.filter((entry) => entry.auxiliary)] : [s])} selected={selected} onSelect={setPicked} /></div>
          {selectedStep ? <StepHeader step={selectedStep} total={po.steps.length} onAll={() => setPicked('all')} onRevert={canRevert ? setRevert : undefined} po={po} /> : <p className="rounded-lg bg-[#FBF7ED] px-3 py-2 text-xs text-charcoal/70">Showing every detail of this PO. Click a step in the timeline to see only that step.</p>}
          {po.medicineJob && (selected === 'all' || selected === 'job:box-receipt') && <Section title="Receive medicine box" icon={Truck} action={<Link to={`/admin/medicine-jobs/${po.medicineJob.id}`} className={smallLink}><ExternalLink size={13} />Open in fulfilment</Link>}><MedicineBoxReceipt job={po.medicineJob} readOnly /></Section>}
          {/* Step 2 open: the exception payment is approved right here (Doctor / Admin). */}
          {selectedStep?.key === 'exception' && po.exceptionPayment?.pending && (
            <Section title="To complete this step" icon={ShieldCheck} className="border-2 border-[#FDBA74]">
              {role === ROLES.DOCTOR || role === ROLES.ADMIN
                ? <ExceptionApprove po={po} onApproved={(next) => done(next, 'Exception payment approved - the PO goes on to verification.')} />
                : <p className="text-sm text-charcoal/70">The Doctor or the Admin approves this exception payment (here, or on the Exception Payment page).</p>}
            </Section>
          )}
          {/* An open "Full payment verified": exactly what is left - each pending payment to verify, or the balance to collect. */}
          {selectedStep?.key === 'fullpay' && selectedStep.state !== 'done' && (
            <Section title="To complete this step" icon={IndianRupee} className="border-2 border-[#FDBA74]">
              <div className="space-y-2.5">
                {(po.phasePendingPayments || []).length > 0 && <p className="text-sm text-charcoal/75">{po.phasePendingPayments.length === 1 ? 'This payment is' : `These ${po.phasePendingPayments.length} payments are`} still pending in Phase {po.phase}. Verify {po.phasePendingPayments.length === 1 ? 'it' : 'each'} after matching the proof, or cancel a wrong / duplicate entry.</p>}
                {(po.phasePendingPayments || []).map((p) => (
                  <div key={p.id} className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm">
                    <div className="min-w-0">
                      <p className="font-semibold text-charcoal">{money(p.amount)}{p.cardCharge > 0 && <span className="ml-1.5 whitespace-nowrap rounded-full bg-[#FBF3DC] px-2 py-0.5 text-[11px] font-semibold text-[#7A5A12]">+ {cardChargeLabel(p)}</span>} <span className="font-normal text-charcoal/60">{p.mode === 'split' ? p.modeLabel : p.mode === 'cash' ? `Cash${p.receivedBy ? ` - ${p.receivedBy}` : ''}` : `${p.paidByCard ? 'Card' : 'Online'}${p.utr ? ` - ${p.paidByCard ? 'Ref' : 'UTR'} ${p.utr}` : ''}`}</span></p>
                      <p className="text-xs text-charcoal/55">{[day(p.date), p.bank, p.recordedByName && `added by ${p.recordedByName}`, p.onThisPo ? 'on this PO' : 'phase payment (not on this PO)'].filter(Boolean).join(' · ')}</p>
                      {p.notes && <p className="text-xs text-charcoal/60">{p.notes}</p>}
                      <CompactAttachments files={p.files} label="Payment proof" />
                    </div>
                    {canVerify && <div className="flex shrink-0 gap-1.5">
                      <Button size="sm" disabled={busyPayment === p.id} onClick={() => verifyPayment(p)}><Check size={14} />{busyPayment === p.id ? 'Saving...' : 'Verify'}</Button>
                      <Button size="sm" variant="outline" disabled={busyPayment === p.id} onClick={() => cancelPayment(p)}><X size={14} />Cancel</Button>
                    </div>}
                  </div>
                ))}
                <PoSignedTick po={po} onDone={async (message) => { await load(); setNotice(message); }} />
                {Number(po.poPayment.remaining) > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#FFF1E6] px-3 py-2 text-sm">
                    <span className="font-semibold text-[#C2410C]">Balance {money(po.poPayment.remaining)} on this PO{(po.phasePendingPayments || []).length ? ' after the pending ones' : ''}. Not needed to send this medicine: it can be collected now or on a new PO made from this one (the next months).</span>
                    {canCreate && <Button size="sm" onClick={() => setPayOpen(true)}><Plus size={14} />Add payment</Button>}
                  </div>
                )}
              </div>
            </Section>
          )}
          {showAction && <div className={`rounded-[14px] p-4 sm:p-[18px] ${myTurn ? 'border-2 border-[#FDBA74] bg-gradient-to-b from-[#FFF7ED] to-white' : 'border border-[#E8DFCB] bg-gradient-to-b from-[#F3F6F2] to-white'}`}>{next || waiting}</div>}
          {show('final') && QC_ROLES.includes(role) && po.medicineJob?.currentKey === 'qc' && po.medicineJob.status === 'open' && !po.medicineJob.hold && (selected === 'all' || selected === 'job:qc' || selected === currentKey) && <QualityCheckPanel key={po.medicineJob.id} po={po} onDone={async (message) => { await load(); setNotice(message); }} />}
          {/* In Transit's medicine release request, right after "Verify payment" (the fulfilment job's release request). */}
          {show('release') && po.medicineJob && (selected === 'release_request' || po.medicineJob.releaseRequest) && (
            <Section title="Request medicine release" icon={Truck} className={selectedStep?.key === 'release_request' && selectedStep.state !== 'done' ? 'border-2 border-[#FDBA74]' : ''} action={<Link to={`/admin/medicine-jobs/${po.medicineJob.id}`} className={smallLink}><ExternalLink size={13} />Open in fulfilment</Link>}>
              <MedicineReleaseFlow key={po.medicineJob.id} job={po.medicineJob} onSaved={async () => { await load(); }} />
            </Section>
          )}
          {show('handover') && showHandover && (selected === 'all' || selectedStep?.state === 'current' || (selectedStep?.key === 'scheduled' && !['dispatched', 'delivered'].includes(po.handover?.courier?.status))) && <HandoverPanel po={po} step={selectedStep} onChanged={load} />}
          {selected === 'created' && po.source === 'conversion' && <Suspense fallback={<p className="py-6 text-center text-sm text-charcoal/55">Loading post-counselling record...</p>}><PoPostCounselling poId={po.id} /></Suspense>}
          {show('patient') && <Section title="Patient" icon={UserRound}>
            <Row label="Name" value={po.patientName} />
            <Row label="Patient ID" value={po.patientCode} />
            <Row label="Age" value={po.patientAge} />
            <Row label="Father / mother / relative" value={po.guardianName} />
            <Row label="Phone" value={po.patientPhone} />
            <Row label="Other number" value={po.alternateNumber} />
            <Row label="Address" value={po.address} />
            <Row label="Patient approval" value={po.approvalStatus === 'approved' ? 'Approved' : 'Pending'} />
          </Section>}
          {show('po') && <Section title="Purchase order" icon={FileText} action={<span className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">{role === ROLES.ADMIN && !['cancelled', 'rejected'].includes(po.status) && <button type="button" className={smallLink} onClick={() => setAdminEditOpen(true)} title="The Admin can change the PO value, the treatment name, the notes and the PO paper at any step"><Pencil size={13} />Edit PO</button>}{roleAllowed([ROLES.ADMIN, ROLES.POST_COUNSELOR], role) && po.status !== 'cancelled' && (!po.medicine || ['requested', 'cancelled'].includes(po.medicine.status)) && <button type="button" className={smallLink} onClick={() => setPlanOpen(true)}><Pencil size={13} />Change plan</button>}</span>}>
            <div className="grid gap-x-6 sm:grid-cols-2">
              <Row label="PO number" value={po.poNumber} />
              <Row label="Phase" value={`Phase ${po.phase}`} />
              <Row label="Medicine supply" value={po.supplyLabel || 'Not selected yet'} />
              <Row label="Age group" value={ageBandLabel(po.ageBand)} />
              <Row label="PO value" value={money(po.amount)} />
              <Row label="Treatment / package" value={po.packageName} />
              <Row label="Ready expected" value={po.medicineReadyDate ? <span className="inline-flex flex-wrap items-center gap-1.5">{day(po.medicineReadyDate)}{po.fixedPlan?.readyDate && <span className="text-[11px] text-charcoal/55">(fixed by post counselling)</span>}</span> : ''} />

              <Row label="Created" value={`${poDateTime(po.createdAt)}${po.createdByName ? ` by ${po.createdByName}` : ''}`} />
              <Row label="Details verified" value={po.detailsVerifiedAt ? `${poDateTime(po.detailsVerifiedAt)} by ${po.detailsVerifiedByName}` : ''} />
              <Row label="Payment verified" value={po.paymentVerifiedAt ? `${poDateTime(po.paymentVerifiedAt)} by ${po.paymentVerifiedByName}` : ''} />
            </div>
            {po.notes && <Row label="Notes" value={po.notes} />}
            {(po.adminEdits || []).length > 0 && (
              <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2">
                <p className="text-[11px] font-bold uppercase tracking-wide text-amber-900">Changed by the Admin</p>
                <ul className="mt-1 space-y-1.5">{po.adminEdits.map((e) => (
                  <li key={`${e.at}-${e.reason}`} className="text-xs text-charcoal/80">
                    <b className="text-charcoal">{e.changes.map((c) => `${c.label}: ${c.from} → ${c.to}`).join(' · ')}</b>
                    <span className="block text-charcoal/60">{e.reason} · {e.byName}{e.byRole === 'superadmin' ? ' (Super Admin)' : ''}, {poDateTime(e.at)}</span>
                  </li>
                ))}</ul>
              </div>
            )}
            {po.delay && <div className="mt-3"><p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-charcoal/45">Delays</p><DelayTable delay={po.delay} /></div>}
            <CompactAttachments files={po.paperImages} label="PO paper" className="mt-2" />
            <div className="mt-4 border-t border-cardline pt-3"><p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-charcoal/45">PO paper as filled</p><PaperDetails po={po} /></div>
          </Section>}
          {show('payments') && <Section title="Payments on this PO" icon={IndianRupee} action={canCreate && !['rejected', 'cancelled'].includes(po.status) && <button type="button" className={smallLink} onClick={() => setPayOpen(true)}><Plus size={13} />Add payment</button>}>
            <div className="mb-3 grid grid-cols-3 gap-2">
              <div className="rounded-[10px] bg-[#F6F0E3] px-3 py-2.5"><p className="text-[11px] text-charcoal/60">PO value</p><p className="font-display text-[14px] font-extrabold sm:text-[16px] text-charcoal">{money(po.poPayment.totalAmount)}</p></div>
              <div className="rounded-[10px] bg-[#E6F2EA] px-3 py-2.5"><p className="text-[11px] text-[#1F6B41]">Paid on this PO</p><p className="font-display text-[14px] font-extrabold sm:text-[16px] text-[#1F6B41]">{money(po.poPayment.amountPaid)}</p></div>
              <div className={`rounded-[10px] px-3 py-2.5 ${Number(po.poPayment.remaining) > 0 ? 'bg-[#FFF1E6]' : 'bg-[#F3EEE2]'}`}><p className={`text-[11px] ${Number(po.poPayment.remaining) > 0 ? 'text-[#C2410C]' : 'text-charcoal/60'}`}>Balance on this PO</p><p className={`font-display text-[14px] font-extrabold sm:text-[16px] ${Number(po.poPayment.remaining) > 0 ? 'text-[#C2410C]' : 'text-charcoal'}`}>{money(po.poPayment.remaining)}</p></div>
            </div>
            <p className="mb-2 rounded-lg bg-[#FBF7ED] px-3 py-2 text-xs text-charcoal/70">These payments are saved in the patient's <b>Phase {po.phase}</b> payments, next to any earlier payments of that phase.</p>
            <Row label="Verified on this PO" value={money(po.linkedPayment.verifiedAmount)} />
            <Row label="Pending verification" value={po.linkedPayment.pendingCount ? `${money(po.linkedPayment.pendingAmount)} (${po.linkedPayment.pendingCount})` : ''} />
            <Row label={`Whole Phase ${po.phase} (all its POs): total / paid / balance`} value={`${money(po.phasePayment.totalAmount)} / ${money(po.phasePayment.amountPaid)} / ${money(po.phasePayment.remaining)}`} />
            {po.poPayment.otherPos?.length > 0 && <Row label="Other POs in this phase (paid on their own)" value={po.poPayment.otherPos.join(', ')} />}
            {po.payments.length ? (
              <ul className="mt-3 divide-y divide-cardline rounded-lg border border-cardline">
                {po.payments.map((p) => (
                  <li key={p.id} className="flex items-start justify-between gap-2 px-3 py-2 text-sm">
                    <div className="min-w-0">
                      <p className="font-semibold text-charcoal">{money(p.amount)}{p.cardCharge > 0 && <span className="ml-1.5 whitespace-nowrap rounded-full bg-[#FBF3DC] px-2 py-0.5 text-[11px] font-semibold text-[#7A5A12]">+ {cardChargeLabel(p)}</span>} <span className="font-normal text-charcoal/55">{p.mode === 'split' ? p.modeLabel : p.mode === 'cash' ? `Cash${p.receivedBy ? ` - ${p.receivedBy}` : ''}` : `${p.paidByCard ? 'Card' : 'Online'}${p.utr ? ` - ${p.paidByCard ? 'Ref' : 'UTR'} ${p.utr}` : ''}${p.transactionId ? ` · Txn ${p.transactionId}` : ''}`}</span></p>
                      <p className="text-xs text-charcoal/50">{day(p.date)}{p.bank ? ` · ${p.bank}` : ''}{p.recordedByName ? ` · by ${p.recordedByName}` : ''}{p.approvedByName ? ` · verified by ${p.approvedByName}` : ''}</p>
                      {p.notes && <p className="text-xs text-charcoal/55">{p.notes}</p>}
                      <CompactAttachments files={p.files} label="Payment proof" />
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${p.status === 'approved' ? 'bg-emerald-100 text-emerald-800' : p.status === 'pending' ? 'bg-amber-100 text-amber-900' : 'bg-gray-100 text-charcoal/50'}`}>{p.status === 'approved' ? 'Verified' : p.status === 'pending' ? 'Pending' : 'Cancelled'}</span>
                      {canVerify && p.status === 'pending' && po.status === 'pending' && <button type="button" className="rounded-md bg-sage px-2 py-1 text-xs font-semibold text-white hover:bg-sage/90 disabled:opacity-50" disabled={busyPayment === p.id} onClick={() => verifyPoHere(p)}>{busyPayment === p.id ? 'Verifying...' : 'Verify PO & payment'}</button>}
                      {canVerify && p.status === 'pending' && po.status === 'verified' && <button type="button" className="text-xs font-semibold text-sage hover:underline disabled:opacity-50" disabled={busyPayment === p.id} onClick={() => verifyPayment(p)}>{busyPayment === p.id ? 'Verifying...' : 'Verify'}</button>}
                    </div>
                  </li>
                ))}
              </ul>
            ) : <p className="mt-2 text-sm text-charcoal/50">No payment recorded on this PO.</p>}
          </Section>}

          {show('medicine') && <Section title="Medicine request" icon={Pill} action={med?.status === 'requested' && canVerify && !editingRequest && <button type="button" className={smallLink} onClick={() => setEditingRequest(true)}><Pencil size={13} />{po.medicineJob?.returned ? 'Correct & send again' : 'Edit request'}</button>}>
            {med?.status === 'requested' && po.medicineJob?.returned && (
              <div className="mb-2 rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-3 py-2 text-sm text-[#7F1D1D]">
                <p className="font-bold">Sent back by {po.medicineJob.returned.byName} (Medicine Dept) · {poDateTime(po.medicineJob.returned.at)}</p>
                <p className="mt-0.5 whitespace-pre-wrap">{po.medicineJob.returned.reason}</p>
                <p className="mt-1 text-xs text-[#991B1B]">Correct the request (or answer in the notes) and save: it goes back to the Medicine Department to accept.</p>
              </div>
            )}
            {med && editingRequest && med.status === 'requested' ? <MedicineRequestForm po={po} edit onCancel={() => setEditingRequest(false)} onDone={(next, message) => { setEditingRequest(false); done(next, message); }} /> : med ? <>
              {med.status === 'requested' && <p className="mb-2 text-xs text-charcoal/60">Can be edited until Medicine Department accepts it.</p>}
              {(po.events || []).some((e) => e.action === 'Medicine request edited') && (
                <div className="mb-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  <p className="font-bold">Edited after it was sent</p>
                  <ul className="mt-1 space-y-1">{(po.events || []).filter((e) => e.action === 'Medicine request edited').reverse().map((e, i) => <li key={i}><span className="font-semibold">{e.details}</span><span className="block text-amber-900/70">by {e.byName} · {poDateTime(e.at)}</span></li>)}</ul>
                </div>
              )}
              <span className={`mb-2 inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold ${['made', 'sent_to_courier'].includes(med.status) ? 'bg-emerald-100 text-emerald-800' : med.status === 'cancelled' ? 'bg-[#8C3B2E]/10 text-[#8C3B2E]' : 'bg-amber-100 text-amber-900'}`}>{MED_STATUS[med.status] || med.status}</span>
              <Row label="Category" value={med.caseCategory} />
              <Row label="Medicines" value={med.medicines} />
              <Row label="Ready by" value={med.readyByDate ? `${day(med.readyByDate)} · ${po.fixedPlan?.readyDate ? 'fixed by post counselling' : `filled by ${med.readyBySetByName || med.requestedByName || 'In Transit'}`}` : ''} />
              <Row label="Requested" value={[poDateTime(med.requestedAt), med.requestedByName && `by ${med.requestedByName}`].filter(Boolean).join(' ')} />
              <Row label="Notes" value={med.notes} />
              <Row label="Cancelled" value={med.cancelReason} />
              <PatientFile documents={po.patientDocuments || []} className="mt-2" />
              {/* Prescriptions uploaded with older requests stay visible. */}
              <CompactAttachments files={med.prescriptionFiles} label="Prescription (older request)" />
              <CompactAttachments files={med.medicineImages} label="Medicine photos" />
            </> : <p className="text-sm text-charcoal/60">{po.canRequestMedicine ? 'Not requested yet - use the form above.' : po.requestBlockedReason || 'Not requested yet.'}</p>}
          </Section>}

          {show('job') && po.medicineJob && (
            <Section title="Medicine Department progress" icon={Pill} action={<span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${po.medicineJob.hold ? 'bg-[#8C3B2E]/10 text-[#8C3B2E]' : po.medicineJob.status === 'released' ? 'bg-emerald-100 text-emerald-800' : 'bg-sage/10 text-sage'}`}>{po.medicineJob.hold ? `On hold: ${po.medicineJob.hold.reason}` : po.medicineJob.currentLabel}</span>}>
              <div className="mb-1 grid gap-1" style={{ gridTemplateColumns: `repeat(${po.medicineJob.stages.length || 12}, minmax(0, 1fr))` }} aria-hidden="true">{po.medicineJob.stages.map((s) => <span key={s.key} className={`h-1.5 rounded-full ${s.state === 'done' ? 'bg-[#2F8F5B]' : s.state === 'current' ? 'bg-[#F97316]' : 'bg-[#EFE3CF]'}`} />)}</div>
              <p className="mb-3 text-[11.5px] text-charcoal/60">{po.medicineJob.stages.filter((s) => s.state === 'done').length} of {po.medicineJob.stages.length} stages done · {po.medicineJob.progress}%</p>
              <ol className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
                {po.medicineJob.stages.map((s) => (
                  <li key={s.key} className={`flex items-start gap-2 rounded-md px-1 text-sm ${selectedStep?.jobStage?.key === s.key ? 'bg-sage/10 ring-1 ring-sage' : ''}`}>
                    <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[10px] font-bold ${s.state === 'done' ? 'border-[#2F8F5B] bg-[#2F8F5B] text-white' : s.state === 'current' ? 'border-[#F97316] bg-[#F97316] text-white' : 'border-[#DED2BD] text-charcoal/45'}`}>{s.state === 'done' ? <Check size={11} /> : s.n}</span>
                    <span className="min-w-0"><span className={s.state === 'todo' ? 'text-charcoal/45' : 'font-semibold text-charcoal'}>{s.label}</span>{s.state === 'done' && <span className="block text-xs text-charcoal/50">{s.doneByName} · {poDateTime(s.doneAt)}</span>}{s.state === 'current' && <span className="block text-xs font-bold text-[#C2410C]">In progress</span>}</span>
                  </li>
                ))}
              </ol>
              {TRANSIT_ROLES.includes(role) || [ROLES.DOCTOR].includes(role) ? <Link to={`/admin/medicine-jobs/${po.medicineJob.id}`} className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-sage hover:underline"><ExternalLink size={13} />Open the job</Link> : null}
            </Section>
          )}
          {(selected === 'all' || show('medicine') || show('handover') || show('job')) && <ChatQueries poId={po.id} patient={{ id: po.patientId, patientName: po.patientName, patientCode: po.patientCode }} />}
          {selected === 'all' && po.events?.length > 0 && (
            <Section title="Activity" icon={Clock3}>
              <ol className="space-y-2">{po.events.map((e, i) => <li key={i} className="flex gap-3 text-sm"><span className="w-28 shrink-0 text-xs text-charcoal/45">{poDateTime(e.at)}</span><span className="min-w-0"><b className="font-semibold text-charcoal">{e.action}</b>{e.details ? <span className="text-charcoal/70"> - {e.details}</span> : ''} <span className="text-xs text-charcoal/45">· {e.byName}</span></span></li>)}</ol>
            </Section>
          )}
        </div>
      </div>
      {planOpen && <PlanEditModal po={po} onClose={() => setPlanOpen(false)} onDone={done} />}
      {adminEditOpen && <AdminEditModal po={po} onClose={() => setAdminEditOpen(false)} onDone={done} />}
      {balancePoOpen && <CreatePurchaseOrderModal open patient={{ id: po.patientId, patientName: po.patientName, currentStage: po.phase, isActive: true }} fromPoId={po.id} onClose={() => setBalancePoOpen(false)} onCreated={(created) => { setBalancePoOpen(false); navigate(`/admin/purchase-orders/${created.id}`); }} />}
      {payOpen && <AddPaymentModal po={po} open={payOpen} onClose={() => setPayOpen(false)} onDone={done} />}
      <Modal open={deleteOpen} onClose={() => !deleting && setDeleteOpen(false)} title={`Delete ${po.poNumber}`} className="max-w-lg">
        <div className="space-y-3">
          <p className="text-sm text-charcoal/75">This removes the purchase order and everything on it from {po.patientName}'s Phase {po.phase}:</p>
          <ul className="space-y-1 rounded-lg border border-[#8C3B2E]/30 bg-[#8C3B2E]/5 px-3 py-2 text-sm text-charcoal">
            <li className="flex gap-2"><Trash2 size={13} className="mt-1 shrink-0 text-[#8C3B2E]" />The PO {po.poNumber} ({money(po.amount)}) and its paper</li>
            {po.medicine && <li className="flex gap-2"><Trash2 size={13} className="mt-1 shrink-0 text-[#8C3B2E]" />Its medicine request{po.medicineJob ? ' and the Medicine Department job (stock used in preparation goes back to Stocks)' : ''}</li>}
            {po.medicine && po.isPhaseCurrentRequest && <li className="flex gap-2"><Trash2 size={13} className="mt-1 shrink-0 text-[#8C3B2E]" />The In Transit handover of it (schedule, PCC, dispatch, receipt)</li>}
            {po.payments.length > 0 && <li className="flex gap-2"><Trash2 size={13} className="mt-1 shrink-0 text-[#8C3B2E]" />{po.payments.length} payment{po.payments.length === 1 ? '' : 's'} on this PO ({money(po.payments.reduce((s, p) => s + p.amount, 0))}) from Phase {po.phase} payments - the phase paid / balance change</li>}
          </ul>
          <p className="text-xs text-charcoal/60">A full copy is kept on the server, so it can be put back if this was a mistake. The patient's activity shows who deleted it and why.</p>
          <FieldLabel label="Why is this purchase order deleted?" required><input className={poInput} value={deleteReason} onChange={(e) => setDeleteReason(e.target.value)} placeholder="e.g. Created twice by mistake" /></FieldLabel>
          <div className="flex gap-2"><Button className="bg-[#8C3B2E] hover:bg-[#7a3226]" disabled={deleting || !deleteReason.trim()} onClick={runDelete}><Trash2 size={14} />{deleting ? 'Deleting...' : 'Delete purchase order'}</Button><Button variant="outline" disabled={deleting} onClick={() => setDeleteOpen(false)}>Cancel</Button></div>
        </div>
      </Modal>
      <Modal open={Boolean(revert)} onClose={() => !reverting && setRevert(null)} title={revert ? `Revert "${revert.label}"` : ''} className="max-w-lg">
        {revert && (() => {
          const order = po.revertOrder || po.steps.map((s) => s.key);
          const undone = po.steps.filter((s) => s.state === 'done' && order.indexOf(s.key) >= order.indexOf(revert.key) && order.includes(s.key));
          return (
            <div className="space-y-3">
              <p className="text-sm text-charcoal/75">Steps are in order, so this step and every step done after it go back. What was recorded is kept with the PO (nothing is lost); stock drawn for preparation returns to Stocks; verified payments go back to pending.</p>
              <ul className="rounded-lg border border-[#8C3B2E]/30 bg-[#8C3B2E]/5 px-3 py-2 text-sm">{[...undone].reverse().map((s) => <li key={s.key} className="flex gap-2"><RotateCcw size={13} className="mt-1 shrink-0 text-[#8C3B2E]" /><span><b>{s.label}</b>{s.by ? <span className="text-charcoal/55"> · {s.by}</span> : ''}</span></li>)}</ul>
              <FieldLabel label="Why is this reverted?" required><input className={poInput} value={revertReason} onChange={(e) => setRevertReason(e.target.value)} placeholder="e.g. Marked ready on the wrong patient" /></FieldLabel>
              <div className="flex gap-2"><Button disabled={reverting || !revertReason.trim()} onClick={runRevert}><RotateCcw size={14} />{reverting ? 'Reverting...' : `Revert ${undone.length} step${undone.length === 1 ? '' : 's'}`}</Button><Button variant="outline" disabled={reverting} onClick={() => setRevert(null)}>Cancel</Button></div>
            </div>
          );
        })()}
      </Modal>
    </div>
  );
}

export default function PurchaseOrderDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  return (
    <div className="space-y-4">
      <button type="button" onClick={() => (window.history.state?.idx > 0 ? navigate(-1) : navigate('/admin/purchase-orders'))} className="inline-flex items-center gap-1.5 text-sm font-medium text-sage hover:text-charcoal"><ArrowLeft size={15} /> Back</button>
      <PurchaseOrderView poId={id} />
    </div>
  );
}
