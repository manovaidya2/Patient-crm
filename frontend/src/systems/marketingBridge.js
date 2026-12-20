import { useSyncExternalStore } from 'react';

let state = { nav: [], page: '' };
let frame = null;
let origin = '';
const listeners = new Set();

export const useMarketingNavigation = () => useSyncExternalStore(
  (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
  () => state,
);

export const updateMarketingNavigation = (next) => {
  state = { nav: Array.isArray(next.nav) ? next.nav : [], page: next.page || '', pending: next.page ? next.pending ?? state.pending : 0 };
  listeners.forEach((listener) => listener());
};

export const setMarketingFrame = (element, targetOrigin) => {
  frame = element;
  origin = targetOrigin;
};

export const sendMarketingCommand = (type, page) => {
  frame?.contentWindow?.postMessage({ type: `marketing:${type}`, page }, origin);
};
