import { useSearchParams } from 'react-router-dom';
import { IndianRupee, X } from 'lucide-react';
import JourneyBar from '../../components/JourneyBar.jsx';
import usePeople from '../../usePeople.js';
import { DataTable, PageHeader, Panel, Tabs } from '../../components/HrUi.jsx';
import PayrollRun from './PayrollRun.jsx';
import SalaryTab from './SalaryTab.jsx';
import Incentives from './Incentives.jsx';
import Advances from './Advances.jsx';

const TABS = [
  { key: 'run', label: 'Payroll run' },
  { key: 'salary', label: 'Salary' },
  { key: 'incentives', label: 'Incentives' },
  { key: 'advances', label: 'Advances' },
  { key: 'calendar', label: 'Calendar' },
];
const CALENDAR = [
  { when: '1st to 5th', what: 'Collect attendance, leave, advances and incentive inputs.' },
  { when: '5th to 7th', what: 'Run payroll, verify it (HR), then the HR Admin approves it. Approval locks the month.' },
  { when: 'Salary day', what: 'Pay, mark the payroll Paid and share the payslips.' },
  { when: 'Monthly', what: 'PF, ESI and TDS payments and returns, as applicable.' },
  { when: 'Year end', what: 'Form 16 and tax records through the accountant.' },
];

// Payroll & Incentives (sample page "hrpay"). ?month=YYYY-MM opens that month; ?person=<id> shows that person only.
export default function Payroll() {
  const [params, setParams] = useSearchParams();
  const personId = params.get('person') || '';
  const { everyone } = usePeople();
  const person = personId ? everyone.find((p) => p.id === personId || p.profileId === personId) : null;
  const tab = TABS.some((t) => t.key === params.get('tab')) ? params.get('tab') : 'run';
  const set = (key, value) => { const next = new URLSearchParams(params); if (value) next.set(key, value); else next.delete(key); setParams(next, { replace: true }); };
  return (
    <div className="space-y-5">
      <JourneyBar kind="people" current="payroll" />
      <PageHeader title="Payroll & Incentives" icon={IndianRupee}>
        Monthly pay from salary, paid days, incentives and advances: Draft, Verified by HR, Approved by the HR Admin, Paid. Salaries are seen only inside HR.
      </PageHeader>
      <Tabs tabs={TABS} value={tab} onChange={(key) => set('tab', key)} />
      {personId && (
        <p className="flex flex-wrap items-center gap-2 text-sm text-charcoal/75">
          Showing <strong className="text-charcoal">{person?.name || 'one person'}</strong> only.
          <button type="button" onClick={() => set('person', '')} className="inline-flex items-center gap-1 rounded-full bg-[#FBF0DC] px-2.5 py-1 text-xs font-semibold text-[#7C5B2E]"><X size={12} aria-hidden="true" />Show everyone</button>
        </p>
      )}
      {tab === 'run' && <PayrollRun month={params.get('month') || ''} onMonth={(m) => set('month', m)} personId={personId} />}
      {tab === 'salary' && <SalaryTab personId={personId} />}
      {tab === 'incentives' && <Incentives month={params.get('month') || ''} onMonth={(m) => set('month', m)} personId={personId} />}
      {tab === 'advances' && <Advances personId={personId} />}
      {tab === 'calendar' && <Panel title="Payroll calendar"><DataTable rows={CALENDAR} rowKey={(r) => r.when} columns={[{ key: 'when', label: 'When', render: (r) => <span className="font-semibold">{r.when}</span> }, { key: 'what', label: 'What' }]} /></Panel>}
    </div>
  );
}
