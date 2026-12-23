const IntegrationConnection = require('./models/IntegrationConnection');
const { seal, open, tail } = require('./secretBox');
const { MetaError, plain, versionOf } = require('./meta/graph');
const { inspect, mergeAssets, abilitiesOf, accountStatus, PERMISSIONS } = require('./meta/account');

// The Meta connection: saved once by the Super Admin, checked whenever asked, and read by the later fetching work
// through metaAccess(). The token itself never leaves this file except to call Meta.
const META = 'meta';
const DAY_MS = 24 * 60 * 60 * 1000;
const fail = (status, message, extra = {}) => Object.assign(new Error(message), { statusCode: status, ...extra });
const nameOf = (user) => String(user?.name || '').trim().slice(0, 120);

const stateOf = (doc, now = new Date()) => {
  if (!doc) return 'not_connected';
  if (doc.status !== 'connected') return 'disconnected';
  if (!doc.checkOk) return 'problem';
  if (doc.expiresAt && new Date(doc.expiresAt) <= now) return 'problem';
  return 'connected';
};

// What a browser may see of the connection. The token is never part of it.
const view = (doc, now = new Date()) => {
  const state = stateOf(doc, now);
  if (!doc) return { key: META, state, adAccounts: [], pages: [], can: [], notes: [], apiVersion: versionOf() };
  const live = doc.status === 'connected';
  const expired = Boolean(doc.expiresAt) && new Date(doc.expiresAt) <= now;
  return {
    key: META,
    state,
    account: { id: doc.account?.id || '', name: doc.account?.name || '' },
    app: { id: doc.app?.id || '', name: doc.app?.name || '' },
    tokenTail: live ? doc.tokenTail || '' : '',
    tokenType: doc.tokenType || '',
    neverExpires: Boolean(doc.neverExpires),
    expiresAt: doc.expiresAt || null,
    expiresInDays: doc.expiresAt ? Math.floor((new Date(doc.expiresAt).getTime() - now.getTime()) / DAY_MS) : null,
    can: live ? abilitiesOf(doc.permissions || [], doc.permissionsKnown !== false) : [],
    adAccounts: (doc.adAccounts || []).map((row) => ({
      id: row.id, accountId: row.accountId || '', name: row.name || '', currency: row.currency || '', timezone: row.timezone || '',
      statusLabel: accountStatus(row.status).label, active: accountStatus(row.status).active,
      business: { id: row.business?.id || '', name: row.business?.name || '' }, use: row.use !== false, missing: Boolean(row.missing),
    })),
    pages: (doc.pages || []).map((row) => ({ id: row.id, name: row.name || '', category: row.category || '', use: row.use !== false, missing: Boolean(row.missing) })),
    checkedAt: doc.checkedAt || null,
    checkOk: Boolean(doc.checkOk),
    checkMessage: !doc.checkOk ? doc.checkMessage || '' : expired ? 'The access token has expired. Make a new one in Meta Business Settings and use "Replace token".' : '',
    notes: doc.notes || [],
    connectedAt: doc.connectedAt || null,
    connectedByName: doc.connectedByName || '',
    disconnectedAt: doc.disconnectedAt || null,
    disconnectedByName: doc.disconnectedByName || '',
    apiVersion: versionOf(),
  };
};

const guide = () => ({ permissions: PERMISSIONS });
const find = (withToken = false) => (withToken ? IntegrationConnection.findOne({ provider: META }).select('+token') : IntegrationConnection.findOne({ provider: META }));

// The HTTP status for a failure at Meta.
const statusOf = (error) => ({ token: 400, permission: 400, limit: 429, network: 502 }[error.kind] || 502);

// What Meta said about the token, written onto the connection.
const apply = (doc, found, now) => {
  doc.account = found.account;
  // The app and expiry are kept from before when Meta's token check gave nothing this time.
  if (found.app.id || found.app.name) doc.app = found.app;
  if (found.tokenType) doc.tokenType = found.tokenType;
  if (found.neverExpires || found.expiresAt) { doc.neverExpires = found.neverExpires; doc.expiresAt = found.expiresAt; }
  doc.permissionsKnown = found.permissionsKnown;
  doc.permissions = found.permissions;
  doc.declined = found.declined;
  doc.adAccounts = mergeAssets(doc.adAccounts || [], found.adAccounts);
  doc.pages = mergeAssets(doc.pages || [], found.pages);
  doc.notes = found.notes;
  doc.checkedAt = now; doc.checkOk = true; doc.checkMessage = '';
};

const cleanToken = (value) => {
  const token = String(value ?? '').trim();
  if (token.length < 20 || token.length > 2000 || /\s/.test(token)) throw fail(400, 'Paste the access token from Meta Business Settings (one line, with no spaces).');
  return token;
};

// Connect, or replace the token. The saved connection changes only when Meta accepts the new token.
const connect = async (rawToken, user, now = new Date()) => {
  const token = cleanToken(rawToken);
  let found;
  try { found = await inspect(token); } catch (error) {
    if (error instanceof MetaError) throw fail(statusOf(error), plain(error));
    throw error;
  }
  const doc = (await find()) || new IntegrationConnection({ provider: META });
  const sameAccount = !doc.account?.id || doc.account.id === found.account.id;
  // Another Meta login: the old lists belong to it, so they start again.
  if (!sameAccount) { doc.adAccounts = []; doc.pages = []; doc.app = { id: '', name: '' }; doc.tokenType = ''; }
  doc.neverExpires = false; doc.expiresAt = null;
  apply(doc, found, now);
  doc.token = seal(token);
  doc.tokenTail = tail(token);
  doc.status = 'connected';
  doc.connectedAt = now; doc.connectedByName = nameOf(user);
  doc.updatedByName = nameOf(user);
  await doc.save();
  return view(doc, now);
};

// Ask Meta again with the saved token: refreshes the permissions, ad accounts and Pages. A failure is saved on the
// connection (so the page shows it) and thrown with the connection as it now stands.
const check = async (user, now = new Date()) => {
  const doc = await find(true);
  if (!doc || doc.status !== 'connected') throw fail(400, 'Meta is not connected.');
  const token = open(doc.token);
  const stop = async (status, message) => {
    doc.checkedAt = now; doc.checkOk = false; doc.checkMessage = message; doc.updatedByName = nameOf(user);
    await doc.save();
    throw fail(status, message, { meta: view(doc, now) });
  };
  if (!token) return stop(400, 'The saved token can no longer be opened (the server secret was changed). Use "Replace token" to connect again.');
  let found;
  try { found = await inspect(token); } catch (error) {
    if (!(error instanceof MetaError)) throw error;
    // Meta out of reach or limiting calls says nothing about the connection itself: it is not marked as broken.
    if (error.kind === 'network' || error.kind === 'limit') throw fail(statusOf(error), plain(error), { meta: view(doc, now) });
    return stop(statusOf(error), plain(error));
  }
  if (doc.account?.id && found.account.id !== doc.account.id) return stop(400, 'The saved token now belongs to another Meta login. Use "Replace token" to connect again.');
  apply(doc, found, now);
  doc.updatedByName = nameOf(user);
  await doc.save();
  return view(doc, now);
};

// Which ad accounts and Pages the CRM reads: the ids given are ticked, every other one is not.
const saveAssets = async ({ adAccounts, pages } = {}, user, now = new Date()) => {
  const ids = (value) => (Array.isArray(value) && value.length <= 500 && value.every((id) => typeof id === 'string' && id.length <= 60) ? new Set(value) : null);
  const accountIds = ids(adAccounts); const pageIds = ids(pages);
  if (!accountIds || !pageIds) throw fail(400, 'Send the ticked ad accounts and Pages.');
  const doc = await find();
  if (!doc || doc.status !== 'connected') throw fail(400, 'Meta is not connected.');
  const known = (rows, picked) => [...picked].every((id) => rows.some((row) => row.id === id));
  if (!known(doc.adAccounts, accountIds) || !known(doc.pages, pageIds)) throw fail(409, 'The list changed. Reload the page and try again.');
  doc.adAccounts.forEach((row) => { row.use = accountIds.has(row.id); });
  doc.pages.forEach((row) => { row.use = pageIds.has(row.id); });
  doc.updatedByName = nameOf(user);
  await doc.save();
  return view(doc, now);
};

// Removes the saved token only. The record, its lists and everything fetched stay.
const disconnect = async (user, now = new Date()) => {
  const doc = await find();
  if (!doc || doc.status !== 'connected') throw fail(400, 'Meta is not connected.');
  doc.token = ''; doc.tokenTail = '';
  doc.status = 'disconnected';
  doc.disconnectedAt = now; doc.disconnectedByName = nameOf(user);
  doc.updatedByName = nameOf(user);
  await doc.save();
  return view(doc, now);
};

// A fetch found the token dead: the connection shows "Needs attention" with the reason.
const markProblem = async (message, now = new Date()) => {
  await IntegrationConnection.updateOne({ provider: META, status: 'connected' }, { $set: { checkOk: false, checkMessage: String(message || '').slice(0, 500), checkedAt: now } });
};

const overview = async (now = new Date()) => ({ meta: view(await find(), now), guide: guide() });

// For the fetching work of this folder only: the token and the ticked ad accounts and Pages, or null when Meta is not
// connected or the token cannot be opened.
const metaAccess = async () => {
  const doc = await find(true);
  if (!doc || doc.status !== 'connected') return null;
  const token = open(doc.token);
  if (!token) return null;
  const used = (rows) => (rows || []).filter((row) => row.use !== false && !row.missing).map((row) => ({ id: row.id, name: row.name }));
  return { token, adAccounts: used(doc.adAccounts), pages: used(doc.pages) };
};

module.exports = { overview, connect, check, saveAssets, disconnect, metaAccess, markProblem, statusOf, fail, view, stateOf };
