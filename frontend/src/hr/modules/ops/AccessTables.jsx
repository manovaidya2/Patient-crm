import { Check, Minus } from 'lucide-react';
import { HR_MODULE } from '../../nav.js';
import { Panel } from '../../components/HrUi.jsx';

// Who opens which page, and who sees confidential information. The server checks every one of these rules; this
// page only shows them.
const LEVELS = [['owner', 'Super Admin'], ['admin', 'HR Admin'], ['staff', 'HR']];
const CONFIDENTIAL = [
  ['Salary, payroll and payslips', 'Super Admin, HR Admin and HR'],
  ['Letters, templates and offer letters', 'Super Admin, HR Admin and HR'],
  ['Grievances', 'Super Admin, HR Admin and HR; restricted cases (for example harassment) only the HR Admin and the Super Admin'],
  ['Exit cases, full and final, PIPs and increments', 'Super Admin, HR Admin and HR; approvals only the HR Admin and the Super Admin'],
  ['Employee phone, birthday, documents and profiles', 'Super Admin, HR Admin and HR'],
  ['Candidate phone and salary expectations', 'Super Admin, HR Admin and HR'],
  ['Interview question banks and scorecards', 'Super Admin, HR Admin and HR'],
  ['Approvals, HR Team Work, HR Scorecard, Hiring Control, Activity Log, HR Settings, Roles & Access', 'HR Admin and Super Admin only'],
  ["Today's surprise-check times", 'HR Admin and Super Admin only (hidden from HR)'],
  ['Policies', 'Everyone in HR reads them; staff acknowledgements are recorded per person'],
];
const LOGINS = [
  ['An HR Admin login', 'Made, changed and switched off only by the Super Admin'],
  ['An HR login', 'Made, changed and switched off by the HR Admin or the Super Admin'],
  ['Logins of Operation (and of other systems)', 'Managed in that system (Operation > Team Members). HR reads them but never changes them'],
  ['Switching the whole HR system on or off', 'Only the Super Admin (Business Systems)'],
];

// The menu, grouped by its sections, with which levels open each page.
const sections = () => {
  const list = [];
  let current = null;
  for (const item of HR_MODULE.navItems) {
    if (item.heading) { current = { heading: item.heading, admin: Boolean(item.visible), pages: [] }; list.push(current); continue; }
    if (current) current.pages.push({ label: item.label, admin: Boolean(item.visible) });
  }
  return list.filter((s) => s.pages.length);
};
const Yes = () => <Check size={15} aria-label="Yes" className="mx-auto text-[#2F7D55]" />;
const No = () => <Minus size={15} aria-label="No" className="mx-auto text-charcoal/30" />;

export default function AccessTables() {
  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <Panel title="Who opens which page" hint="The Admin panel is for the HR Admin and the Super Admin; the HR panel is for all three.">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[24rem] text-left text-[13px]">
            <thead className="text-[11px] font-bold uppercase tracking-wide text-charcoal/55">
              <tr><th className="py-2 pr-3">Page</th>{LEVELS.map(([key, name]) => <th key={key} className="w-24 py-2 text-center">{name}</th>)}</tr>
            </thead>
            {sections().map((section) => (
              <tbody key={section.heading} className="divide-y divide-[#F0E8D8]">
                <tr><th colSpan={4} className="bg-offwhite-100/80 px-2 py-1.5 text-[11px] font-bold uppercase tracking-[0.1em] text-sage">{section.heading}</th></tr>
                {section.pages.map((page) => (
                  <tr key={page.label}>
                    <td className="py-2 pr-3 text-charcoal">{page.label}</td>
                    <td className="py-2"><Yes /></td>
                    <td className="py-2"><Yes /></td>
                    <td className="py-2">{page.admin ? <No /> : <Yes />}</td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      </Panel>
      <div className="space-y-5">
        <Panel title="Confidential information: who can see what" hint="Checked on the server: a person never even receives data they are not allowed to see.">
          <dl className="divide-y divide-[#F0E8D8]">
            {CONFIDENTIAL.map(([what, who]) => (
              <div key={what} className="grid gap-1 py-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] sm:gap-4">
                <dt className="text-[13px] font-semibold text-charcoal">{what}</dt>
                <dd className="text-[13px] text-charcoal/70">{who}</dd>
              </div>
            ))}
          </dl>
        </Panel>
        <Panel title="Logins and control">
          <dl className="divide-y divide-[#F0E8D8]">
            {LOGINS.map(([what, who]) => (
              <div key={what} className="grid gap-1 py-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] sm:gap-4">
                <dt className="text-[13px] font-semibold text-charcoal">{what}</dt>
                <dd className="text-[13px] text-charcoal/70">{who}</dd>
              </div>
            ))}
          </dl>
        </Panel>
      </div>
    </div>
  );
}
