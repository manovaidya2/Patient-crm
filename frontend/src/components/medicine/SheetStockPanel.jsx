import { AlertTriangle, CheckCircle2 } from 'lucide-react';

const num = (v) => (v == null || Number.isNaN(Number(v)) ? '-' : Number.isInteger(Number(v)) ? String(v) : String(Math.round(Number(v) * 1000) / 1000));
const KIND = { medicine: 'Medicine', component: 'Component', packing: 'Packing' };

// Beside "Edit sheet": what this sheet will draw from stock, worked out again on every change. Nothing is drawn here;
// stock moves at preparation. `rows` / `fresh` come from utils/sheetFormula.js sheetStockNeeds.
export default function SheetStockPanel({ rows = [], fresh = [] }) {
  const short = rows.filter((r) => r.status === 'short');
  const missing = rows.filter((r) => r.status === 'missing');
  const manual = rows.filter((r) => r.status === 'manual');
  return (
    <aside aria-label="Stock this sheet will draw" className="min-w-0 rounded-lg border border-cardline bg-white xl:sticky xl:top-4 xl:max-h-[calc(100vh-2rem)] xl:self-start xl:overflow-auto">
      <div className="border-b border-cardline px-3 py-2.5">
        <p className="font-display text-sm font-bold text-charcoal">Stock this sheet will draw</p>
        <p className="text-[11px] text-charcoal/55">Changes as you edit. Nothing is drawn now; stock goes down at preparation.</p>
      </div>
      {!rows.length && !fresh.length ? <p className="px-3 py-6 text-center text-sm text-charcoal/55">Nothing on the sheet is drawn from stock yet.</p> : (
        <table className="w-full text-sm">
          <thead className="bg-[#FBF7ED] text-[10.5px] font-bold uppercase tracking-wide text-charcoal/60"><tr><th className="px-3 py-2 text-left">Stock item</th><th className="px-2 py-2 text-right">Needed</th><th className="px-3 py-2 text-right">Now → after</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.code} className={`border-t border-[#F0E8D8] align-top ${r.status === 'short' || r.status === 'missing' ? 'bg-[#8C3B2E]/8' : r.status === 'manual' ? 'bg-amber-50/70' : ''}`}>
                <td className="px-3 py-2">
                  <b className="break-words text-charcoal">{r.name}</b>
                  <span className="block font-mono text-[11px] text-charcoal/55">{r.code}</span>
                  <span className="block text-[11px] text-charcoal/60">{r.formulaOf ? 'Component' : KIND[r.kind] || 'Item'} · {r.for.join(', ')}</span>
                </td>
                <td className="whitespace-nowrap px-2 py-2 text-right font-mono font-bold text-[#8C3B2E]">−{num(r.qty)} {r.unit}{r.needInStock != null && r.stockUnit !== r.unit ? <span className="block text-[11px] font-normal text-charcoal/55">= {num(r.needInStock)} {r.stockUnit}</span> : null}</td>
                <td className="whitespace-nowrap px-3 py-2 text-right font-mono">
                  {r.status === 'missing' ? <span className="font-sans text-[11px] font-bold text-[#8C3B2E]">Not in Stocks</span>
                    : r.status === 'manual' ? <><span>{num(r.available)} {r.stockUnit}</span><span className="block font-sans text-[11px] font-semibold text-amber-900">actual {r.stockUnit} entered at preparation</span></>
                      : <><span className="text-charcoal/60">{num(r.available)} → </span><b className={r.status === 'short' ? 'text-[#8C3B2E]' : 'text-charcoal'}>{num(r.after)}</b>{r.status === 'short' && <span className="block font-sans text-[11px] font-bold text-[#8C3B2E]">short by {num(-r.after)} {r.stockUnit}</span>}</>}
                </td>
              </tr>
            ))}
            {fresh.map((m, index) => (
              <tr key={`new-${index}`} className="border-t border-[#F0E8D8] bg-sky-50/70 align-top">
                <td className="px-3 py-2"><b className="break-words text-charcoal">{m.name}</b><span className="block text-[11px] font-semibold text-sky-900">{m.saved ? 'Not linked to Stocks: picked at preparation' : 'New medicine: added to Stocks when you save'}</span></td>
                <td className="whitespace-nowrap px-2 py-2 text-right font-mono font-bold text-[#8C3B2E]">−{num(m.qty)} {m.unit}</td>
                <td className="px-3 py-2 text-right text-[11px] text-charcoal/50">-</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {(rows.length > 0 || fresh.length > 0) && (
        <p className={`flex items-start gap-1.5 border-t border-cardline px-3 py-2 text-xs font-semibold ${short.length || missing.length ? 'text-[#8C3B2E]' : manual.length ? 'text-amber-900' : 'text-emerald-800'}`}>
          {short.length || missing.length ? <AlertTriangle size={14} className="mt-0.5 shrink-0" /> : <CheckCircle2 size={14} className="mt-0.5 shrink-0" />}
          <span>{short.length ? `Short in stock: ${short.map((r) => r.code).join(', ')}. ` : ''}{missing.length ? `Not in Stocks: ${missing.map((r) => r.code).join(', ')}. ` : ''}{!short.length && !missing.length ? `Enough in stock for ${rows.length - manual.length} item${rows.length - manual.length === 1 ? '' : 's'}${manual.length ? `; ${manual.length} entered by hand at preparation` : ''}.` : ''}</span>
        </p>
      )}
    </aside>
  );
}
