import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import api from '../../api/axios.js';
import Button from '../../components/ui/Button.jsx';
import Modal from '../../components/ui/Modal.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { isHrAdminUser } from '../constants.js';
import { errorText } from '../useHr.js';
import { Field, Loading, Notice, inputClass } from './HrUi.jsx';

// The Delete button of an HR record. Only the HR Admin and the Super Admin see it. It first reads what the delete would
// do (what goes with it, or what stops it), then asks for the reason. A copy is kept in Admin panel > Deleted records.
//   kind: a key of backend services/deleteKinds.js.   label="": only the bin icon (table rows).   onDeleted(message): the page reads its list again.
export default function DeleteRecord({ kind, id, name, onDeleted, label = 'Delete', size = 'sm', className = '' }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [check, setCheck] = useState(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!isHrAdminUser(user)) return null;

  const start = (event) => {
    event.stopPropagation();
    setOpen(true); setCheck(null); setReason(''); setError('');
    api.get(`/hr/admin/records/${kind}/${id}/check`, { skipCache: true }).then(({ data }) => setCheck(data)).catch((err) => setError(errorText(err, 'This could not be checked. Try again.')));
  };
  const submit = async (event) => {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      const { data } = await api.delete(`/hr/admin/records/${kind}/${id}`, { data: { reason: reason.trim() } });
      setOpen(false);
      onDeleted?.(data.message);
    } catch (err) { setError(errorText(err, 'This could not be deleted. Try again.')); } finally { setBusy(false); }
  };
  const blocked = check?.blockers?.length > 0;

  return (
    // Clicks stay inside: on a table row that opens on click, Delete must not also open the row.
    <span className="inline-flex" onClick={(e) => e.stopPropagation()}>
      <Button size={size} variant="ghost" aria-label={label ? undefined : `Delete ${name || 'this record'}`} title={label ? undefined : 'Delete'} className={`!text-[#9F1D1D] hover:!bg-[#FDE2E1] ${className}`} onClick={start}><Trash2 size={13} />{label}</Button>
      <Modal open={open} onClose={() => !busy && setOpen(false)} title={`Delete: ${check?.title || name || ''}`}>
        <form onSubmit={submit} className="space-y-4">
          {!check && !error && <Loading>Checking what this would delete...</Loading>}
          {check && blocked && (
            <Notice tone="warn"><b>This {check.kindLabel.toLowerCase()} cannot be deleted yet.</b><ul className="mt-1 list-disc pl-5">{check.blockers.map((line) => <li key={line}>{line}</li>)}</ul></Notice>
          )}
          {check && !blocked && (
            <>
              <p className="text-[13.5px] text-charcoal/80">This {check.kindLabel.toLowerCase()} leaves its page for everyone.{check.also.length > 0 && <> Deleted with it: <b>{check.also.join(', ')}</b>.</>} A full copy is kept in <b>Deleted records</b> (Admin panel), from where you can put it back.</p>
              <Field label="Why are you deleting it" required><textarea className={`${inputClass} min-h-[76px]`} required minLength={3} maxLength={500} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Added by mistake, test entry, duplicate" /></Field>
            </>
          )}
          {error && <Notice tone="error">{error}</Notice>}
          <div className="flex justify-end gap-2 border-t border-cardline pt-4">
            <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>{blocked ? 'Close' : 'Cancel'}</Button>
            {check && !blocked && <Button type="submit" variant="danger" disabled={busy}><Trash2 size={14} />{busy ? 'Deleting...' : `Delete ${check.kindLabel.toLowerCase()}`}</Button>}
          </div>
        </form>
      </Modal>
    </span>
  );
}
