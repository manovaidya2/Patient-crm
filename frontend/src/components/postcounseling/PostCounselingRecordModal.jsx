import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, FileSignature, PackageX, Pencil, Save, UserCheck } from 'lucide-react';
import useLiveEvent from '../../api/useLiveEvent.js';
import { useAuth } from '../../context/AuthContext.jsx';
import DigitalPoPanel, { DigitalPoPreview } from './DigitalPoPanel.jsx';
import api from '../../api/axios.js';
import Button from '../ui/Button.jsx';
import Modal from '../ui/Modal.jsx';
import PurchaseOrderStep from './PurchaseOrderStep.jsx';
import PurchaseOrderForm from './PurchaseOrderForm.jsx';
import EditPurchaseOrderModal from '../purchaseOrders/EditPurchaseOrderModal.jsx';
import { PARTS, workOutDues, oldDueNote, partOpen } from '../../utils/paymentParts.js';
import OutcomeBanner from './OutcomeBanner.jsx';
import VisitPhase from './VisitPhase.jsx';
import Input from '../ui/Input.jsx';

const inputClass = 'w-full rounded-lg border border-cardline bg-offwhite-200 px-3 py-2 text-sm text-charcoal placeholder:text-charcoal/35 focus:border-sage focus:outline-none focus:ring-2 focus:ring-sage/20 disabled:opacity-60';
const rupees = (value) => `Rs ${Number(value || 0).toLocaleString('en-IN')}`;
const dateTime = (value) => (value ? new Date(value).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');

const SectionTitle = ({ letter, children }) => (
  <div className="border-l-4 border-sage bg-sage/10 px-4 py-2.5"><h3 className="text-sm font-bold uppercase tracking-wide text-charcoal">{letter}. {children}</h3></div>
);

const Chip = ({ active, disabled, onClick, children }) => (
  <button type="button" disabled={disabled} aria-pressed={active} onClick={onClick} className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold transition ${active ? 'border-sage bg-sage text-white' : 'border-cardline bg-white text-charcoal/75 hover:border-sage/60'} disabled:opacity-60`}>
    {active && <Check size={12} />}{children}
  </button>
);

// Same rule the server uses, so the totals shown here always match what is saved.
const calculate = (record, defs) => {
  // The value is worked out from the Post Counselor's ticks, also after the doctor changed the treatment ticks.
  const selected = record.components.postCounselorSelected || record.components.selected;
  const reference = defs.components.reduce((sum, component) => {
    if (!selected.includes(component.key)) return sum;
    return sum + (component.key === defs.customPriceKey ? Number(record.components.ayurvedicPrice || 0) : Number(component.price || 0));
  }, 0);
  // The approved fee is typed in; an empty one means no concession. The concession is the difference.
  const typed = String(record.e.approvedProgramFee ?? '').replace(/,/g, '').trim();
  const approved = typed === '' ? reference : Number(typed) || 0;
  return { reference, approved, concession: Math.max(reference - approved, 0), tooHigh: approved > reference };
};

// asPage + recordUrl: the same record drawn as a read-only page (the PO page links here for In Transit).
// Kept outside the component so typing in the form never remounts it.
const Frame = ({ asPage, onClose, children }) => (asPage
  ? <div className="rounded-[14px] border border-[#E8DFCB] bg-offwhite-100 p-4 sm:p-6"><h1 className="mb-4 text-xl font-bold text-charcoal">Post-counselling record</h1>{children}</div>
  : <Modal open onClose={onClose} title="Post-counselling record" className="max-w-5xl">{children}</Modal>);

// only: section letters to show (e.g. ['C', 'E'] for the treatment-paper PCC); all when not given.
// hidePrices: section C without its "Value (Rs.)" column (Medicine Explanations, user 2026-12-17).
// A component the doctor ticked or unticked at the formulation step (the Post Counselor's ticks are kept apart).
const DoctorTag = ({ change }) => (change ? <span className={`ml-1.5 inline-block rounded px-1.5 py-0.5 align-middle text-[10px] font-bold uppercase tracking-wide ${change === 'added' ? 'bg-sky-100 text-sky-800' : 'bg-[#8C3B2E]/10 text-[#8C3B2E]'}`}>{change === 'added' ? 'Added by doctor' : 'Removed by doctor'}</span> : null);

const PostCounselingRecordModal = ({ patient: given, onClose, onSaved, readOnly = false, asPage = false, recordUrl = '', only = null, hidePrices = false }) => {
  // Sections A and B are no longer part of the record (older answers stay saved, not shown); C and E remain.
  const showSec = (letter) => !['A', 'B'].includes(letter) && (!only || only.includes(letter));
  const [data, setData] = useState(null);
  const [record, setRecord] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saved, setSaved] = useState(false);
  const [step, setStep] = useState('record');
  const [dialog, setDialog] = useState(false);
  const [form, setForm] = useState({});
  const [deciding, setDeciding] = useState(false);
  const [result, setResult] = useState(null);
  const [dpoBusy, setDpoBusy] = useState(false);
  // The Admin's edit after the outcome (converted / package not purchased): the record opens again, with a reason.
  const [editing, setEditing] = useState(false);
  const [editReason, setEditReason] = useState('');
  const [notBought, setNotBought] = useState({ reason: '', notes: '' });
  const [paper, setPaper] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [editPo, setEditPo] = useState(false);
  const { user } = useAuth();
  const dpoPanel = useRef(null);

  const patient = given && data?.patient ? { ...given, patientName: given.patientName || data.patient.patientName, patientId: given.patientId || data.patient.patientId } : given;
  useEffect(() => {
    if (!given) return undefined;
    let live = true;
    setData(null); setRecord(null); setError(''); setNotice(''); setSaved(false); setStep('record'); setDialog(false); setResult(null); setEditing(false); setEditPo(false);
    api.get(recordUrl || `/post-counseling/patients/${given.id}/record`, { skipCache: true })
      .then((response) => { if (!live) return; setData(response.data); setRecord(response.data.record); setSaved(response.data.saved); })
      .catch((err) => live && setError(err.response?.data?.message || 'Could not load the record'));
    return () => { live = false; };
  }, [given, recordUrl]);

  const defs = data?.definitions;
  // Digital purchase order: the record again (the parent may have signed meanwhile).
  const reloadData = async () => { const { data: fresh } = await api.get(recordUrl || `/post-counseling/patients/${given.id}/record`, { skipCache: true }); setData(fresh); };
  useLiveEvent('post-counseling:changed', (payload) => {
    if (payload?.id && payload.id === (data?.id || given?.id) && data?.digitalPo?.items?.some((item) => item.status === 'sent')) reloadData().catch(() => {});
  });
  const canMakeDpo = Boolean(data?.saved && data?.canEdit) && !readOnly;
  // One digital PO per visit: made the first time, then updated in place (same number and link).
  const currentDpo = (data?.digitalPo?.items || []).find((item) => !['replaced', 'deleted'].includes(item.status)) || null;
  // Taking it back (before the parent signs): the visit's Post Counselor or the Admin, not the Manager.
  const canDeleteDpo = canMakeDpo && user?.role !== 'manager';
  // A signed one (the parent's consent): only the Admin.
  const canDeleteSignedDpo = canDeleteDpo && user?.role === 'admin';
  const deleteDpo = async () => {
    setError(''); setNotice('');
    try {
      const { data: response } = await api.delete(`/post-counseling/patients/${given.id}/digital-po`);
      setData(response);
      setNotice(`Digital PO ${response.deleted?.ref || ''} deleted — its link no longer works`);
    } catch (err) { setError(err.response?.data?.message || 'Could not delete the digital PO'); }
  };
  // "Create / Update digital PO" first opens the preview (what the link will show, editable); its "Make the link"
  // calls createDpo with the changes. An error stays in the preview (thrown back to it).
  const [dpoPreview, setDpoPreview] = useState(false);
  const openDpoPreview = () => { setError(''); setNotice(''); setDpoPreview(true); };
  const createDpo = async (edits) => {
    if (currentDpo?.status === 'signed' && !window.confirm(`${currentDpo.signed?.signerName || 'The parent'} has already signed ${currentDpo.ref}. Updating it puts this purchase order on the same link, and the parent signs again (the signed version is kept). Update it?`)) return;
    setDpoBusy(true);
    try {
      const { data: response } = await api.post(`/post-counseling/patients/${given.id}/digital-po`, { edits });
      setData(response);
      setDpoPreview(false);
      const c = response.created || {};
      setNotice({
        created: `Digital PO ${c.ref} made — send the link to the parent`,
        updated: `Digital PO ${c.ref} updated (v${c.version}) — the same link now shows the new purchase order`,
        extended: `Nothing changed in the record — ${c.ref}'s link works again for 30 days`,
        resign: `Digital PO ${c.ref} updated (v${c.version}) — the parent signs again on the same link`,
      }[c.action] || 'Digital PO saved');
      window.setTimeout(() => dpoPanel.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
    } finally { setDpoBusy(false); }
  };
  // The delivery scope as the doctor approved it at the formulation step, else the standard one.
  const doctorChange = (component) => {
    const before = record?.components?.postCounselorSelected;
    if (!before) return '';
    const now = record.components.selected.includes(component.key);
    return now && !before.includes(component.key) ? 'added' : !now && before.includes(component.key) ? 'removed' : '';
  };
  const totals = useMemo(() => (record && defs ? calculate(record, defs) : { reference: 0, approved: 0 }), [record, defs]);
  const adminEdit = data?.adminEdit || null;
  // Not on the PO page's copy of the record, nor on the short views (sections C / E only).
  const canAdminEdit = Boolean(adminEdit?.allowed) && !only && !recordUrl;
  const converted = data?.outcome?.kind === 'converted';
  const editable = Boolean(data?.canEdit) && (editing || (!readOnly && !data?.outcome));
  // Once converted, the approved fee, the plan and its parts are the purchase order's: changed with "Edit purchase order".
  const feeOpen = editable && !(editing && converted);
  const paperOpen = editing && !converted && Boolean(paper);

  const startEdit = () => {
    const next = structuredClone(data.record);
    // A fee left empty means "the reference value": written out, so ticking a component does not move it on screen.
    if (converted) next.e.approvedProgramFee = data.record.totals?.approvedProgramFee ?? '';
    setRecord(next);
    setNotBought({ reason: adminEdit?.notPurchased?.reason || '', notes: adminEdit?.notPurchased?.notes || '' });
    setPaper(data.purchase?.saved ? { ...data.purchase.values } : null);
    setEditReason(''); setError(''); setNotice(''); setEditing(true);
  };
  const cancelEdit = () => { setRecord(data.record); setEditing(false); setError(''); };
  const saveEdit = async () => {
    if (editReason.trim().length < 3) { setError('Write why the record is changed'); return; }
    setBusy(true); setError(''); setNotice('');
    try {
      const { data: response } = await api.put(`/post-counseling/patients/${patient.id}/admin-edit`, {
        record, reason: editReason,
        ...(paperOpen ? { purchase: paper } : {}),
        ...(!converted && adminEdit?.notPurchased ? { notPurchased: notBought } : {}),
      });
      setData(response); setRecord(response.record); setSaved(true); setEditing(false); setNotice('Changes saved'); onSaved?.();
    } catch (err) { setError(err.response?.data?.message || 'Could not save the changes'); }
    finally { setBusy(false); }
  };
  // The phase is saved at once; the PO paper's "Ordered treatment / phase" line follows it on the server.
  const phaseChanged = (next) => {
    setData(next);
    if (editing && next.purchase?.saved) setPaper((current) => (current ? { ...current, orderedTreatment: next.purchase.values.orderedTreatment } : current));
  };
  // The plan and its parts of the PO paper are the record's (section E): shown as they are typed above.
  const paperShown = paper && record ? { ...paper, plan: record.e.paymentPlan === 'EMI' ? '' : record.e.paymentPlan, part1Amount: record.e.part1Amount, part2Amount: record.e.part2Amount, part3Amount: record.e.part3Amount } : paper;
  // After "Edit purchase order": the record follows the PO, so it is read again.
  const poEdited = async (po) => {
    setEditPo(false); setError('');
    try {
      const { data: fresh } = await api.get(`/post-counseling/patients/${given.id}/record`, { skipCache: true });
      setData(fresh); setRecord(fresh.record);
      setNotice(`${po?.poNumber || 'Purchase order'} changed. This record shows the new details.`);
    } catch { setNotice(`${po?.poNumber || 'Purchase order'} changed. Open the record again to see the new details.`); }
    onSaved?.();
  };

  const change = (updater) => { setRecord((current) => updater(structuredClone(current))); setSaved(false); setNotice(''); };
  const toggleChoice = (key, option) => change((next) => {
    const choices = next.a[key].choices;
    next.a[key].choices = choices.includes(option) ? choices.filter((item) => item !== option) : [...choices, option];
    return next;
  });
  const setA = (key, note) => change((next) => { next.a[key].note = note; return next; });
  const setB = (key, value) => change((next) => { next.b[key] = value; return next; });
  const setE = (key, value) => change((next) => { next.e[key] = value; return next; });
  const toggleComponent = (key) => change((next) => {
    const selected = next.components.selected;
    next.components.selected = selected.includes(key) ? selected.filter((item) => item !== key) : [...selected, key];
    if (!next.components.selected.includes(defs.customPriceKey)) next.components.ayurvedicPrice = '';
    return next;
  });
  // One tick for the whole list (the paper is usually ticked top to bottom); unticks everything when all are on.
  // defs/record load after the modal opens (and the component is mounted even while closed), so guard both.
  const allComponentsOn = Boolean(defs?.components?.length && record?.components?.selected)
    && defs.components.every((component) => record.components.selected.includes(component.key));
  const toggleAllComponents = () => change((next) => {
    next.components.selected = allComponentsOn ? [] : defs.components.map((component) => component.key);
    if (!next.components.selected.includes(defs.customPriceKey)) next.components.ayurvedicPrice = '';
    return next;
  });

  const openNotPurchased = () => { setError(''); setForm({ reason: '', followUpDate: '', notes: '' }); setDialog(true); };
  const markNotPurchased = async () => {
    setDeciding(true); setError('');
    try {
      const { data: response } = await api.post(`/post-counseling/patients/${patient.id}/outcome/not-purchased`, form);
      setResult({ kind: 'notPurchased', ...response }); setDialog(false); onSaved?.();
      const refreshed = await api.get(`/post-counseling/patients/${patient.id}/record`, { skipCache: true });
      setData(refreshed.data);
    } catch (err) { setError(err.response?.data?.message || 'Could not complete this'); }
    finally { setDeciding(false); }
  };

  const save = async () => {
    setBusy(true); setError(''); setNotice('');
    try {
      const response = await api.put(`/post-counseling/patients/${patient.id}/record`, { record });
      setData(response.data); setRecord(response.data.record); setSaved(true); setNotice('Saved'); onSaved?.();
    } catch (err) { setError(err.response?.data?.message || 'Could not save'); }
    finally { setBusy(false); }
  };

  // Closed: nothing to draw. (The old record is still in state for a moment and would read the missing patient.)
  if (!patient) return null;

  return (
    <Frame asPage={asPage} onClose={onClose}>
      {!record && !error && <p className="py-10 text-center text-sm text-charcoal/55">Loading...</p>}
      {error && <div className="mb-3 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
      {record && defs && step === 'purchase' && !readOnly && (
        <div className="space-y-4">
          <div className="rounded-lg border border-sage/40 bg-sage/10 px-3 py-2 text-sm"><span className="text-charcoal/60">Step 2 of 2 · Purchase order / payment</span> <b className="ml-2 text-charcoal">{patient.patientName}</b> <span className="ml-2 font-semibold text-sage">{patient.patientId}</span></div>
          <VisitPhase patient={patient} data={data} editable={data.canEdit && !data.outcome} onData={(next) => setData(next)} />
          <PurchaseOrderStep patient={patient} data={data} readOnly={false} onData={(next) => setData(next)} onBack={() => setStep('record')} onDecided={onSaved} />
        </div>
      )}
      {record && defs && (step === 'record' || readOnly) && (
        <div className="space-y-6">
          <div className="rounded-lg border border-sage/40 bg-sage/10 px-3 py-2 text-sm">
            <span className="text-charcoal/60">Patient</span> <b className="ml-1 text-charcoal">{patient.patientName}</b> <span className="ml-2 font-semibold text-sage">{patient.patientId}</span>
            {data.savedAt && <span className="ml-3 text-xs text-charcoal/50">Last saved {new Date(data.savedAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}{data.savedByName ? ` by ${data.savedByName}` : ''}</span>}
            {!editable && <span className="ml-3 text-xs font-semibold text-amber-800">View only</span>}
          </div>

          {!readOnly && <OutcomeBanner outcome={data.outcome} result={result} />}
          {editing && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              <b>Editing as Admin.</b> {converted ? 'Change the components and the notes here. The fee, the payment plan and the payment are changed with "Edit purchase order".' : 'Change anything that is wrong. The Package Not Bought record follows.'} Every change is kept with your reason.
            </div>
          )}
          {!only && !editing && (data.adminEdits || []).length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2">
              <p className="text-[11px] font-bold uppercase tracking-wide text-amber-900">Changed by the Admin</p>
              <ul className="mt-1 space-y-1.5">{data.adminEdits.map((edit, index) => (
                <li key={`${edit.at}-${index}`} className="text-xs text-charcoal/80">
                  <b className="text-charcoal">{edit.poNumber ? `${edit.poNumber}: ` : ''}{edit.changes.map((c) => `${c.label}: ${c.from} → ${c.to}`).join(' · ')}</b>
                  <span className="block text-charcoal/60">{edit.reason} · {edit.byName}{edit.byRole === 'superadmin' ? ' (Super Admin)' : ''}, {dateTime(edit.at)}</span>
                </li>
              ))}</ul>
            </div>
          )}
          {editing && !converted && adminEdit?.notPurchased && (
            <section className="space-y-3 rounded-lg border border-cardline bg-white/60 p-3">
              <h3 className="text-sm font-bold text-charcoal">Package not purchased</h3>
              <div><label htmlFor="not-bought-reason" className="mb-1 block text-xs font-semibold text-charcoal/70">Why was it not purchased? *</label><textarea id="not-bought-reason" rows={2} maxLength={1000} value={notBought.reason} onChange={(event) => setNotBought((current) => ({ ...current, reason: event.target.value }))} className={inputClass} /></div>
              <div><label htmlFor="not-bought-notes" className="mb-1 block text-xs font-semibold text-charcoal/70">Notes</label><textarea id="not-bought-notes" rows={2} maxLength={2000} value={notBought.notes} onChange={(event) => setNotBought((current) => ({ ...current, notes: event.target.value }))} className={inputClass} /></div>
            </section>
          )}
          {!only && <VisitPhase patient={patient} data={data} editable={data.canEdit && ((!readOnly && !data.outcome) || (editing && !converted))} onData={phaseChanged} />}

          {readOnly && data.registration && !only && (
            <details className="rounded-lg border border-cardline bg-white/60 p-3" open>
              <summary className="cursor-pointer text-sm font-bold text-charcoal">Registration details <span className="font-normal text-charcoal/50">· consultation {data.registration.consultationDate || '-'} · {data.registration.postCounselorName}</span></summary>
              <div className="mt-3 space-y-3">
                {data.registration.groups.map(([groupKey, groupLabel]) => {
                  const items = data.registration.fieldDefs.filter((definition) => definition.group === groupKey && (!definition.onlyFor || definition.onlyFor === data.registration.fields.category));
                  return (
                    <div key={groupKey}>
                      <p className="mb-1 text-xs font-bold uppercase tracking-wide text-sage">{groupLabel}</p>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{items.map((definition) => <div key={definition.key}><p className="text-[11px] font-semibold uppercase tracking-wide text-charcoal/45">{definition.label}</p><p className="break-words text-sm font-semibold text-charcoal">{(definition.key === 'category' ? definition.optionLabels?.[data.registration.fields[definition.key]] : data.registration.fields[definition.key]) || '-'}</p></div>)}</div>
                    </div>
                  );
                })}
              </div>
            </details>
          )}

          {showSec('A') && <section className="space-y-3">
            <SectionTitle letter="A">Guided post-counselling questions (tick + note)</SectionTitle>
            <div className="grid gap-3 md:grid-cols-2">
              {defs.sectionA.map((question) => (
                <div key={question.key} className="rounded-lg border border-cardline bg-white/60 p-3">
                  <p className="mb-2 text-sm font-semibold text-charcoal">{question.label}</p>
                  <div className="flex flex-wrap gap-1.5">{question.options.map((option) => <Chip key={option} disabled={!editable} active={record.a[question.key].choices.includes(option)} onClick={() => toggleChoice(question.key, option)}>{option}</Chip>)}</div>
                  <input disabled={!editable} value={record.a[question.key].note} onChange={(event) => setA(question.key, event.target.value)} placeholder="Note" maxLength={1000} className={`${inputClass} mt-2`} />
                </div>
              ))}
            </div>
          </section>}

          {showSec('B') && <section className="space-y-3">
            <SectionTitle letter="B">Decision readiness &amp; counselling conclusion</SectionTitle>
            <div className="grid gap-3 md:grid-cols-2">
              {defs.sectionB.map((field) => (
                <div key={field.key} className={field.wide ? 'md:col-span-2' : ''}>
                  {field.type === 'check' ? (
                    <label className="flex items-center gap-2 pt-6 text-sm font-semibold text-charcoal"><input type="checkbox" disabled={!editable} checked={Boolean(record.b[field.key])} onChange={(event) => setB(field.key, event.target.checked)} className="h-4 w-4 accent-sage" />{field.label}</label>
                  ) : (
                    <>
                      <p className="mb-1 text-xs font-semibold text-charcoal/70">{field.label}</p>
                      {field.type === 'single'
                        ? <div className="flex flex-wrap gap-1.5">{field.options.map((option) => <Chip key={option} disabled={!editable} active={record.b[field.key] === option} onClick={() => setB(field.key, record.b[field.key] === option ? '' : option)}>{option}</Chip>)}</div>
                        : <input disabled={!editable} type={field.type === 'date' ? 'date' : 'text'} value={record.b[field.key] || ''} onChange={(event) => setB(field.key, event.target.value)} maxLength={field.wide ? 1000 : 200} className={inputClass} />}
                    </>
                  )}
                </div>
              ))}
              <div>
                <p className="mb-1 text-xs font-semibold text-charcoal/70">Approved program fee <span className="font-normal text-charcoal/45">(from section E)</span></p>
                <p className="rounded-lg border border-cardline bg-offwhite-200 px-3 py-2 text-sm font-bold text-charcoal">{rupees(totals.approved)}</p>
              </div>
            </div>
          </section>}

          {showSec('C') && <section className="space-y-3">
            <SectionTitle letter="C">Customized treatment &amp; support components</SectionTitle>
            {editing && record.components.postCounselorSelected && <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">The doctor has changed these components. A tick changed here changes the treatment that is given; the package value stays worked out from the Post Counselor's ticks.</p>}
            {data?.scopeReview && <p className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900">Components changed by the doctor at the formulation step{hidePrices ? '' : ' (the package value stays as the Post Counselor filled it)'}: <b>{data.scopeReview.editedByName || 'Doctor'}</b>, {new Date(data.scopeReview.editedAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}.</p>}
            <div className="overflow-hidden rounded-lg border border-cardline">
              <div className={`grid gap-3 bg-[#56695D] px-4 py-2 text-xs font-semibold text-white ${hidePrices ? 'grid-cols-1 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]' : 'grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_auto]'}`}>
                <label className="flex cursor-pointer items-center gap-3"><input type="checkbox" disabled={!editable} checked={allComponentsOn} onChange={toggleAllComponents} className="h-4 w-4 accent-white" title="Tick / untick all components" />Component <span className="font-normal text-white/70">({record.components.selected.length}/{defs.components.length} selected · tick the box to select all)</span></label>
                <span className="hidden md:block">Delivery scope / session commitment</span>
                {!hidePrices && <span className="w-36 text-right">Value (Rs.)</span>}
              </div>
              {defs.components.map((component) => {
                const active = record.components.selected.includes(component.key);
                const custom = component.key === defs.customPriceKey;
                return (
                  <div key={component.key} className={`grid items-center gap-3 border-t border-cardline px-4 py-2.5 ${hidePrices ? 'grid-cols-1 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]' : 'grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_auto]'} ${active ? 'bg-sage/10' : 'bg-white/50'}`}>
                    <label className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-charcoal"><input type="checkbox" disabled={!editable} checked={active} onChange={() => toggleComponent(component.key)} className="h-4 w-4 accent-sage" /><span className={doctorChange(component) === 'removed' ? 'text-charcoal/55 line-through decoration-[#8C3B2E]/50' : ''}>{component.label}</span><DoctorTag change={doctorChange(component)} />{component.scope && <span className="block w-full text-xs text-charcoal/60 md:hidden">{component.scope}</span>}</label>
                    <span className="hidden text-sm text-charcoal/75 md:block">{component.scope || ''}</span>
                    {!hidePrices && <div className="w-36 text-right text-sm font-semibold text-charcoal">
                      {custom
                        ? <input disabled={!editable || !active} inputMode="decimal" value={record.components.ayurvedicPrice} onChange={(event) => change((next) => { next.components.ayurvedicPrice = event.target.value; return next; })} placeholder={active ? 'Enter price' : 'Fill after selecting'} className={`${inputClass} text-right`} />
                        : component.price ? component.price.toLocaleString('en-IN') : <span className="font-normal text-charcoal/35">-</span>}
                    </div>}
                  </div>
                );
              })}
            </div>
            <div>
              <p className="mb-1 text-xs font-semibold text-charcoal/70">Other doctor-recommended component</p>
              <input disabled={!editable} value={record.otherComponent} onChange={(event) => change((next) => { next.otherComponent = event.target.value; return next; })} maxLength={300} className={inputClass} />
            </div>
          </section>}

          {showSec('E') && <section className="space-y-3">
            <SectionTitle letter="E">Program value &amp; approved payment structure</SectionTitle>
            {editing && converted && <p className="rounded-lg border border-cardline bg-[#FBF7ED] px-3 py-2 text-xs text-charcoal/75">This patient is converted: the approved fee, the payment plan and the parts are on the purchase order{adminEdit?.po ? ` ${adminEdit.po.poNumber}` : ''}. Save or cancel this edit, then use <b>Edit purchase order</b> to change them. This record follows the purchase order.</p>}
            <div className="grid gap-3 md:grid-cols-2">
              <div><p className="mb-1 text-xs font-semibold text-charcoal/70">Selected components reference value <span className="font-normal text-charcoal/45">(auto)</span></p><p className="rounded-lg border border-cardline bg-offwhite-200 px-3 py-2 text-sm font-bold text-charcoal">{rupees(totals.reference)}</p></div>
              <div><p className="mb-1 text-xs font-semibold text-charcoal/70">Program fee before concession <span className="font-normal text-charcoal/45">(auto)</span></p><p className="rounded-lg border border-cardline bg-offwhite-200 px-3 py-2 text-sm font-bold text-charcoal">{rupees(totals.reference)}</p></div>
              <div><p className="mb-1 text-xs font-semibold text-charcoal/70">Approved program fee (Rs)</p><input disabled={!feeOpen} inputMode="decimal" value={record.e.approvedProgramFee ?? ''} onChange={(event) => setE('approvedProgramFee', event.target.value)} placeholder={rupees(totals.reference)} className={inputClass} />{totals.tooHigh && feeOpen && <p className="mt-1 text-xs font-semibold text-red-700">It cannot be more than the reference value.</p>}</div>
              <div><p className="mb-1 text-xs font-semibold text-charcoal/70">Approved concession / adjustment <span className="font-normal text-charcoal/45">(auto)</span></p><p className="rounded-lg border border-cardline bg-offwhite-200 px-3 py-2 text-sm font-bold text-charcoal">{rupees(totals.concession)}</p></div>
              <div className="md:col-span-2">
                <p className="mb-1 text-xs font-semibold text-charcoal/70">Payment plan</p>
                <div className="flex flex-wrap gap-1.5">{defs.paymentPlans.map((plan) => <Chip key={plan} disabled={!feeOpen} active={record.e.paymentPlan === plan} onClick={() => setE('paymentPlan', record.e.paymentPlan === plan ? '' : plan)}>{plan}</Chip>)}</div>
              </div>
              {(() => {
                // Due = balance of the approved fee left after this part and the parts before it (worked out, not typed).
                const { dues, problem } = workOutDues(record.e, totals.approved);
                return <>
                  {PARTS.map((part) => {
                    const open = partOpen(record.e, part);
                    const note = oldDueNote(record.e, part, dues[part]);
                    return (
                      <div key={part} className="grid grid-cols-2 gap-2 md:col-span-1">
                        <div><p className="mb-1 text-xs font-semibold text-charcoal/70">Part {part} (Rs)</p><input disabled={!feeOpen || !open} inputMode="decimal" value={record.e[`part${part}Amount`] ?? ''} onChange={(event) => setE(`part${part}Amount`, event.target.value)} placeholder={open ? '' : `Fill Part ${part - 1} first`} className={inputClass} /></div>
                        <div>
                          <p className="mb-1 text-xs font-semibold text-charcoal/70">Due after Part {part} <span className="font-normal text-charcoal/45">(auto)</span></p>
                          <p className={`rounded-lg border border-cardline bg-offwhite-200 px-3 py-2 text-sm font-bold ${dues[part] === '' ? 'text-charcoal/40' : dues[part] > 0 ? 'text-[#C2410C]' : 'text-[#1F6B41]'}`}>{dues[part] === '' ? '-' : rupees(dues[part])}</p>
                          {note && <p className="mt-1 text-[11px] text-charcoal/60" title="Written in the old due box">Earlier note: {note}</p>}
                        </div>
                      </div>
                    );
                  })}
                  {problem && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 md:col-span-2">{problem}</p>}
                </>;
              })()}
              <div><p className="mb-1 text-xs font-semibold text-charcoal/70">Other approved plan / note</p><input disabled={!editable} value={record.e.otherPlan} onChange={(event) => setE('otherPlan', event.target.value)} maxLength={500} className={inputClass} /></div>
            </div>
          </section>}

          {!only && data.saved && ((data.digitalPo?.items?.length || 0) > 0 || canMakeDpo) && (
            <DigitalPoPanel panelRef={dpoPanel} digitalPo={data.digitalPo} fields={data.registration?.fields} patientName={patient.patientName} onReload={reloadData} canUpdate={canMakeDpo} onDelete={canDeleteDpo ? deleteDpo : null} canDeleteSigned={canDeleteSignedDpo} />
          )}

          {(readOnly || editing) && data.saved && !only && (
            <section className="space-y-3">
              <SectionTitle letter="F-H">Purchase order &amp; payment</SectionTitle>
              {paperOpen
                ? <PurchaseOrderForm planFromRecord defs={data.purchase.definitions} values={paperShown} onChange={(key, value) => setPaper((current) => ({ ...current, [key]: value }))} fee={totals.approved} contacts={data.registration.fields} editable showEmi={record.e.paymentPlan === 'EMI'} onError={setError} onUploading={setUploading} />
                : data.purchase.saved ? <PurchaseOrderStep patient={patient} data={data} readOnly onData={() => {}} /> : <p className="text-sm text-charcoal/60">The purchase order details have not been filled yet.</p>}
              {!data.purchase.saved && data.outcome && <p className="text-sm font-semibold text-charcoal">{data.outcome.kind === 'converted' ? 'Converted to patient' : 'Moved to Package Not Bought'} by {data.outcome.byName}</p>}
            </section>
          )}

          <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-2 border-t border-cardline bg-offwhite-100 pt-3">
            {notice && <span className="mr-auto text-sm font-semibold text-sage">{notice}</span>}
            {editing && (
              <>
                {error && <span role="alert" className="w-full text-sm font-semibold text-red-700">{error}</span>}
                <input aria-label="Why is this changed?" value={editReason} onChange={(event) => setEditReason(event.target.value)} placeholder="Why is this changed? *" maxLength={500} className={`${inputClass} min-w-[14rem] flex-1`} />
                <Button variant="outline" onClick={cancelEdit} disabled={busy}>Cancel</Button>
                <Button onClick={saveEdit} disabled={busy || uploading}><Save size={15} />{busy ? 'Saving...' : 'Save changes'}</Button>
              </>
            )}
            {!editing && onClose && <Button variant="outline" onClick={onClose}>{asPage ? 'Back' : 'Close'}</Button>}
            {!editing && canAdminEdit && converted && adminEdit.po?.editable && <Button variant="outline" onClick={() => { setError(''); setNotice(''); setEditPo(true); }} title="The fee, the payment plan and the payment of this patient"><Pencil size={15} /> Edit purchase order {adminEdit.po.poNumber}</Button>}
            {!editing && canAdminEdit && <Button onClick={startEdit}><Pencil size={15} /> Edit record</Button>}
            {!editing && editable && <Button onClick={save} disabled={busy}><Save size={15} />{busy ? 'Saving...' : 'Save'}</Button>}
            {!editing && canMakeDpo && !only && <Button variant="outline" onClick={openDpoPreview} disabled={dpoBusy || !saved} title={saved ? (currentDpo ? 'Put the record\'s current package into the same digital PO (same link)' : 'A link for the parent to tick the consent and sign') : 'Save the record first'}><FileSignature size={15} />{dpoBusy ? 'Saving...' : currentDpo ? 'Update digital PO' : 'Create digital PO'}</Button>}
            {saved && !readOnly && data.canEdit && !data.outcome && (
              <>
                <Button variant="outline" onClick={openNotPurchased}><PackageX size={15} /> Package not purchased</Button>
                <Button onClick={() => setStep('purchase')}><UserCheck size={15} /> Convert to patient</Button>
              </>
            )}
          </div>
        </div>
      )}

      {editPo && adminEdit?.po && <EditPurchaseOrderModal poId={adminEdit.po.id} onClose={() => setEditPo(false)} onSaved={poEdited} />}

      <Modal open={dpoPreview} onClose={() => !dpoBusy && setDpoPreview(false)} title={currentDpo ? `Update digital PO ${currentDpo.ref} — preview` : 'Digital PO — preview'} className="max-w-4xl">
        {dpoPreview && <DigitalPoPreview patientId={given.id} consentItems={data?.digitalPo?.consentItems || []} updating={Boolean(currentDpo)} onClose={() => setDpoPreview(false)} onMake={createDpo} />}
      </Modal>

      <Modal open={dialog} onClose={() => !deciding && setDialog(false)} title="Package not purchased" className="max-w-lg">
        <div className="space-y-3">
          <p className="text-sm text-charcoal/70"><b>{patient.patientName}</b> will move to Package Not Bought with the details and the package that was offered, so it can be followed up. If they decide to buy later, convert them from there.</p>
          {error && <div className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
          <div><label className="mb-1.5 block text-sm font-medium text-charcoal">Why was it not purchased? *</label><textarea rows={3} value={form.reason || ''} onChange={(event) => setForm((current) => ({ ...current, reason: event.target.value }))} className={inputClass} /></div>
          <Input label="Next follow-up date" type="date" value={form.followUpDate || ''} onChange={(event) => setForm((current) => ({ ...current, followUpDate: event.target.value }))} />
          <div><label className="mb-1.5 block text-sm font-medium text-charcoal">Notes</label><textarea rows={2} value={form.notes || ''} onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))} className={inputClass} /></div>
          <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setDialog(false)} disabled={deciding}>Cancel</Button><Button onClick={markNotPurchased} disabled={deciding}>{deciding ? 'Moving...' : 'Move to Package Not Bought'}</Button></div>
        </div>
      </Modal>
    </Frame>
  );
};

export default PostCounselingRecordModal;
