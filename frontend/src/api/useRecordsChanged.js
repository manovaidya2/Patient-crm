import { useEffect, useMemo, useRef } from 'react';
import useLiveEvent from './useLiveEvent.js';
import { touches, joiner } from './recordsChanged.js';

// Runs `handler` when one of the `wanted` records ([kind] or [kind, id], see recordsChanged.js) changed in the
// database - whoever changed it - and when the live connection comes back. A run of changes is one call; with
// `everyMs` a busy list is not asked for more often than that. Nothing runs while the window is hidden: the pages
// already ask again when it comes back.
export default function useRecordsChanged(wanted, handler, { waitMs = 400, everyMs = 0 } = {}) {
  const latest = useRef({ wanted, handler });
  latest.current = { wanted, handler };
  const run = useMemo(() => joiner(() => { if (document.visibilityState !== 'hidden') latest.current.handler(); }, { waitMs, everyMs }), [waitMs, everyMs]);
  useEffect(() => () => run.cancel(), [run]);
  useLiveEvent('records:changed', (payload) => { if (touches(payload, latest.current.wanted)) run(); });
}
