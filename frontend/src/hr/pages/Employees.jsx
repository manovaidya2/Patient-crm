import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronRight, Search, UserPlus, UsersRound, X } from 'lucide-react';
import api from '../../api/axios.js';
import Button from '../../components/ui/Button.jsx';
import Badge from '../../components/ui/Badge.jsx';
import { HR_HOME, STATUS, formatDay } from '../constants.js';
import { errorText } from '../useHr.js';
import EmployeeForm from '../components/EmployeeForm.jsx';
import { Avatar, Empty, Loading, Notice, PageHeader, Progress, StatusPill, SystemChip, inputClass } from '../components/HrUi.jsx';

const chip = (active) => `rounded-full border px-3 py-1.5 text-xs font-semibold transition ${active ? 'border-teal-700 bg-teal-700 text-white' : 'border-cardline bg-white text-charcoal/75 hover:border-sage/60'}`;
// Desktop: one line per person in six columns. Phone: name on top, the rest wraps under it.
const ROW = 'grid items-center gap-x-4 gap-y-2 px-4 py-3 md:grid-cols-[minmax(0,2.3fr)_minmax(0,1.7fr)_minmax(0,1fr)_minmax(0,1fr)_112px_16px]';

// Everyone HR keeps: the logins of each business system (fetched, never typed again) and staff without a login.
export default function Employees() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState('');

  useEffect(() => {
    let live = true;
    api.get('/hr/employees', { skipCache: true })
      .then(({ data: body }) => { if (live) setData(body); })
      .catch((err) => { if (live) setError(errorText(err, 'The employee list could not be loaded. Check the connection and reload.')); });
    return () => { live = false; };
  }, []);

  // Filters live in the page address, so a link from the dashboard opens the list already filtered.
  const filter = { system: params.get('system') || '', department: params.get('department') || '', status: params.get('status') || 'working', profile: params.get('profile') || '', login: params.get('login') || '' };
  const setFilter = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next, { replace: true });
  };
  const extraFilters = [filter.profile && 'profile to complete', filter.login && 'without a login'].filter(Boolean);

  const people = data?.people || [];
  const staff = useMemo(() => people.filter((person) => !person.excluded), [people]);
  const setAside = people.length - staff.length;
  const shown = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return (filter.status === 'aside' ? people.filter((person) => person.excluded) : staff).filter((person) => {
      if (filter.status === 'working' && person.status === 'exited') return false;
      if (STATUS[filter.status] && person.status !== filter.status) return false;
      if (filter.system && person.system !== filter.system) return false;
      if (filter.department && person.department !== filter.department) return false;
      if (filter.profile === 'incomplete' && person.completeness.percent >= 100) return false;
      if (filter.login === 'none' && person.hasLogin) return false;
      const text = `${person.name} ${person.code} ${person.email} ${person.phone} ${person.designation} ${person.department}`.toLowerCase();
      return words.every((word) => text.includes(word));
    });
  }, [people, staff, query, filter.status, filter.system, filter.department, filter.profile, filter.login]);
  const departments = useMemo(() => [...new Set(staff.map((person) => person.department).filter(Boolean))].sort(), [staff]);
  const countOf = (status) => (status === 'working' ? staff.filter((p) => p.status !== 'exited').length : status === 'all' ? staff.length : staff.filter((p) => p.status === status).length);

  if (error) return <Notice tone="error">{error}</Notice>;
  if (!data) return <Loading>Loading employees...</Loading>;
  const statusTabs = [['working', 'Working'], ['probation', 'Probation'], ['notice', 'On notice'], ['on_leave', 'On leave'], ['exited', 'Exited'], ['all', 'Everyone']];

  return (
    <div className="space-y-5">
      <PageHeader title="Employees" icon={UsersRound}
        actions={data.can.addEmployees && <Button onClick={() => setAdding(true)}><UserPlus size={15} />Add employee without login</Button>}>
        Everyone with a login in {data.systems.map((system) => system.name).join(' or ')} shows here on their own. Open a person to add what HR keeps: joining date, timing, contacts.
      </PageHeader>

      <div className="space-y-3 rounded-[14px] border border-[#E8DFCB] bg-white p-3 shadow-card sm:p-4">
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
          <label className="relative min-w-0 flex-1">
            <span className="sr-only">Search employees</span>
            <Search size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-charcoal/40" />
            <input className={`${inputClass} pl-9`} type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search by name, code, phone, designation" />
          </label>
          <select aria-label="System" className={`${inputClass} lg:w-44`} value={filter.system} onChange={(event) => setFilter('system', event.target.value)}>
            <option value="">All systems</option>
            {data.systems.map((system) => <option key={system.key} value={system.key}>{system.name}</option>)}
          </select>
          <select aria-label="Department" className={`${inputClass} lg:w-52`} value={filter.department} onChange={(event) => setFilter('department', event.target.value)}>
            <option value="">All departments</option>
            {departments.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {statusTabs.map(([key, label]) => (
            <button key={key} type="button" aria-pressed={filter.status === key} className={chip(filter.status === key)} onClick={() => setFilter('status', key === 'working' ? '' : key)}>
              {label} <span className={filter.status === key ? 'text-white/75' : 'text-charcoal/45'}>{countOf(key)}</span>
            </button>
          ))}
          {setAside > 0 && <button type="button" aria-pressed={filter.status === 'aside'} className={chip(filter.status === 'aside')} onClick={() => setFilter('status', 'aside')}>Not employees <span className={filter.status === 'aside' ? 'text-white/75' : 'text-charcoal/45'}>{setAside}</span></button>}
          {extraFilters.map((label) => (
            <button key={label} type="button" className="inline-flex items-center gap-1 rounded-full bg-[#FBF0DC] px-3 py-1.5 text-xs font-semibold text-[#7C5B2E]" onClick={() => { const next = new URLSearchParams(params); next.delete('profile'); next.delete('login'); setParams(next, { replace: true }); }}>
              Only: {label}<X size={12} aria-label="Remove this filter" />
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-hidden rounded-[14px] border border-[#E8DFCB] bg-white shadow-card">
        <div className={`${ROW} hidden border-b border-[#F0E8D8] bg-offwhite-100/70 !py-2.5 text-[11px] font-bold uppercase tracking-wide text-charcoal/50 md:grid`}>
          <span>Person</span><span>Department · designation</span><span>Status</span><span>Joined</span><span>Profile</span><span />
        </div>
        {shown.length === 0 && <div className="p-4"><Empty>{people.length ? 'No one matches these filters.' : 'No one yet. People show here as soon as they have a login in a connected system.'}</Empty></div>}
        <ul className="divide-y divide-[#F0E8D8]">
          {shown.map((person) => (
            <li key={person.id}>
              <Link to={`${HR_HOME}/employees/${person.id}`} className={`${ROW} grid-cols-[minmax(0,1fr)_auto] transition hover:bg-offwhite-100/70`}>
                <span className="flex min-w-0 items-center gap-3">
                  <Avatar name={person.name} />
                  <span className="min-w-0">
                    <span className="flex items-center gap-2"><span className="truncate text-sm font-bold text-charcoal">{person.name}</span><SystemChip name={person.systemName} /></span>
                    <span className="block truncate text-xs text-charcoal/55">{[person.code, person.email || person.phone].filter(Boolean).join(' · ') || 'HR profile not started'}</span>
                  </span>
                </span>
                <span className="order-3 col-span-2 min-w-0 md:order-none md:col-span-1">
                  <span className="block truncate text-[13px] text-charcoal">{person.department || 'No department'}</span>
                  <span className="block truncate text-xs text-charcoal/55">{person.designation}</span>
                </span>
                <span className="flex flex-wrap items-center gap-1.5 md:order-none">
                  <StatusPill status={person.status} />
                  {person.loginOffButWorking && <Badge tone="danger">Login off</Badge>}
                  {!person.hasLogin && <Badge tone="default">No login</Badge>}
                </span>
                <span className="order-4 text-xs text-charcoal/65 md:order-none md:text-[13px]">{person.joiningDate ? formatDay(person.joiningDate) : <span className="text-charcoal/35">Not filled</span>}</span>
                <Progress percent={person.completeness.percent} className="order-5 md:order-none" />
                <ChevronRight size={16} aria-hidden="true" className="hidden text-charcoal/30 md:block" />
              </Link>
            </li>
          ))}
        </ul>
      </div>
      <p className="text-xs text-charcoal/50">Showing {shown.length} of {filter.status === 'aside' ? setAside : staff.length}.</p>

      {adding && <EmployeeForm open systems={data.systems} departments={data.departments} office={data.office} onClose={() => setAdding(false)} onSaved={(saved) => navigate(`${HR_HOME}/employees/${saved.person.id}`)} />}
    </div>
  );
}
