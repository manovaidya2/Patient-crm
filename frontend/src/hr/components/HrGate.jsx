import { Link } from 'react-router-dom';
import useHrMe from '../useHr.js';
import { Loading, Notice, SystemOff } from './HrUi.jsx';
import Button from '../../components/ui/Button.jsx';

// Around every HR page: waits for "who am I in HR", and shows the switched-off screen to the HR team while the Super
// Admin has HR off. The Super Admin always gets in, with a reminder of what the HR team sees.
export default function HrGate({ children }) {
  const { me, error, loading } = useHrMe();
  if (loading) return <Loading>Opening the HR system...</Loading>;
  if (error) return error.off ? <SystemOff message={error.message} /> : <Notice tone="error">{error.message}</Notice>;
  const offForTeam = me.level === 'owner' && !me.system.on;
  return (
    <div className="space-y-5">
      {offForTeam && (
        <Notice tone="warn" action={<Link to="/admin/super/systems"><Button size="sm" variant="outline">Business Systems</Button></Link>}>
          {me.system.added
            ? 'HR is hidden in Business Systems, so it is switched off for the HR team (they cannot work in it). You can still open everything. Show it again to switch it on.'
            : 'HR is not added in Business Systems yet, so it has no tab and the HR team cannot work in it. Add a system named "HR" there to switch it on.'}
        </Notice>
      )}
      {children}
    </div>
  );
}
