// Reads from Meta's Graph API (Facebook, Instagram, later WhatsApp). Read only: this file has no call that changes
// anything at Meta. The access token travels in the Authorization header and error messages never carry it. (One
// exception: Meta's own token check takes the token as a parameter; nothing here logs an address.)
const GRAPH_HOST = 'https://graph.facebook.com';
// The newest version Meta served on 2026-12-23. Meta retires a version about two years after it comes out; set
// META_GRAPH_VERSION in .env to move to a newer one without a code change.
const DEFAULT_VERSION = 'v27.0';
const TIMEOUT_MS = 20000;
const PAGE_LIMIT = 100;
const MAX_PAGES = 20;

const versionOf = () => (/^v\d+\.\d+$/.test(process.env.META_GRAPH_VERSION || '') ? process.env.META_GRAPH_VERSION : DEFAULT_VERSION);

let fetchImpl = (...args) => fetch(...args);
// For checks: put another fetch in place (pass nothing to put the real one back).
const useFetch = (fn) => { fetchImpl = fn || ((...args) => fetch(...args)); };

class MetaError extends Error {
  constructor(message, { code = 0, subcode = 0, type = '', status = 0, kind = 'meta' } = {}) {
    super(message);
    this.name = 'MetaError';
    this.code = code; this.subcode = subcode; this.type = type; this.status = status;
    // 'token' = the token is wrong, expired or withdrawn; 'permission' = it may not read this; 'limit' = too many
    // calls for now; 'network' = Meta could not be reached; 'meta' = anything else Meta said.
    this.kind = kind;
  }
}

const TOKEN_CODES = new Set([102, 190, 2500]);
const PERMISSION_CODES = new Set([3, 10, 200, 294, 299]);
const LIMIT_CODES = new Set([4, 17, 32, 341, 613, 80000, 80004]);
const kindOf = (code) => (TOKEN_CODES.has(code) ? 'token'
  : PERMISSION_CODES.has(code) || (code >= 200 && code < 300) ? 'permission'
    : LIMIT_CODES.has(code) ? 'limit' : 'meta');

// What the person reads, in plain words, for each kind of failure.
const plain = (error) => {
  const said = String(error?.message || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  if (/appsecret_proof/i.test(said)) return 'The Meta app asks for an app secret with every call. In the Meta app, open App settings > Advanced and turn off "Require app secret", then try again.';
  if (error.kind === 'token') return `Meta did not accept the access token. It may be mistyped, expired or withdrawn. Make a new token and connect again.${said ? ` (Meta said: ${said})` : ''}`;
  if (error.kind === 'permission') return `The access token is not allowed to read this.${said ? ` (Meta said: ${said})` : ''}`;
  if (error.kind === 'limit') return 'Meta is limiting calls for now. Wait a few minutes and try again.';
  if (error.kind === 'network') return 'Meta could not be reached. Check the internet connection of the server and try again.';
  return said ? `Meta said: ${said}` : 'Meta returned an error.';
};

const addressOf = (path, params = {}) => {
  const url = new URL(`${GRAPH_HOST}/${versionOf()}/${String(path).replace(/^\/+/, '')}`);
  Object.entries(params).forEach(([key, value]) => { if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value)); });
  return url;
};

// One GET. Returns Meta's JSON; throws a MetaError otherwise.
const graphGet = async (path, params, token) => {
  if (!token) throw new MetaError('No access token', { kind: 'token' });
  let response;
  try {
    response = await fetchImpl(addressOf(path, params), { method: 'GET', headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new MetaError('Meta could not be reached', { kind: 'network' });
  }
  let body = null;
  try { body = await response.json(); } catch { body = null; }
  if (body?.error) {
    const code = Number(body.error.code) || 0;
    throw new MetaError(String(body.error.message || 'Meta returned an error'), { code, subcode: Number(body.error.error_subcode) || 0, type: String(body.error.type || ''), status: response.status, kind: kindOf(code) });
  }
  if (!response.ok || !body) throw new MetaError(`Meta answered ${response.status}`, { status: response.status, kind: response.status >= 500 ? 'network' : 'meta' });
  return body;
};

// Every row of a list, following Meta's paging by its cursor (never by its "next" address, which carries the token).
// The rows carry `cut = true` when the list was longer than maxPages pages (so the caller knows it is not complete).
const graphAll = async (path, params, token, maxPages = MAX_PAGES) => {
  const rows = [];
  let after = '';
  for (let page = 0; page < maxPages; page += 1) {
    const body = await graphGet(path, { limit: PAGE_LIMIT, ...params, after }, token);
    rows.push(...(Array.isArray(body.data) ? body.data : []));
    const next = body.paging?.cursors?.after;
    if (!body.paging?.next || !next || next === after) return rows;
    after = next;
  }
  rows.cut = true;
  return rows;
};

// Meta refused only this part (not a dead token, not out of reach, not a call limit).
const onlyThis = (error) => error instanceof MetaError && !['token', 'network', 'limit'].includes(error.kind);

module.exports = { graphGet, graphAll, useFetch, MetaError, plain, versionOf, kindOf, onlyThis, DEFAULT_VERSION };
