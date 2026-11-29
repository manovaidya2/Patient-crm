import { useId, useRef, useState } from 'react';
import { Check, ChevronDown, Pencil, Plus, Search, X } from 'lucide-react';
import Button from '../ui/Button.jsx';
import { FieldLabel, poInput } from '../purchaseOrders/CreatePurchaseOrderModal.jsx';
import MedicineNameEditor from './MedicineNameEditor.jsx';

export const extraComponentsComplete = (components = []) => components.every((component) => component.code && component.name && component.unit && Number(component.qty) > 0 && Number.isFinite(Number(component.qty)));

function ComponentStockPicker({ label, component, stockOptions, selectedCodes, units, onCreateStock, onSelect }) {
  const id = useId();
  const input = useRef(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(-1);
  const [newStock, setNewStock] = useState(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const searchTerms = query.trim().toLowerCase().split(/\s+/);
  const matches = open ? stockOptions.filter((stock) => {
    const text = `${stock.code} ${stock.name} ${stock.unit}`.toLowerCase();
    return !selectedCodes.has(stock.code) && searchTerms.every((term) => text.includes(term));
  }) : [];

  const close = () => {
    setOpen(false);
    setQuery('');
    setActiveIndex(-1);
  };
  const select = (stock) => {
    onSelect(stock);
    close();
  };
  const startCreating = () => {
    setNewStock({ code: '', name: query.trim().slice(0, 120), unit: '' });
    setError('');
    close();
  };
  const create = async () => {
    setCreating(true);
    setError('');
    try {
      const stock = await onCreateStock({ code: newStock.code.trim(), name: newStock.name.trim(), unit: newStock.unit });
      select(stock);
      setNewStock(null);
    } catch (err) {
      setError(err.response?.data?.message || 'Could not create the stock component.');
    } finally {
      setCreating(false);
    }
  };
  const lastIndex = matches.length;
  const handleKeyDown = (event) => {
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      if (!open) return;
      const next = event.key === 'ArrowDown'
        ? Math.min(activeIndex + 1, lastIndex)
        : activeIndex < 0 ? lastIndex : Math.max(activeIndex - 1, 0);
      setActiveIndex(next);
      document.getElementById(`${id}-option-${next}`)?.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Enter' && open) {
      event.preventDefault();
      if (activeIndex === lastIndex || !matches.length) startCreating();
      else {
        const stock = matches[activeIndex] ?? (matches.length === 1 ? matches[0] : null);
        if (stock) select(stock);
      }
    }
  };

  const Icon = open ? Search : component.code ? Pencil : ChevronDown;
  if (newStock) return (
    <div className="space-y-2 rounded-lg border border-cardline bg-offwhite-100 p-2">
      <p className="text-sm font-semibold text-charcoal">New stock component</p>
      <FieldLabel label="Component name" required>
        <input autoFocus className={poInput} maxLength={120} value={newStock.name} onChange={(event) => setNewStock({ ...newStock, name: event.target.value })} />
      </FieldLabel>
      <FieldLabel label="Stock code" required>
        <input className={poInput} maxLength={40} value={newStock.code} onChange={(event) => setNewStock({ ...newStock, code: event.target.value.toUpperCase() })} />
      </FieldLabel>
      <FieldLabel label="Unit" required>
        <select className={poInput} value={newStock.unit} onChange={(event) => setNewStock({ ...newStock, unit: event.target.value })}>
          <option value="">Select unit</option>
          {units.map((unit) => <option key={unit} value={unit}>{unit}</option>)}
        </select>
      </FieldLabel>
      <p className="text-xs text-charcoal/60">New items start with zero available stock.</p>
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={creating || !newStock.code.trim() || !newStock.name.trim() || !newStock.unit} onClick={create}>
          {creating ? 'Creating...' : 'Create stock component'}
        </Button>
        <Button size="sm" variant="outline" disabled={creating} onClick={() => setNewStock(null)}>Cancel</Button>
      </div>
    </div>
  );
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-charcoal">
        {label} <span className="text-red-700">*</span>
      </label>
      <div className="relative">
        <input
          ref={input}
          id={id}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={open ? `${id}-options` : undefined}
          aria-activedescendant={open && activeIndex >= 0 && activeIndex <= lastIndex ? `${id}-option-${activeIndex}` : undefined}
          aria-required="true"
          autoComplete="off"
          className={`${poInput} !pr-9`}
          placeholder={open ? 'Search by code, name or unit' : 'Select from Stock'}
          title={!open && component.code ? `${component.code} - ${component.name} (${component.unit})` : undefined}
          value={open ? query : component.code ? `${component.code} - ${component.name}` : ''}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onBlur={close}
          onChange={(event) => {
            setOpen(true);
            setQuery(event.target.value);
            setActiveIndex(-1);
          }}
          onKeyDown={handleKeyDown}
        />
        {open
          ? <Search size={15} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-charcoal/50" />
          : <button
              type="button"
              className="absolute inset-y-0 right-0 flex items-center rounded-r-lg px-2.5 text-sage hover:bg-sage/10"
              aria-label={`${component.code ? 'Edit' : 'Select'} ${label.toLowerCase()}`}
              onClick={() => {
                setOpen(true);
                input.current?.focus();
              }}
            ><Icon size={15} /></button>}
        {open && <div className="absolute inset-x-0 top-full z-20 mt-1 rounded-lg border border-cardline bg-white shadow-lg">
          <ul id={`${id}-options`} role="listbox" aria-label={`${label} stock options`} className="max-h-56 overflow-auto">
            {matches.map((stock, index) => <li
              key={stock.code}
              id={`${id}-option-${index}`}
              role="option"
              aria-selected={stock.code === component.code}
              className={`flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-sm text-charcoal hover:bg-sage/10 ${index === activeIndex ? 'bg-sage/15' : ''}`}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => select(stock)}
            >
              <span className="min-w-0 break-words">{stock.code} - {stock.name} ({stock.unit})</span>
              {stock.code === component.code && <Check size={14} className="shrink-0 text-sage" />}
            </li>)}
            <li
              id={`${id}-option-${lastIndex}`}
              role="option"
              aria-selected="false"
              className={`flex cursor-pointer items-center gap-2 border-t border-cardline px-3 py-2 text-sm font-semibold text-sage hover:bg-sage/10 ${activeIndex === lastIndex ? 'bg-sage/15' : ''}`}
              onMouseDown={(event) => event.preventDefault()}
              onClick={startCreating}
            ><Plus size={15} className="shrink-0" />Add new stock component</li>
          </ul>
          {!matches.length && <p role="status" className="px-3 py-2 text-sm text-charcoal/60">No matching stock items.</p>}
        </div>}
      </div>
    </div>
  );
}

export default function ExtraComponentsEditor({ components = [], onChange, stockOptions = [], medicineName, units, onCreateStock }) {
  const editorId = useId();
  const nextRow = useRef(0);
  const update = (index, patch) => onChange(components.map((component, row) => row === index ? { ...component, ...patch } : component));

  return <section className="space-y-2 sm:col-span-2" aria-label={`Additional components for ${medicineName}`}>
    {components.map((component, index) => <div key={component.rowId ?? component.code} className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2 rounded-lg border border-cardline bg-white p-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,110px)_auto]">
      <div className="col-span-2 min-w-0 lg:col-span-1">
        <ComponentStockPicker
          label={`Component ${index + 1}`}
          component={component}
          stockOptions={stockOptions}
          selectedCodes={new Set(components.filter((_, row) => row !== index).map((item) => item.code))}
          units={units}
          onCreateStock={onCreateStock}
          onSelect={(stock) => {
            if (stock.code !== component.code) update(index, { code: stock.code, name: stock.name, unit: stock.unit, qty: component.code ? '' : component.qty });
          }}
        />
      </div>
      <FieldLabel label={`Quantity${component.unit ? ` (${component.unit})` : ''}`} required>
        <input aria-label={`Component ${index + 1} quantity`} className={poInput} type="number" min="0.001" step="0.001" value={component.qty} onChange={(event) => update(index, { qty: event.target.value })} />
      </FieldLabel>
      <button type="button" className="rounded p-2 text-[#8C3B2E] hover:bg-red-50" aria-label={`Remove component ${index + 1}`} onClick={() => onChange(components.filter((_, row) => row !== index))}><X size={15} /></button>
      {component.code && <div className="col-span-full text-xs text-charcoal/70">
        <span className="mr-1">Display name</span>
        <MedicineNameEditor name={component.name} fieldLabel="component name" canEdit onSave={(name) => update(index, { name })} />
      </div>}
    </div>)}
    <Button size="sm" variant="outline" disabled={components.length >= 50} onClick={() => onChange([...components, { rowId: `${editorId}-${nextRow.current++}`, code: '', name: '', unit: '', qty: '' }])}>
      <Plus size={13} />Add more component
    </Button>
  </section>;
}
