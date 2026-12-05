import { Link, Navigate, useParams } from 'react-router-dom';
import { Layers, Settings2 } from 'lucide-react';
import Button from '../../components/ui/Button.jsx';
import useBusinessSystems from '../../hooks/useBusinessSystems.js';
import { OPERATION_KEY } from '../../constants/platform.js';
import { SUPER_SETTINGS_PATH } from '../../components/superadmin/SystemTabs.jsx';

const when = (value) => (value ? new Date(value).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '');

// Where a business system's tab opens until its own pages are built.
export default function SystemHome() {
  const { key } = useParams();
  const { systems, loaded, error } = useBusinessSystems();
  if (key === OPERATION_KEY) return <Navigate to="/admin" replace />;
  const system = systems.find((s) => s.key === key);

  if (!system) {
    return (
      <div className="space-y-3">
        <h1 className="font-display text-2xl font-bold text-charcoal">Business system</h1>
        <p className="text-sm text-charcoal/65">{error || (loaded ? 'This system was not found. It may have been removed.' : 'Loading...')}</p>
        {loaded && <Link to={SUPER_SETTINGS_PATH}><Button variant="outline"><Settings2 size={15} />Business Systems</Button></Link>}
      </div>
    );
  }
  return (
    <div className="space-y-5">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-charcoal/55">Business system</p>
        <h1 className="flex items-center gap-3 font-display text-2xl font-bold text-charcoal"><Layers size={20} aria-hidden="true" />{system.name}</h1>
        {system.description && <p className="mt-1 max-w-2xl text-sm text-charcoal/60">{system.description}</p>}
      </div>
      <div className="max-w-2xl rounded-xl border border-cardline bg-white p-5">
        <p className="font-semibold text-charcoal">This system is set up. Its pages are not built yet.</p>
        <p className="mt-1 text-sm text-charcoal/65">Once they are built, they show in the sidebar under the {system.name} tab.</p>
        <dl className="mt-4 grid gap-2 text-sm sm:grid-cols-[120px_1fr]">
          <dt className="text-charcoal/55">Code name</dt><dd><code className="rounded bg-offwhite-200 px-1">{system.key}</code></dd>
          <dt className="text-charcoal/55">Tab</dt><dd>{system.isActive ? 'Shown' : 'Hidden'}</dd>
          {system.createdByName && <><dt className="text-charcoal/55">Added</dt><dd>{system.createdByName}, {when(system.createdAt)}</dd></>}
        </dl>
        <Link to={SUPER_SETTINGS_PATH} className="mt-4 inline-block"><Button variant="outline" size="sm"><Settings2 size={14} />Edit in Business Systems</Button></Link>
      </div>
    </div>
  );
}
