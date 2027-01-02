import { useId, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { poInput } from '../purchaseOrders/CreatePurchaseOrderModal.jsx';

const num = (v) => (Number.isInteger(Number(v)) ? String(v) : String(Math.round(Number(v) * 1000) / 1000));

const KIND_TAG = { formulation: 'Formulation', medicine: 'Medicine', component: 'Raw material' };

// The name of a medicine added to a formulation sheet: a list of Stocks items to pick from (the formulations, or the
// components), searched by what is typed. A name that is not in the list can still be typed (a new medicine).
// `medicines`: [{ code, name, nameHindi, kind, unit, available, components }]; `pickedCode`: the Stocks item chosen here.
// `noun`: what the list holds ("formulation" / "component"), for the texts.
export default function MedicineNamePicker({ value, pickedCode = '', medicines = [], noun = 'medicine', onType, onPick }) {
  const id = useId();
  const input = useRef(null);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const terms = String(value || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  const picked = medicines.find((m) => m.code === pickedCode) || null;
  // After a pick the box holds that medicine's name: the whole list shows again, so another one can be chosen.
  const searching = terms.length > 0 && !(picked && picked.name === value);
  const matches = open ? medicines.filter((m) => !searching || terms.every((t) => `${m.code} ${m.name} ${m.nameHindi || ''}`.toLowerCase().includes(t))) : [];
  const close = () => { setOpen(false); setActiveIndex(-1); };
  const pick = (medicine) => { onPick(medicine); close(); };
  const onKeyDown = (event) => {
    if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); close(); return; }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) { setOpen(true); return; }
      if (!matches.length) return;
      const next = event.key === 'ArrowDown' ? Math.min(activeIndex + 1, matches.length - 1) : Math.max(activeIndex - 1, 0);
      setActiveIndex(next);
      document.getElementById(`${id}-option-${next}`)?.scrollIntoView({ block: 'nearest' });
      return;
    }
    if (event.key === 'Enter' && open && matches[activeIndex]) { event.preventDefault(); pick(matches[activeIndex]); }
  };
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-charcoal">Medicine name <span className="text-red-700">*</span></label>
      <div className="relative">
        <input
          ref={input}
          id={id}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={open ? `${id}-options` : undefined}
          aria-activedescendant={open && activeIndex >= 0 ? `${id}-option-${activeIndex}` : undefined}
          aria-required="true"
          autoComplete="off"
          className={`${poInput} !pr-9`}
          placeholder={`Search a ${noun} by name or code`}
          value={value}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onBlur={close}
          onChange={(event) => { setOpen(true); setActiveIndex(-1); onType(event.target.value); }}
          onKeyDown={onKeyDown}
        />
        <button type="button" tabIndex={-1} aria-label={`Show the ${noun}s in Stocks`} className="absolute inset-y-0 right-0 flex items-center rounded-r-lg px-2.5 text-sage hover:bg-sage/10" onMouseDown={(event) => event.preventDefault()} onClick={() => { if (open) close(); else { setOpen(true); input.current?.focus(); } }}><ChevronDown size={15} /></button>
        {open && (
          <div className="absolute inset-x-0 top-full z-20 mt-1 rounded-lg border border-cardline bg-white shadow-lg">
            <ul id={`${id}-options`} role="listbox" aria-label={`${noun}s in Stocks`} className="max-h-64 overflow-auto">
              {matches.map((m, index) => (
                <li
                  key={m.code}
                  id={`${id}-option-${index}`}
                  role="option"
                  aria-selected={m.code === pickedCode}
                  className={`flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-sm text-charcoal hover:bg-sage/10 ${index === activeIndex ? 'bg-sage/15' : ''}`}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => pick(m)}
                >
                  <span className="min-w-0">
                    <span className="block break-words font-semibold">{m.name}{m.nameHindi ? <span className="font-normal text-charcoal/60"> · {m.nameHindi}</span> : null}</span>
                    <span className="block text-xs text-charcoal/60"><span className="font-mono">{m.code}</span> · {num(m.available)} {m.unit} in stock{m.components ? ` · ${m.components} components` : ''}{m.kind && KIND_TAG[m.kind] && noun === 'component' ? ` · ${KIND_TAG[m.kind]}` : ''}</span>
                  </span>
                  {m.code === pickedCode && <Check size={14} className="shrink-0 text-sage" />}
                </li>
              ))}
            </ul>
            {!matches.length && <p role="status" className="px-3 py-2 text-sm text-charcoal/60">{medicines.length ? `No ${noun} in Stocks matches "${String(value).trim()}". It will be added as a new medicine.` : `There is no ${noun} in Stocks yet. Type the name of the new medicine.`}</p>}
          </div>
        )}
      </div>
      {picked ? <p className="mt-1 text-[11px] text-charcoal/60">From Stocks: <span className="font-mono">{picked.code}</span> · {num(picked.available)} {picked.unit} in stock · its stock goes down by the Total quantity at preparation{picked.components ? ` · its ${picked.components} components come on the sheet when you save` : ''}</p>
        : String(value || '').trim() ? <p className="mt-1 text-[11px] font-semibold text-amber-900">Not picked from the list: this will be a new medicine.</p> : null}
    </div>
  );
}
