import { Link } from 'react-router-dom';
import { Check } from 'lucide-react';

// A row of steps joined by one continuous line (the hiring journey, the employee journey). Each step:
// { key, label, sub, warn, to, state: 'now' | 'done' | '' }. On a phone the row scrolls sideways.
export default function StepTrack({ title, steps, action = null }) {
  const last = steps.length - 1;
  return (
    <nav aria-label={title} className="rounded-[14px] border border-[#E8DFCB] bg-white px-3 pb-3.5 pt-3 shadow-card sm:px-4">
      <div className="mb-3 flex items-center justify-between gap-2 px-1">
        <p className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-charcoal/45">{title}</p>
        {action}
      </div>
      <div className="-mx-1 overflow-x-auto px-1 pb-0.5">
        <ol className="flex" style={{ minWidth: `${steps.length * 112}px` }}>
          {steps.map((step, index) => {
            const now = step.state === 'now';
            const done = step.state === 'done';
            const circle = now
              ? 'bg-[#D9B66F] text-teal-950 ring-[#FBF3E2]'
              : done ? 'bg-[#2F7D55] text-white ring-white' : 'bg-teal-950 text-offwhite-100 ring-white';
            const body = (
              <>
                <span className={`relative flex h-8 w-8 items-center justify-center rounded-full font-display text-[13px] font-bold ring-4 transition ${circle}`}>
                  {done ? <Check size={15} strokeWidth={3} aria-hidden="true" /> : index + 1}
                  {step.warn && <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-[#F97316] ring-2 ring-white" />}
                </span>
                <span className={`mt-2 block max-w-full truncate px-1 text-[13px] font-bold ${now ? 'text-teal-800' : 'text-charcoal'}`}>{step.label}</span>
                <span className="block max-w-full truncate px-1 text-[11.5px] text-charcoal/55" title={step.sub}>{step.sub}</span>
                {step.warn && <span className="mt-1 inline-block max-w-full truncate rounded-full bg-[#FFF1E6] px-2 py-0.5 text-[10.5px] font-bold text-[#C2410C]" title={step.warn}>{step.warn}</span>}
              </>
            );
            const cell = `group relative z-10 flex w-full flex-col items-center rounded-lg pb-1 pt-0.5 text-center`;
            return (
              <li key={step.key || step.label} className="relative min-w-0 flex-1">
                {/* The line: from the previous circle's centre to the next one's, behind the circles. */}
                {index > 0 && <span aria-hidden="true" className={`absolute left-0 right-1/2 top-[18px] h-[2px] ${done || now ? 'bg-teal-700/40' : 'bg-[#E3D9C6]'}`} />}
                {index < last && <span aria-hidden="true" className={`absolute left-1/2 right-0 top-[18px] h-[2px] ${done ? 'bg-teal-700/40' : 'bg-[#E3D9C6]'}`} />}
                {step.to
                  ? <Link to={step.to} aria-current={now ? 'step' : undefined} className={`${cell} hover:[&>span:first-child]:scale-110`}>{body}</Link>
                  : <span aria-current={now ? 'step' : undefined} className={cell}>{body}</span>}
              </li>
            );
          })}
        </ol>
      </div>
    </nav>
  );
}
