import { useEffect, useState } from 'react';
import { Check, Lock } from 'lucide-react';
import api from '../../api/axios.js';
import Button from '../ui/Button.jsx';
import Modal from '../ui/Modal.jsx';
import PurchaseOrderForm from '../postcounseling/PurchaseOrderForm.jsx';
import { poInput, FieldLabel } from './CreatePurchaseOrderModal.jsx';
import { ROLES } from '../../constants/roles.js';
import { STAGES, STAGE_LABELS } from '../../constants/treatmentStages.js';

const money = (value) => `Rs ${Number(value || 0).toLocaleString('en-IN')}`;

// Who sees "Edit" on a PO: the Admin (the Super Admin works as the Admin). A cancelled PO is not changed, and one
// In Transit sent back is corrected in its own "Sent back" box.
export const canAdminEditPo = (user, po) => user?.role === ROLES.ADMIN && Boolean(po) && !['cancelled', 'rejected'].includes(po.status);

const Closed = ({ children }) => <span className="mt-1 flex items-start gap-1 text-xs font-normal text-charcoal/60"><Lock size={12} className="mt-0.5 shrink-0" />{children}</span>;

// The Admin's "Edit" of a purchase order: the same form as "New purchase order", filled as the PO stands now.
// Everything filled when the PO was made can be changed here at any step. The steps already done stay done; what is
// closed (a verified payment, the supply after the Medicine Department accepted, ...) is greyed with its reason.
export default function EditPurchaseOrderModal({ poId, onClose, onSaved }) {
  const [form, setForm] = useState(null);
  const [values, setValues] = useState(null);
  const [top, setTop] = useState({ amount: '', phase: '', packageName: '', notes: '', exception: false, exceptionReason: '', reason: '' });
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const setField = (key, value) => setTop((current) => ({ ...current, [key]: value }));

  useEffect(() => {
    let cancelled = false;
    setForm(null); setValues(null); setError('');
    api.get(`/purchase-orders/${poId}/admin-edit`, { skipCache: true })
      .then(({ data }) => {
        if (cancelled) return;
        const f = data.form;
        setForm(f); setValues(f.values);
        setTop({ amount: f.amount ? String(f.amount) : '', phase: String(f.phase), packageName: f.packageName ?? '', notes: f.notes ?? '', exception: f.exceptionPayment.required, exceptionReason: f.exceptionPayment.reason, reason: '' });
      })
      .catch((err) => { if (!cancelled) setError(err.response?.data?.message || 'Could not open this purchase order for editing'); });
    return () => { cancelled = true; };
  }, [poId]);

  // The treatment line names the phase ("Autism / Phase 1 (6 months)"): it follows the phase chosen here.
  const choosePhase = (value) => {
    setField('phase', value);
    setValues((current) => (current ? { ...current, orderedTreatment: String(current.orderedTreatment || '').replace(/Phase \d+/, `Phase ${value}`) } : current));
  };

  const typed = Number(String(top.amount).replace(/,/g, ''));
  const fee = top.amount.trim() !== '' && Number.isFinite(typed) ? typed : Number(form?.amount || 0);
  const valueChanged = Boolean(form) && fee !== Number(form.amount || 0) && fee > 0;
  const covered = Number(form?.paid || 0) + Number(form?.carried || 0);

  const submit = async () => {
    if (top.reason.trim().length < 3) { setError('Write why the purchase order is changed'); return; }
    setSaving(true); setError('');
    try {
      const { data } = await api.patch(`/purchase-orders/${poId}/admin-edit`, {
        reason: top.reason, amount: top.amount, phase: top.phase, purchase: values,
        exceptionPayment: top.exception, exceptionPaymentReason: top.exceptionReason,
        ...(form.packageName !== null ? { packageName: top.packageName } : {}),
        ...(form.notes !== null ? { notes: top.notes } : {}),
      });
      onSaved?.(data.purchaseOrder);
    } catch (err) { setError(err.response?.data?.message || 'Could not save the change. Try again.'); } finally { setSaving(false); }
  };

  const locks = form?.locks || {};
  const hasEmi = Boolean(values) && (form?.definitions.sectionG || []).some((field) => values[field.key] !== '' && values[field.key] !== undefined && values[field.key] !== null);
  return (
    <Modal open onClose={() => !saving && onClose()} title={form ? `Edit ${form.poNumber}` : 'Edit purchase order'} className="max-w-4xl">
      <div className="space-y-5">
        {form && <p className="text-xs text-charcoal/60"><b className="text-charcoal">{form.patientName}</b> {form.patientCode} · Change anything that was filled when this PO was made. The steps already done stay done, and who changed it, when and why is kept on the PO.</p>}
        {error && <p className="rounded-lg bg-[#8C3B2E]/8 px-3 py-2 text-sm text-[#8C3B2E]">{error}</p>}
        {!form && !error && <p className="py-10 text-center text-sm text-charcoal/55">Opening the PO form...</p>}
        {form && values && <>
          <div className="grid gap-3 sm:grid-cols-2">
            <FieldLabel label="Phase">
              <select className={poInput} value={top.phase} disabled={Boolean(locks.phase) || saving} onChange={(e) => choosePhase(e.target.value)}>
                {STAGES.map((n) => <option key={n} value={n}>{STAGE_LABELS[n]}{Number(form.currentStage) === n ? ' (current)' : ''}</option>)}
              </select>
              {locks.phase ? <Closed>{locks.phase}</Closed> : String(top.phase) !== String(form.phase) && <span className="mt-1 block text-xs font-normal text-[#C2410C]">The PO moves to {STAGE_LABELS[top.phase] || `Phase ${top.phase}`} with its payments.</span>}
            </FieldLabel>
            <FieldLabel label="PO value / approved fee (Rs)"><input className={poInput} inputMode="decimal" value={top.amount} disabled={saving} onChange={(e) => setField('amount', e.target.value)} /></FieldLabel>
            {form.packageName !== null && <FieldLabel label="Treatment / package"><input className={poInput} maxLength={200} value={top.packageName} disabled={saving} onChange={(e) => setField('packageName', e.target.value)} /></FieldLabel>}
            {form.notes !== null && <FieldLabel label="Notes"><input className={poInput} maxLength={2000} value={top.notes} disabled={saving} onChange={(e) => setField('notes', e.target.value)} /></FieldLabel>}
          </div>
          {valueChanged && (
            <p className={`rounded-lg px-3 py-2 text-sm ${fee < covered ? 'bg-[#FFF1E6] text-[#C2410C]' : 'bg-[#FBF7ED] text-charcoal/75'}`}>
              PO value {money(form.amount)} → <b>{money(fee)}</b>. Paid on this PO: {money(form.paid)}{form.carried > 0 ? `, carried to ${form.carriedTo}: ${money(form.carried)}` : ''}. Balance after the change: <b>{money(Math.max(fee - covered, 0))}</b>.
              {fee < covered && ' More than the new value is already paid. No verified payment is changed here: a refund is made on the payment itself, in Patient Details.'}
            </p>
          )}
          <section className="space-y-2 rounded-lg border border-cardline bg-white p-3">
            <label className="flex items-start gap-2 text-sm font-semibold text-charcoal"><input type="checkbox" className="mt-1 h-4 w-4 accent-sage" checked={top.exception} disabled={Boolean(locks.exception) || saving} onChange={(e) => setField('exception', e.target.checked)} />Exception payment — Doctor verification required</label>
            {locks.exception ? <Closed>{locks.exception}</Closed> : top.exception && <FieldLabel label="Exception reason / notes (optional)"><textarea className={poInput} rows={2} maxLength={2000} value={top.exceptionReason} onChange={(e) => setField('exceptionReason', e.target.value)} /></FieldLabel>}
          </section>
          {(locks.payment || locks.plan) && (
            <div className="rounded-lg border border-cardline bg-[#FBF7ED] px-3 py-2 text-xs text-charcoal/75">
              <p className="flex items-center gap-1.5 font-bold text-charcoal"><Lock size={12} />Greyed boxes below stay as they are</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                {locks.payment && <li><b>Payment collection:</b> {locks.payment}</li>}
                {locks.plan && <li><b>Supply and patient age:</b> {locks.plan}</li>}
              </ul>
            </div>
          )}
          <PurchaseOrderForm
            defs={form.definitions} values={values} fee={fee} contacts={form.contacts} editable={!saving} showEmi={hasEmi} lockedKeys={form.lockedKeys}
            onChange={(key, value) => setValues((current) => ({ ...current, [key]: value }))}
            onError={setError} onUploading={setUploading} uploadUrl="/purchase-orders/upload"
          />
          <FieldLabel label="Why is it changed?" required><input className={poInput} maxLength={500} value={top.reason} disabled={saving} onChange={(e) => setField('reason', e.target.value)} placeholder="For example: wrong amount typed, discount agreed with the parent" /></FieldLabel>
        </>}
        <div className="sticky bottom-0 flex justify-end gap-2 border-t border-cardline bg-offwhite-100 pt-3">
          <Button variant="outline" onClick={onClose} disabled={saving}>{form ? 'Cancel' : 'Close'}</Button>
          {form && <Button onClick={submit} disabled={saving || uploading || !values}><Check size={15} />{saving ? 'Saving...' : 'Save changes'}</Button>}
        </div>
      </div>
    </Modal>
  );
}
