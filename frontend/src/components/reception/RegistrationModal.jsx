import { useEffect, useState } from 'react';
import api from '../../api/axios.js';
import Button from '../ui/Button.jsx';
import Input from '../ui/Input.jsx';
import Modal from '../ui/Modal.jsx';
import { Field, Value } from '../AppointmentForm.jsx';
import { columnSection } from '../../utils/appointmentSections.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { ROLES } from '../../constants/roles.js';

const selectClass = 'w-full rounded-lg border border-cardline bg-offwhite-200 px-3.5 py-2.5 text-sm text-charcoal focus:border-sage focus:outline-none focus:ring-2 focus:ring-sage/20';
// Set by the arrival step / Patient ID generator, so they are shown here but not edited here.
const LOCKED_COLUMNS = new Set(['6ab7c235bf916b34dfda543c', '6aba53547172140c6badaf14', '6abb6329297d3a5387593670']);
// "Upload Child Image" (a reception details column): required for Registration complete. Same rule as the backend
// (utils/receptionFlow.childImageColumnId): this id, else a file column named "child image / photo".
const CHILD_IMAGE_ID = '6acc887760e8e824dbf489ff';
const childImageColumnOf = (columns) => columns.find((column) => column.id === CHILD_IMAGE_ID)
  || columns.find((column) => column.type === 'file' && /child.*(image|photo|pic)/i.test(column.label || ''));

// Step 2: registration details (sales details come in pre-filled) and "Registration complete" -> choose Post Counselor.
const RegistrationModal = ({ row, onClose, onChanged }) => {
  const [data, setData] = useState(null);
  const [fields, setFields] = useState({});
  const [counselors, setCounselors] = useState([]);
  const [counselorId, setCounselorId] = useState('');
  const [step, setStep] = useState('form');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [form, setForm] = useState(null);
  const [details, setDetails] = useState({});
  const [uploading, setUploading] = useState(false);
  const { user } = useAuth();
  const isAdmin = user?.role === ROLES.ADMIN;

  useEffect(() => {
    if (!row) return undefined;
    let live = true;
    setData(null); setStep('form'); setError(''); setNotice(''); setCounselorId('');
    setForm(null); setDetails({});
    Promise.all([api.get(`/sales-sheet/management/${row.id}/registration`), api.get('/sales-sheet/post-counselors'), api.get(`/sales-sheet/forms/management/${row.id}`, { skipCache: true })])
      .then(([registration, list, formResponse]) => {
        if (!live) return;
        setData(registration.data.registration);
        setFields(registration.data.registration.fields);
        setCounselors(list.data.counselors || []);
        setForm(formResponse.data);
        setDetails(formResponse.data.values || {});
      })
      .catch((err) => live && setError(err.response?.data?.message || 'Registration could not be loaded'));
    return () => { live = false; };
  }, [row]);

  const set = (key) => (event) => setFields((current) => ({ ...current, [key]: event.target.value }));
  const sent = data?.status === 'sent';
  // Sent, but the Post Counselor has not saved the record yet: still correctable here. After that only the Admin can
  // (the correction then also goes to the patient, the PO paper, Package Not Bought ...); the phase stays.
  const pcSaved = sent && Boolean(data?.postCounselingSaved);
  const locked = pcSaved && !isAdmin;
  const visibleDefs = (data?.fieldDefs || []).filter((definition) => !definition.onlyFor || definition.onlyFor === fields.category);
  const missing = visibleDefs.filter((definition) => definition.required && !String(fields[definition.key] || '').trim()).map((definition) => definition.label);

  const detailColumns = (form?.columns || []).filter((column) => columnSection(column) === 'details');
  const childImage = childImageColumnOf(detailColumns);
  const childImageMissing = Boolean(childImage) && !String(details[childImage.id] || '').trim();
  // Reception details are saved one field at a time, only the ones that changed.
  const saveDetails = async () => {
    for (const column of detailColumns) {
      if (LOCKED_COLUMNS.has(column.id)) continue;
      const before = form.values?.[column.id] || '';
      const next = details[column.id] || '';
      if (before === next) continue;
      await api.patch(`/sales-sheet/forms/management/${row.id}/field`, { columnId: column.id, source: 'reception', previousValue: before, value: next });
      setForm((old) => ({ ...old, values: { ...old.values, [column.id]: next } }));
    }
  };

  const save = async () => {
    setBusy(true); setError(''); setNotice('');
    try {
      await saveDetails();
      const { data: saved } = await api.put(`/sales-sheet/management/${row.id}/registration`, { fields });
      if (saved?.registration) { setData(saved.registration); setFields(saved.registration.fields); }
      const synced = saved?.synced;
      setNotice(synced?.updated?.length ? `Saved — also updated: ${synced.updated.join(', ')}` : 'Saved');
      if (synced?.failed?.length) setError(`Saved, but not updated: ${synced.failed.join('; ')}`);
      onChanged?.();
    }
    catch (err) { setError(err.response?.data?.message || 'Could not save'); }
    finally { setBusy(false); }
  };
  const complete = () => {
    const toFill = [...missing, ...(childImageMissing ? [childImage.label] : [])];
    if (toFill.length) { setError(`Please fill: ${toFill.join(', ')}`); return; }
    setError(''); setStep('send');
  };
  const send = async () => {
    if (!counselorId) { setError('Choose a Post Counselor'); return; }
    setBusy(true); setError('');
    try {
      await saveDetails();
      const response = await api.post(`/sales-sheet/management/${row.id}/registration/send`, { fields, postCounselorId: counselorId });
      setData(response.data.registration); setStep('done'); onChanged?.();
    } catch (err) { setError(err.response?.data?.message || 'Could not send'); }
    finally { setBusy(false); }
  };

  const isMental = fields.category === 'mental_health';
  return (
    <Modal open={Boolean(row)} onClose={onClose} title="Registration details" className="max-w-3xl">
      {!data && !error && <p className="py-8 text-center text-sm text-charcoal/55">Loading...</p>}
      {error && <div className="mb-3 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
      {data && step === 'done' && (
        <div className="space-y-4 text-center">
          <p className="text-sm text-charcoal/70">Registration complete. <b>{fields.patientName}</b> ({data.patientId}) was sent to <b>{data.postCounselorName}</b>.</p>
          <Button onClick={onClose} className="w-full">Okay</Button>
        </div>
      )}
      {data && step === 'send' && (
        <div className="space-y-4">
          <p className="text-sm text-charcoal/70">Send <b>{fields.patientName}</b> ({data.patientId}) to which Post Counselor?</p>
          <select value={counselorId} onChange={(event) => setCounselorId(event.target.value)} className={selectClass}>
            <option value="">Select Post Counselor</option>
            {counselors.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
          <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setStep('form')}>Back</Button><Button onClick={send} disabled={busy}>{busy ? 'Sending...' : 'Send to Post Counselor'}</Button></div>
        </div>
      )}
      {data && step === 'form' && (
        <div className="space-y-4">
          {sent && (locked
            ? <div className="rounded border border-sage/40 bg-sage/10 px-3 py-2 text-sm text-charcoal">Sent to <b>{data.postCounselorName}</b>, who has saved the post-counselling record. Only the Admin can change these details now.</div>
            : pcSaved
            ? <div className="rounded border border-[#93C5FD] bg-[#EFF6FF] px-3 py-2 text-sm text-[#1E3A5F]"><b>Admin edit.</b> {data.postCounselorName} has saved the post-counselling record. When you save, the change also goes to the patient record, the PO paper, Package Not Bought and the appointment / sales sheet — wherever the old value is still there (a value changed there since is kept). The phase stays. Bills already issued are not changed.</div>
            : <div className="rounded border border-[#FCD34D] bg-[#FFFBEB] px-3 py-2 text-sm text-[#78350F]">Sent to <b>{data.postCounselorName}</b>. You can still correct these details until the Post Counselor saves the record - press "Save changes".</div>)}
          {!sent && data.returned && (
            <div className="rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-3 py-2 text-sm text-[#7F1D1D]">
              <p className="font-bold">Sent back by {data.returned.byName} · {new Date(data.returned.at).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</p>
              <p className="mt-0.5 whitespace-pre-wrap">{data.returned.reason}</p>
              <p className="mt-1 text-xs text-[#991B1B]">Correct the details below, then press "Registration complete" to send the patient again.</p>
            </div>
          )}
          <div className="rounded-lg border border-sage/40 bg-sage/10 px-3 py-2 text-sm"><span className="text-charcoal/60">Patient ID</span> <b className="ml-1 text-base text-charcoal">{data.patientId}</b><span className="ml-3 text-xs text-charcoal/50">Appointment {data.appointmentCode}{data.meta?.tokenNumber ? ` · Token ${data.meta.tokenNumber}` : ''}{data.meta?.arrivalTime ? ` · Arrived ${data.meta.arrivalTime}` : ''}</span></div>
          {data.existingPatient && (
            <div className="rounded-lg border border-sky-300 bg-sky-50 px-3 py-2 text-sm text-sky-950">
              <b>Existing patient</b> · old Patient ID kept, no new ID was made. Details below come from the patient's record where they were empty.
              {data.existingPatient.nextPhase ? <> This visit's purchase will go into <b>Phase {data.existingPatient.nextPhase}</b>.</> : <> <b>All phases are already in use.</b></>}
            </div>
          )}
          {(data.groups || []).map(([groupKey, groupLabel]) => {
            const defs = visibleDefs.filter((definition) => definition.group === groupKey);
            if (!defs.length) return null;
            return (
              <fieldset key={groupKey} disabled={locked || busy} className="space-y-2">
                <legend className="text-sm font-bold text-charcoal">{groupLabel}</legend>
                <div className="grid gap-3 sm:grid-cols-2">
                  {defs.map((definition) => {
                    const label = `${definition.label}${definition.required ? ' *' : ''}`;
                    if (definition.type === 'checkbox') {
                      const ticked = fields[definition.key] === 'Yes';
                      return (
                        <label key={definition.key} className={`flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2.5 text-sm font-semibold sm:col-span-2 ${ticked ? 'border-sage/50 bg-sage/10 text-charcoal' : 'border-[#FDBA74] bg-[#FFF7ED] text-[#9A3412]'}`}>
                          <input type="checkbox" checked={ticked} onChange={(event) => setFields((current) => ({ ...current, [definition.key]: event.target.checked ? 'Yes' : '' }))} className="h-4 w-4 accent-[#5B7B65]" />
                          {label}
                        </label>
                      );
                    }
                    if (definition.type === 'select') {
                      return (
                        <div key={definition.key}>
                          <label className="mb-1.5 block text-sm font-medium text-charcoal">{label}</label>
                          <select value={fields[definition.key] || ''} onChange={set(definition.key)} className={selectClass} disabled={pcSaved && definition.key === 'phase'} title={pcSaved && definition.key === 'phase' ? 'The purchase is in this phase: it is not changed here' : undefined}>
                            <option value="">Select</option>
                            {definition.options.map((option) => <option key={option} value={option}>{definition.optionLabels?.[option] || option}</option>)}
                          </select>
                        </div>
                      );
                    }
                    return <Input key={definition.key} label={label} type={definition.type === 'date' ? 'date' : 'text'} inputMode={definition.type === 'tel' ? 'tel' : undefined} value={fields[definition.key] || ''} onChange={set(definition.key)} maxLength={definition.max} />;
                  })}
                </div>
              </fieldset>
            );
          })}
          {detailColumns.length > 0 && (
            <div className="space-y-3 border-t border-cardline pt-4">
              <div><p className="text-sm font-bold text-charcoal">Reception details</p><p className="text-xs text-charcoal/55">Kept at reception. Only the registration details above go to the Post Counselor.</p></div>
              <div className="grid gap-3 sm:grid-cols-2">
                {detailColumns.map((column) => (
                  <div key={column.id} className="min-w-0">
                    <p className="mb-1 text-xs font-semibold text-charcoal/80">{column.label}{column.required || column.id === childImage?.id ? ' *' : ''}</p>
                    {locked || busy || LOCKED_COLUMNS.has(column.id) || !form.canEdit
                      ? <Value column={column} value={details[column.id] || ''} />
                      : <Field column={column} value={details[column.id] || ''} onChange={(next) => setDetails((old) => ({ ...old, [column.id]: next }))} onError={setError} onUploading={setUploading} />}
                    {!sent && column.id === childImage?.id && childImageMissing && <p className="mt-1 text-[11.5px] font-semibold text-[#9A3412]">Required for Registration complete</p>}
                  </div>
                ))}
              </div>
            </div>
          )}
          {sent && !locked && (
            <div className="flex flex-wrap items-center justify-end gap-2">
              {notice && <span className="mr-auto text-sm font-semibold text-sage">{notice}</span>}
              <Button onClick={() => { if (missing.length) { setError(`Please fill: ${missing.join(', ')}`); return; } save(); }} disabled={busy || uploading}>{busy ? 'Saving...' : 'Save changes'}</Button>
            </div>
          )}
          {!sent && (
            <div className="flex flex-wrap items-center justify-end gap-2">
              {notice && <span className="mr-auto text-sm font-semibold text-sage">{notice}</span>}
              <Button variant="outline" onClick={save} disabled={busy || uploading}>Save</Button>
              <Button onClick={complete} disabled={busy || uploading}>Registration complete</Button>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
};

export default RegistrationModal;
