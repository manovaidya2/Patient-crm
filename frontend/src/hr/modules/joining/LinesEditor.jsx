import { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import Button from '../../../components/ui/Button.jsx';
import Modal from '../../../components/ui/Modal.jsx';
import { Notice, inputClass } from '../../components/HrUi.jsx';

// Edits one of the joining lists (checklist, TRP criteria, not-selected grounds, skills, KPIs) as rows.
// columns: [{ key, label, type: 'text' | 'number' | 'select' | 'check', options?: [[value, label]], width? }]
// For a list of plain lines pass columns = null: each row is a string.
export default function LinesEditor({ open, title, hint, rows: initial, columns, blank, onClose, onSave, busy, error }) {
  const [rows, setRows] = useState(initial || []);
  useEffect(() => { if (open) setRows((initial || []).map((r) => (columns ? { ...r } : r))); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (index, key, value) => setRows((prev) => prev.map((row, i) => (i !== index ? row : columns ? { ...row, [key]: value } : value)));
  const remove = (index) => setRows((prev) => prev.filter((_, i) => i !== index));
  return (
    <Modal open={open} onClose={() => !busy && onClose()} title={title} className="max-w-3xl">
      <div className="space-y-3">
        {hint && <p className="text-[13px] text-charcoal/65">{hint}</p>}
        <ol className="space-y-2">
          {rows.map((row, index) => (
            <li key={columns ? row.key || `new-${index}` : `l-${index}`} className="flex flex-wrap items-center gap-2 rounded-lg border border-[#F0E8D8] bg-offwhite-100/60 p-2">
              <span className="w-6 text-right text-xs font-bold text-charcoal/40">{index + 1}</span>
              {columns ? columns.map((col) => (
                <label key={col.key} className={`min-w-0 ${col.width || 'flex-1'}`}>
                  <span className="sr-only">{col.label}</span>
                  {col.type === 'select' ? (
                    <select className={inputClass} value={row[col.key] ?? ''} onChange={(e) => set(index, col.key, e.target.value)}>{col.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                  ) : col.type === 'check' ? (
                    <span className="flex items-center gap-1.5 text-xs font-semibold text-charcoal/70"><input type="checkbox" checked={Boolean(row[col.key])} onChange={(e) => set(index, col.key, e.target.checked)} />{col.label}</span>
                  ) : (
                    <input className={inputClass} type={col.type === 'number' ? 'number' : 'text'} step="any" placeholder={col.label} value={row[col.key] ?? ''} onChange={(e) => set(index, col.key, e.target.value)} />
                  )}
                </label>
              )) : (
                <input className={`${inputClass} flex-1`} value={row} onChange={(e) => set(index, null, e.target.value)} aria-label={`Line ${index + 1}`} />
              )}
              <button type="button" aria-label="Remove this line" title="Remove" onClick={() => remove(index)} className="rounded-md p-1.5 text-charcoal/45 hover:bg-[#FBECE9] hover:text-[#8C3B2E]"><Trash2 size={14} /></button>
            </li>
          ))}
        </ol>
        <Button variant="outline" size="sm" onClick={() => setRows((prev) => [...prev, columns ? { ...blank } : ''])}><Plus size={14} />Add a line</Button>
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex justify-end gap-2 border-t border-cardline pt-4">
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={() => onSave(rows)} disabled={busy}>{busy ? 'Saving...' : 'Save list'}</Button>
        </div>
      </div>
    </Modal>
  );
}
