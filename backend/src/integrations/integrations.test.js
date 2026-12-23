const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-for-integrations';
const { seal, open, tail } = require('./secretBox');
const graph = require('./meta/graph');
const { inspect, mergeAssets, abilitiesOf, accountStatus, PERMISSIONS, ABILITIES } = require('./meta/account');
const { view, stateOf } = require('./service');

const TOKEN = 'EAAB-test-token-1234567890-abcdefghijklmnop';
const json = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
// A stand-in for Meta: answers by the path after the version. Remembers every call.
const fakeMeta = (routes) => {
  const calls = [];
  graph.useFetch(async (url, options) => {
    const address = new URL(String(url));
    const route = address.pathname.replace(/^\/v\d+\.\d+\//, '');
    calls.push({ route, params: Object.fromEntries(address.searchParams), headers: options.headers });
    const reply = routes[route];
    if (!reply) return json({ error: { message: `Unknown path ${route}`, type: 'GraphMethodException', code: 100 } }, 400);
    return typeof reply === 'function' ? reply(address) : json(reply);
  });
  return calls;
};
const refused = (code, message = 'refused') => json({ error: { message, type: 'OAuthException', code } }, 400);

test.afterEach(() => graph.useFetch());

test('a token is stored sealed and opens only unchanged', () => {
  const sealed = seal(TOKEN);
  assert.ok(!sealed.includes(TOKEN) && !sealed.includes(TOKEN.slice(0, 12)));
  assert.equal(open(sealed), TOKEN);
  assert.notEqual(seal(TOKEN), sealed, 'the same token never seals to the same text');
  const parts = sealed.split(':');
  const changed = [parts[0], parts[1], parts[2], Buffer.from('other-data-here').toString('base64')].join(':');
  assert.equal(open(changed), '');
  assert.equal(open(''), '');
  assert.equal(open('plain-text'), '');
  assert.equal(tail(TOKEN), 'mnop');
  const before = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'another-secret-entirely';
  try { assert.equal(open(sealed), '', 'another server secret does not open it'); } finally { process.env.JWT_SECRET = before; }
});

test('calls to Meta carry the token in the header and follow paging by cursor', async () => {
  const calls = fakeMeta({
    'me/adaccounts': (address) => (address.searchParams.get('after') === 'c2'
      ? json({ data: [{ id: 'act_2' }], paging: { cursors: { after: 'c3' } } })
      : json({ data: [{ id: 'act_1' }], paging: { cursors: { after: 'c2' }, next: 'https://graph.facebook.com/next?access_token=SECRET' } })),
  });
  const rows = await graph.graphAll('me/adaccounts', { fields: 'id' }, TOKEN);
  assert.deepEqual(rows.map((row) => row.id), ['act_1', 'act_2']);
  assert.equal(calls.length, 2);
  for (const call of calls) {
    assert.equal(call.headers.Authorization, `Bearer ${TOKEN}`);
    assert.equal(call.params.access_token, undefined, 'the token is never put in the address');
  }
});

test('failures at Meta are sorted and told in plain words, without the token', async () => {
  fakeMeta({ me: () => refused(190, `Error validating access token ${TOKEN}`) });
  const error = await graph.graphGet('me', {}, TOKEN).catch((e) => e);
  assert.ok(error instanceof graph.MetaError);
  assert.equal(error.kind, 'token');
  assert.match(graph.plain(error), /did not accept the access token/);
  assert.equal(graph.kindOf(200), 'permission');
  assert.equal(graph.kindOf(10), 'permission');
  assert.equal(graph.kindOf(17), 'limit');
  assert.equal(graph.kindOf(100), 'meta');
  assert.match(graph.plain(new graph.MetaError('API calls from the server require an appsecret_proof argument', { code: 100 })), /Require app secret/);
  graph.useFetch(async () => { throw new Error(`connect ECONNREFUSED ${TOKEN}`); });
  const down = await graph.graphGet('me', {}, TOKEN).catch((e) => e);
  assert.equal(down.kind, 'network');
  assert.ok(!down.message.includes(TOKEN) && !graph.plain(down).includes(TOKEN));
  await assert.rejects(graph.graphGet('me', {}, ''), (e) => e.kind === 'token');
});

test('a token is read in full: owner, app, expiry, permissions, ad accounts and Pages', async () => {
  fakeMeta({
    me: { id: '111', name: 'CRM System User' },
    'me/permissions': { data: [{ permission: 'ads_read', status: 'granted' }, { permission: 'pages_show_list', status: 'granted' }, { permission: 'leads_retrieval', status: 'declined' }] },
    debug_token: { data: { app_id: '999', application: 'Clinic CRM', type: 'SYSTEM_USER', expires_at: 0, is_valid: true, scopes: ['ads_read'] } },
    'me/adaccounts': { data: [{ id: 'act_10', account_id: '10', name: 'Main account', currency: 'INR', timezone_name: 'Asia/Kolkata', account_status: 1, business: { id: 'b1', name: 'Clinic' } }] },
    'me/accounts': { data: [{ id: 'p1', name: 'Clinic Page', category: 'Medical', tasks: ['ADVERTISE', 'ANALYZE'] }] },
  });
  const found = await inspect(TOKEN);
  assert.deepEqual(found.account, { id: '111', name: 'CRM System User' });
  assert.deepEqual(found.app, { id: '999', name: 'Clinic CRM' });
  assert.equal(found.neverExpires, true);
  assert.equal(found.expiresAt, null);
  assert.deepEqual(found.permissions, ['ads_read', 'pages_show_list']);
  assert.deepEqual(found.declined, ['leads_retrieval']);
  assert.equal(found.adAccounts[0].id, 'act_10');
  assert.equal(found.adAccounts[0].timezone, 'Asia/Kolkata');
  assert.equal(found.pages[0].name, 'Clinic Page');
  assert.deepEqual(found.notes, []);
});

test('what cannot be read becomes a note; a dead token fails the whole check', async () => {
  fakeMeta({
    me: { id: '111', name: 'CRM' },
    'me/permissions': () => refused(100, 'Unsupported get request'),
    debug_token: () => refused(100, 'not allowed'),
    'me/adaccounts': () => refused(200, 'Requires ads_read permission'),
    'me/accounts': { data: [] },
  });
  const found = await inspect(TOKEN);
  assert.equal(found.permissionsKnown, false);
  assert.equal(found.neverExpires, false, 'no expiry is claimed when Meta did not say');
  assert.equal(found.adAccounts.length, 0);
  assert.equal(found.notes.length, 2);
  assert.match(found.notes.join(' '), /permissions of the token could not be read/);
  assert.match(found.notes.join(' '), /ad accounts could not be read/);

  // The token check lists the permissions when the permission list itself is refused.
  fakeMeta({
    me: { id: '111', name: 'CRM' },
    'me/permissions': () => refused(100, 'Unsupported get request'),
    debug_token: { data: { app_id: '9', application: 'App', expires_at: 1900000000, scopes: ['ads_read'] } },
    'me/adaccounts': { data: [] },
    'me/accounts': { data: [] },
  });
  const viaCheck = await inspect(TOKEN);
  assert.equal(viaCheck.permissionsKnown, true);
  assert.deepEqual(viaCheck.permissions, ['ads_read']);
  assert.deepEqual(viaCheck.notes, []);
  assert.equal(viaCheck.expiresAt.getTime(), 1900000000 * 1000);

  fakeMeta({ me: () => refused(190, 'expired') });
  await assert.rejects(inspect(TOKEN), (e) => e.kind === 'token');
  fakeMeta({ me: { id: '1', name: 'x' }, 'me/permissions': { data: [] }, debug_token: { data: {} }, 'me/adaccounts': () => refused(190, 'expired midway'), 'me/accounts': { data: [] } });
  await assert.rejects(inspect(TOKEN), (e) => e.kind === 'token');
});

test('a system user token: lists come from its assigned assets, the app from the app itself', async () => {
  const calls = fakeMeta({
    me: { id: '555', name: 'CRM' },
    'me/permissions': { data: [{ permission: 'ads_read', status: 'granted' }] },
    debug_token: () => refused(100, 'You must provide an app access token'),
    app: { id: '999', name: 'Clinic CRM' },
    'me/adaccounts': () => refused(100, 'Unsupported get request'),
    '555/assigned_ad_accounts': { data: [{ id: 'act_7', account_id: '7', name: 'Assigned account', account_status: 1 }] },
    'me/accounts': { data: [] },
    '555/assigned_pages': { data: [{ id: 'p9', name: 'Assigned Page' }] },
  });
  const found = await inspect(TOKEN);
  assert.deepEqual(found.app, { id: '999', name: 'Clinic CRM' });
  assert.equal(found.neverExpires, false);
  assert.equal(found.expiresAt, null);
  assert.deepEqual(found.adAccounts.map((row) => row.id), ['act_7']);
  assert.deepEqual(found.pages.map((row) => row.id), ['p9']);
  assert.deepEqual(found.notes, [], 'a refusal at one place is not a note when another place answered');
  assert.ok(calls.some((call) => call.route === '555/assigned_pages'));

  // An empty list that Meta did answer is simply empty: no note.
  fakeMeta({ me: { id: '555', name: 'CRM' }, 'me/permissions': { data: [] }, 'me/adaccounts': { data: [] }, 'me/accounts': { data: [] } });
  const none = await inspect(TOKEN);
  assert.deepEqual([none.adAccounts, none.pages, none.notes], [[], [], []]);
});

test('each ability names the permissions that are missing', () => {
  const all = PERMISSIONS.map((item) => item.key);
  assert.ok(abilitiesOf(all).every((item) => item.ok && item.missing.length === 0));
  const byKey = Object.fromEntries(abilitiesOf(['ads_read', 'pages_show_list']).map((item) => [item.key, item]));
  assert.equal(byKey.ads.ok, true);
  assert.equal(byKey.leads.ok, false);
  assert.deepEqual(byKey.leads.missing, ['pages_read_engagement', 'pages_manage_ads', 'leads_retrieval', 'ads_management']);
  assert.equal(abilitiesOf(['ads_management']).find((item) => item.key === 'ads').ok, true, 'the wider ads permission covers reading');
  assert.deepEqual(abilitiesOf(['ads_read'], false), [], 'nothing is claimed when the permissions are not known');
  // Every permission an ability needs is one the page tells the person to tick.
  for (const ability of ABILITIES) for (const need of ability.needs) assert.ok(all.includes(need), `${need} is in the list to tick`);
  assert.deepEqual(accountStatus(1), { label: 'Active', active: true });
  assert.equal(accountStatus(2).active, false);
  assert.equal(accountStatus(55).label, 'Status 55');
});

test('a later check keeps the ticks, adds new rows ticked and keeps a vanished row marked', () => {
  const old = [{ id: 'act_1', name: 'Old name', use: false }, { id: 'act_2', name: 'Gone', use: true }];
  const merged = mergeAssets(old, [{ id: 'act_1', name: 'New name' }, { id: 'act_3', name: 'Brand new' }]);
  assert.deepEqual(merged, [
    { id: 'act_1', name: 'New name', use: false, missing: false },
    { id: 'act_3', name: 'Brand new', use: true, missing: false },
    { id: 'act_2', name: 'Gone', use: true, missing: true },
  ]);
  assert.equal(mergeAssets(merged, [{ id: 'act_2', name: 'Back' }]).find((row) => row.id === 'act_2').missing, false);
});

test('the browser never gets the token, and the state follows the connection', () => {
  const now = new Date('2026-12-23T10:00:00Z');
  assert.equal(stateOf(null), 'not_connected');
  assert.deepEqual(view(null, now).adAccounts, []);
  const doc = {
    status: 'connected', token: seal(TOKEN), tokenTail: 'mnop', checkOk: true, permissions: ['ads_read'], permissionsKnown: true,
    account: { id: '1', name: 'CRM' }, app: { id: '9', name: 'App' }, neverExpires: false, expiresAt: new Date('2026-12-30T10:00:00Z'),
    adAccounts: [{ id: 'act_1', name: 'Main', status: 2, use: true }], pages: [], notes: [],
  };
  const shown = view(doc, now);
  assert.equal(shown.state, 'connected');
  assert.equal(shown.expiresInDays, 7);
  assert.equal(shown.adAccounts[0].statusLabel, 'Disabled');
  assert.equal(shown.adAccounts[0].active, false);
  assert.equal(shown.can.find((item) => item.key === 'ads').ok, true);
  const text = JSON.stringify(shown);
  assert.ok(!('token' in shown) && !text.includes(TOKEN) && !text.includes(doc.token), 'no token, plain or sealed');
  assert.equal(shown.tokenTail, 'mnop');

  assert.equal(view({ ...doc, expiresAt: new Date('2026-12-22T10:00:00Z') }, now).state, 'problem');
  assert.match(view({ ...doc, expiresAt: new Date('2026-12-22T10:00:00Z') }, now).checkMessage, /has expired/);
  assert.equal(view({ ...doc, checkOk: false, checkMessage: 'Meta did not accept the access token.' }, now).state, 'problem');
  const off = view({ ...doc, status: 'disconnected', token: '', tokenTail: 'mnop' }, now);
  assert.equal(off.state, 'disconnected');
  assert.equal(off.tokenTail, '');
  assert.deepEqual(off.can, []);
  assert.equal(off.adAccounts.length, 1, 'the lists stay after disconnecting');
});

test('every Integrations route is the Super Admin\'s, and no other folder reaches Meta or the token', () => {
  const routes = fs.readFileSync(path.join(__dirname, 'routes.js'), 'utf8');
  assert.match(routes, /router\.use\(protect, requireSuperAdmin\);/);
  assert.ok(routes.indexOf('router.use(protect, requireSuperAdmin)') < routes.search(/router\.(get|post|patch|put|delete)\(/), 'the guard comes before every route');
  // Only this folder talks to Meta or opens the token.
  const src = path.join(__dirname, '..');
  const offenders = [];
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).forEach((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { if (full !== __dirname) walk(full); return; }
    if (!entry.name.endsWith('.js')) return;
    const code = fs.readFileSync(full, 'utf8');
    if (/graph\.facebook\.com|integrations\/secretBox|integrations\/meta\/graph|IntegrationConnection/.test(code)) offenders.push(path.relative(src, full));
  });
  walk(src);
  assert.deepEqual(offenders, []);
});
