import { useCallback, useLayoutEffect, useRef, useState } from 'react';

const same = (a, b) => { try { return JSON.stringify(a) === JSON.stringify(b); } catch { return false; } };

// For a page that opens on its last copy (useStaleState) while the fresh record is on its way.
// Until the fresh record of `key` has arrived, nothing inside the guarded part can be pressed or typed in, so a form
// is never filled from an old copy. When the fresh record is not the same as the copy that was on the screen, the
// guarded part is made again from it (`version` changes), so nothing inside keeps a value of the old copy.
// Another record opened in the same page (another `key`) is made again too: a form never keeps the other record's values.
//   const guard = useLastCopyGuard(`thing:${id}`);
//   <div ref={guard.ref} key={guard.version} className={guard.className}> ...the page... </div>
//   guard.arrived(copyThatWasOnScreen, freshRecord)   // when the fresh record comes
export default function useLastCopyGuard(key) {
  const [state, setState] = useState({ key: null, version: 0 });
  const fresh = state.key === key;
  const node = useRef(null);
  const arrived = useCallback((shown, next) => setState((old) => (old.key === key ? old
    : { key, version: old.version + (shown != null && !same(shown, next) ? 1 : 0) })), [key]);
  // `inert`: no click, no typing, no focus by keyboard. Set on the element itself (React 18 has no prop for it).
  useLayoutEffect(() => { node.current?.toggleAttribute('inert', !fresh); });
  return { fresh, version: `${key}#${state.version}`, arrived, ref: node, className: fresh ? '' : 'pointer-events-none select-none' };
}
