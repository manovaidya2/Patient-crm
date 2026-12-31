import { useCallback, useRef, useState } from 'react';

// useState that remembers its last value per key for the session (memory only, cleared on logout). A list page
// that comes back shows what it showed last time at once, while it loads the fresh list behind it.
// A key change (another filter) swaps to that key's last value in the same render, so nothing flashes.
// Only the last MAX_KEPT things looked at are remembered: opening one more lets the one unused the longest go, so a
// long day of opening patients does not fill the browser's memory.
const MAX_KEPT = 200;
const snapshots = new Map();
window.addEventListener('crm:logout', () => snapshots.clear());

const keep = (key, value) => {
  snapshots.delete(key); // a Map keeps the order of insertion: the newest is last
  snapshots.set(key, value);
  while (snapshots.size > MAX_KEPT) snapshots.delete(snapshots.keys().next().value);
};
const read = (key, initial) => {
  if (!snapshots.has(key)) return initial;
  const value = snapshots.get(key);
  keep(key, value);
  return value;
};

export default function useStaleState(key, initial) {
  const initialRef = useRef(initial);
  const [state, setState] = useState(() => ({ key, value: read(key, initial) }));
  let current = state;
  if (state.key !== key) {
    current = { key, value: read(key, initialRef.current) };
    setState(current);
  }
  const set = useCallback((next) => setState((old) => {
    const resolved = typeof next === 'function' ? next(old.value) : next;
    keep(old.key, resolved);
    return { key: old.key, value: resolved };
  }), []);
  return [current.value, set];
}
