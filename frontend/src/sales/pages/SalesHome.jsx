import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CalendarCheck, LayoutDashboard, ShieldCheck, Table2 } from 'lucide-react';
import api from '../../api/axios.js';
import Button from '../../components/ui/Button.jsx';
import { errorText } from '../useSales.js';
import { SALES_PAGES } from '../nav.js';
import { Loading, Notice, PageHeader, Panel } from '../components/SalesUi.jsx';

const SUPER_SETTINGS = '/admin/super/systems';

// One link card of the Sales home.
function Card({ to, icon: Icon, title, children, value }) {
  return (
    <Link to={to} className="group flex items-start gap-3 rounded-[14px] border border-[#E8DFCB] bg-white p-4 shadow-card transition-colors hover:border-teal-700/50">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#E9EFE9] text-teal-700"><Icon size={18} aria-hidden="true" /></span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2 font-display text-[15px] font-bold text-charcoal">{title}{value !== undefined && <span className="rounded-full bg-[#E9EFE9] px-2 py-0.5 text-[11px] font-bold text-sage">{value}</span>}</span>
        <span className="mt-0.5 block text-[13px] leading-relaxed text-charcoal/65">{children}</span>
      </span>
      <ArrowRight size={16} aria-hidden="true" className="mt-1 shrink-0 text-charcoal/35 group-hover:text-teal-700" />
    </Link>
  );
}

// The Super Admin's first page of the Sales system.
export default function SalesHome() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    api.get('/sales/overview', { skipCache: true })
      .then(({ data: body }) => { if (live) setData(body); })
      .catch((err) => { if (live) setError(errorText(err, 'The Sales home could not be loaded. Check the connection and reload.')); });
    return () => { live = false; };
  }, []);

  if (error) return <Notice tone="error">{error}</Notice>;
  if (!data) return <Loading>Opening the Sales system...</Loading>;
  const { system, team } = data;
  const settings = <Link to={SUPER_SETTINGS}><Button size="sm" variant="outline">Business Systems</Button></Link>;

  return (
    <div className="space-y-5">
      <PageHeader title="Sales" icon={LayoutDashboard}>
        Sales is its own business system. The Sales team books appointments and calls parents; a confirmed appointment goes to Operation, and the team keeps seeing what happens to it there.
      </PageHeader>

      {!system.added && <Notice tone="info" action={settings}>Sales is working for its team. It has no tab on top of your sidebar yet: add it in Business Systems to get the tab (and to be able to switch Sales off).</Notice>}
      {system.added && !system.on && <Notice tone="warn" action={settings}>Sales is hidden in Business Systems, so it is switched off for the Sales team (they cannot work). You can still open everything. Show it again to switch it on.</Notice>}

      <div className="grid gap-3 md:grid-cols-2">
        <Card to={SALES_PAGES.access} icon={ShieldCheck} title="Team & Access" value={`${team.active} active`}>
          Make a Sales login, change it, set a new password or switch it off.{team.off > 0 ? ` ${team.off} switched off.` : ''}
        </Card>
        <Card to={SALES_PAGES.sheetFromTab} icon={Table2} title="Sales Appointment Sheet">
          The sheet the Sales team works in: bookings, advance payments, calls, reschedules.
        </Card>
      </div>

      <Panel title="How Sales and Operation are joined" hint="Nothing changed in the daily work when Sales became its own system.">
        <ul className="space-y-2.5 text-sm leading-relaxed text-charcoal/75">
          <li className="flex gap-2.5"><Table2 size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-teal-700" /><span><b className="text-charcoal">Sales adds the appointment.</b> When the Sales person confirms it, it shows in Operation's Appointment Management for Reception.</span></li>
          <li className="flex gap-2.5"><CalendarCheck size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-teal-700" /><span><b className="text-charcoal">Sales sees what happens next.</b> Appointment Management, All Patients and the patient page stay open to the Sales team, to read only.</span></li>
          <li className="flex gap-2.5"><ShieldCheck size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-teal-700" /><span><b className="text-charcoal">Sales logins are yours.</b> They are made and changed here, not in Operation's Team Members. The logins made earlier are already here.</span></li>
        </ul>
      </Panel>
    </div>
  );
}
