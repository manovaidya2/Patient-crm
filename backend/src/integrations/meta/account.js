const { graphGet, graphAll, MetaError, plain } = require('./graph');

// What a Meta access token is and what it can reach: who it belongs to, its permissions, its ad accounts and its
// Pages. Used when the Super Admin connects Meta and at every later check. Read only.

// The permissions to tick when the token is generated, with what each one is for (shown on the Integrations page).
const PERMISSIONS = [
  { key: 'ads_read', for: 'ads, budgets and spend' },
  { key: 'business_management', for: "the business's ad accounts and Pages" },
  { key: 'pages_show_list', for: 'the list of Pages' },
  { key: 'pages_read_engagement', for: 'Page details' },
  { key: 'pages_manage_ads', for: 'lead forms of the Pages' },
  { key: 'leads_retrieval', for: 'leads that come from the forms' },
  { key: 'ads_management', for: 'asked by Meta before it gives leads (the CRM still never changes an ad)' },
  { key: 'pages_manage_metadata', for: 'getting a new lead the moment it comes' },
];

// What the CRM reads, and the permissions each needs. A wider permission covers a narrower one.
const ABILITIES = [
  { key: 'ads', label: 'Ads, budgets and spend', needs: ['ads_read'] },
  { key: 'forms', label: 'Lead forms', needs: ['pages_show_list', 'pages_read_engagement', 'pages_manage_ads'] },
  { key: 'leads', label: 'Leads from the forms', needs: ['pages_show_list', 'pages_read_engagement', 'pages_manage_ads', 'leads_retrieval', 'ads_management'] },
  { key: 'live', label: 'New leads the moment they come', needs: ['pages_manage_metadata', 'leads_retrieval'] },
];
const COVERED_BY = { ads_read: ['ads_management'] };
const has = (granted, permission) => granted.includes(permission) || (COVERED_BY[permission] || []).some((wider) => granted.includes(wider));

// For each ability: allowed or not, and which permissions are missing. Empty when Meta did not say what the token has.
const abilitiesOf = (granted, known = true) => (known ? ABILITIES.map(({ key, label, needs }) => {
  const missing = needs.filter((permission) => !has(granted || [], permission));
  return { key, label, ok: missing.length === 0, missing };
}) : []);

// Meta's account_status numbers.
const ACCOUNT_STATUS = {
  1: 'Active', 2: 'Disabled', 3: 'Payment due', 7: 'Under review', 8: 'Payment being settled', 9: 'In grace period',
  100: 'Closing', 101: 'Closed', 201: 'Active', 202: 'Closed',
};
const accountStatus = (status) => ({ label: ACCOUNT_STATUS[Number(status)] || (status ? `Status ${status}` : ''), active: [1, 201].includes(Number(status)) });

const text = (value, max = 200) => String(value ?? '').trim().slice(0, max);
const adAccountOf = (row) => ({
  id: text(row.id, 60),
  accountId: text(row.account_id, 60),
  name: text(row.name),
  currency: text(row.currency, 10),
  timezone: text(row.timezone_name, 80),
  status: Number(row.account_status) || 0,
  business: { id: text(row.business?.id, 60), name: text(row.business?.name) },
});
const pageOf = (row) => ({
  id: text(row.id, 60),
  name: text(row.name),
  category: text(row.category),
  tasks: Array.isArray(row.tasks) ? row.tasks.map((task) => text(task, 40)).filter(Boolean).slice(0, 20) : [],
});

// A wrong or dead token, or Meta out of reach, fails the whole check. Anything else Meta refuses is only that part.
const fatal = (error) => !(error instanceof MetaError) || ['token', 'network', 'limit'].includes(error.kind);

// A part of the check that failed without breaking the connection: remembered as a note, in plain words.
const soft = async (notes, what, read, fallback) => {
  try { return await read(); } catch (error) {
    if (fatal(error)) throw error;
    notes.push(`${what} could not be read. ${plain(error)}`);
    return fallback;
  }
};

// A list Meta gives in more than one place (a person's token and a system user's token are answered differently):
// the first place that has rows. A note is kept only when no place could be read.
const firstList = async (notes, what, reads) => {
  let refusal = null; let answered = false;
  for (const read of reads) {
    try {
      const rows = await read();
      answered = true;
      if (rows.length) return rows;
    } catch (error) {
      if (fatal(error)) throw error;
      refusal = refusal || error;
    }
  }
  if (!answered && refusal) notes.push(`${what} could not be read. ${plain(refusal)}`);
  return [];
};

// Everything about the token, read from Meta. Throws a MetaError when the token is not accepted or Meta cannot be
// reached.
const inspect = async (token) => {
  const notes = [];
  const me = await graphGet('me', { fields: 'id,name' }, token);

  const unknown = { known: false, permissions: [], declined: [] };
  const permissionNotes = [];
  let granted = await soft(permissionNotes, 'The permissions of the token', async () => {
    const body = await graphGet('me/permissions', { limit: 200 }, token);
    const rows = Array.isArray(body.data) ? body.data : [];
    return { known: true, permissions: rows.filter((row) => row.status === 'granted').map((row) => text(row.permission, 80)), declined: rows.filter((row) => row.status !== 'granted').map((row) => text(row.permission, 80)) };
  }, unknown);

  // Which app made the token, its kind and when it expires. Meta's own token check; not every token may ask it, so a
  // refusal is not an error.
  let debug = null;
  try { debug = (await graphGet('debug_token', { input_token: token }, token)).data || null; } catch (error) {
    if (!(error instanceof MetaError)) throw error;
    if (error.kind === 'network') throw error;
  }
  // The app's name, when the token check was refused (it is open only to some tokens).
  let app = { id: text(debug?.app_id, 60), name: text(debug?.application) };
  if (!app.id) {
    try { const found = await graphGet('app', { fields: 'id,name' }, token); app = { id: text(found.id, 60), name: text(found.name) }; } catch (error) { if (fatal(error) && error.kind !== 'token') throw error; }
  }
  // The token check also lists the permissions: used when the list above could not be read.
  if (!granted.known && Array.isArray(debug?.scopes)) granted = { known: true, permissions: debug.scopes.map((scope) => text(scope, 80)), declined: [] };
  if (!granted.known) notes.push(...permissionNotes);

  const accountFields = { fields: 'account_id,name,currency,timezone_name,account_status,business{id,name}' };
  const pageFields = { fields: 'id,name,category,tasks' };
  const owner = encodeURIComponent(text(me.id, 60));
  const adAccounts = (await firstList(notes, 'The ad accounts', [
    () => graphAll('me/adaccounts', accountFields, token),
    () => graphAll(`${owner}/assigned_ad_accounts`, accountFields, token),
  ])).map(adAccountOf).filter((row) => row.id);
  const pages = (await firstList(notes, 'The Pages', [
    () => graphAll('me/accounts', pageFields, token),
    () => graphAll(`${owner}/assigned_pages`, pageFields, token),
  ])).map(pageOf).filter((row) => row.id);

  const expiry = Number(debug?.expires_at);
  return {
    account: { id: text(me.id, 60), name: text(me.name) },
    app,
    tokenType: text(debug?.type, 40),
    neverExpires: Boolean(debug) && expiry === 0,
    expiresAt: expiry > 0 ? new Date(expiry * 1000) : null,
    permissionsKnown: granted.known,
    permissions: granted.permissions,
    declined: granted.declined,
    adAccounts,
    pages,
    notes: [...new Set(notes)].slice(0, 6),
  };
};

// The lists as Meta gives them now, keeping each row's "use" tick. A row Meta no longer lists stays, marked missing,
// so nothing fetched under it loses its name; new rows start ticked.
const mergeAssets = (old = [], fresh = []) => {
  const before = new Map(old.map((row) => [row.id, row]));
  const now = new Set(fresh.map((row) => row.id));
  return [
    ...fresh.map((row) => ({ ...row, use: before.has(row.id) ? before.get(row.id).use !== false : true, missing: false })),
    ...old.filter((row) => !now.has(row.id)).map((row) => ({ ...(typeof row.toObject === 'function' ? row.toObject() : row), missing: true })),
  ];
};

module.exports = { inspect, mergeAssets, abilitiesOf, accountStatus, PERMISSIONS, ABILITIES };
