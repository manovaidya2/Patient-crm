import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import api from '../../../api/axios.js';
import { errorText } from '../../useHr.js';

// Small helpers shared by the policy module's pages.

// Loads one API path; `reload()` fetches it again. { data, error, loading, reload, setData }
export function useLoad(path, fallback = 'This page could not be loaded. Check the connection and reload.') {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const reload = useCallback(() => api.get(path, { skipCache: true })
    .then(({ data: body }) => { setData(body); setError(''); return body; })
    .catch((err) => { setError(errorText(err, fallback)); return null; }), [path, fallback]);
  useEffect(() => { reload(); }, [reload]);
  return { data, error, loading: !data && !error, reload, setData };
}

// The open tab, kept in the page address (?tab=...).
export function useTabParam(fallback) {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || fallback;
  const setTab = (key) => { const next = new URLSearchParams(params); next.set('tab', key); setParams(next, { replace: true }); };
  return [tab, setTab, params, setParams];
}

// Saves with a busy flag and an error message. run(request, onDone) -> true / false.
export function useSaver() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (request, onDone) => {
    setBusy(true); setError('');
    try { const { data } = await request(); if (onDone) await onDone(data); return true; } catch (err) { setError(errorText(err)); return false; } finally { setBusy(false); }
  };
  return { busy, error, setError, run };
}

const escapeHtml = (text) => String(text ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

// Prints a letter on its own page (letter head, subject, body), in a new window.
export function printLetter({ subject, body, date = '' }) {
  const win = window.open('', '_blank', 'width=820,height=900');
  if (!win) return false;
  win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(subject || 'Letter')}</title>
<style>body{font-family:Georgia,'Times New Roman',serif;color:#1d2427;margin:0}main{max-width:680px;margin:48px auto;padding:0 32px;font-size:15px;line-height:1.7}
header{border-bottom:2px solid #175C56;padding-bottom:12px;margin-bottom:28px;display:flex;justify-content:space-between;align-items:flex-end}
header b{font-family:Arial,sans-serif;font-size:20px;color:#062B29;letter-spacing:.02em}header span{font-family:Arial,sans-serif;font-size:12px;color:#555}
h1{font-size:16px;margin:0 0 20px}p{white-space:pre-wrap;margin:0}@media print{main{margin:0 auto}}</style></head>
<body><main><header><b>Manovaidya</b><span>${escapeHtml(date)}</span></header>${subject ? `<h1>Subject: ${escapeHtml(subject)}</h1>` : ''}<p>${escapeHtml(body)}</p></main>
<script>window.onload=function(){window.print()}</script></body></html>`);
  win.document.close();
  return true;
}

// Downloads a file from an HR route (sent with the login).
export async function downloadFile(path, name) {
  const { data } = await api.get(path, { responseType: 'blob', skipCache: true });
  const url = URL.createObjectURL(data);
  const link = document.createElement('a');
  link.href = url; link.download = name || 'file';
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const copyText = async (text) => { try { await navigator.clipboard.writeText(text); return true; } catch { return false; } };
