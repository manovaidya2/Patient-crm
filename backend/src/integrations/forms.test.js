const test = require('node:test');
const assert = require('node:assert/strict');

const graph = require('./meta/graph');
const { leadOf, formOf, readLeads, readPageForms, pageReader } = require('./meta/leads');
const { leadsDue } = require('./sync');
const { dayStart, adKind } = require('./library');

const TOKEN = 'EAAB-test-token-1234567890-abcdefghijklmnop';
const PAGE_TOKEN = 'EAAB-page-token-1234567890-abcdefghijklmnop';
const json = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const refuse = (code, message = 'no') => json({ error: { message, type: 'OAuthException', code } }, 400);
const fakeMeta = (answer) => {
  const calls = [];
  graph.useFetch(async (url, options) => {
    const address = new URL(String(url));
    const route = address.pathname.replace(/^\/v\d+\.\d+\/?/, '');
    const call = { route, params: Object.fromEntries(address.searchParams), token: String(options.headers.Authorization).replace('Bearer ', '') };
    calls.push(call);
    return answer(route, address.searchParams, call.token);
  });
  return calls;
};
test.afterEach(() => graph.useFetch());

test('a lead keeps the form and ad it came from, and its answers', () => {
  const lead = leadOf({ id: 'l1', created_time: '2026-12-23T09:15:00+0000', ad_id: 'a1', ad_name: 'Ad a1', adset_id: 's1', adset_name: 'Delhi parents', campaign_id: 'c1', campaign_name: 'Autism leads', form_id: 'f77', platform: 'ig', is_organic: false,
    field_data: [{ name: 'full_name', values: ['Asha Verma'] }, { name: 'phone_number', values: ['+919812345678'] }, { name: 'city', values: ['Noida'] }, { name: 'child_age?', values: ['6'] }, { name: '', values: ['x'] }] });
  assert.deepEqual([lead.metaId, lead.adId, lead.adName, lead.adSetName, lead.campaignName, lead.formId, lead.platform, lead.isOrganic], ['l1', 'a1', 'Ad a1', 'Delhi parents', 'Autism leads', 'f77', 'ig', false]);
  assert.deepEqual([lead.name, lead.phone, lead.city, lead.email], ['Asha Verma', '+919812345678', 'Noida', '']);
  assert.equal(lead.fields.length, 4, 'every named answer is kept');
  assert.equal(leadOf({ id: 'l2', field_data: [{ name: 'first_name', values: ['Ravi'] }, { name: 'last_name', values: ['Rao'] }, { name: 'work_email', values: ['r@x.in'] }, { name: 'whatsapp_number', values: ['98'] }] }).name, 'Ravi Rao');
  // A lead that came without an ad.
  const organic = leadOf({ id: 'l3', is_organic: true, form_id: 'f77' });
  assert.deepEqual([organic.isOrganic, organic.adId, organic.fields], [true, '', []]);
});

test('the lead forms of a Page are read with their status and count of leads', async () => {
  assert.deepEqual(formOf({ id: 'f77', name: 'Visit form', status: 'ACTIVE', leads_count: 1132, created_time: '2026-09-20T10:00:00+0000' }), { metaId: 'f77', name: 'Visit form', status: 'ACTIVE', leadsCount: 1132, createdTime: new Date('2026-09-20T10:00:00Z') });
  assert.equal(formOf({ id: 'f1' }).leadsCount, 0);
  const calls = fakeMeta(() => json({ data: [{ id: 'f1', name: 'A', status: 'ACTIVE', leads_count: 5 }, { id: 'f2', name: 'B', status: 'ARCHIVED' }, { name: 'no id' }] }));
  const { forms, cut } = await readPageForms('p1', TOKEN);
  assert.deepEqual(forms.map((form) => [form.metaId, form.status, form.leadsCount]), [['f1', 'ACTIVE', 5], ['f2', 'ARCHIVED', 0]]);
  assert.equal(cut, false);
  assert.equal(calls[0].route, 'p1/leadgen_forms');
});

test('leads are asked for by form: all, after a moment, or between two moments', async () => {
  const rows = [{ id: 'l9', created_time: '2026-12-23T09:15:00+0000', field_data: [] }];
  const calls = fakeMeta(() => json({ data: rows }));
  const read = await readLeads('f77', TOKEN, { after: new Date('2026-12-23T00:00:00Z') });
  assert.equal(read.leads[0].formId, 'f77', 'a lead without its form belongs to the form it was read from');
  assert.equal(calls[0].route, 'f77/leads');
  assert.deepEqual(JSON.parse(calls[0].params.filtering), [{ field: 'time_created', operator: 'GREATER_THAN', value: Date.UTC(2026, 11, 23) / 1000 }]);
  await readLeads('f77', TOKEN);
  assert.equal(calls[1].params.filtering, undefined, 'with no moment, every lead Meta still has is asked for');
  await readLeads('f77', TOKEN, { after: new Date('2026-12-01T00:00:00Z'), before: new Date('2026-12-10T00:00:00Z') });
  assert.deepEqual(JSON.parse(calls[2].params.filtering).map((f) => f.operator), ['GREATER_THAN', 'LESS_THAN']);

  // Meta does not take the "before" filter: the leads after the first moment are read instead.
  const second = fakeMeta((route, params) => (String(params.get('filtering')).includes('LESS_THAN') ? refuse(100, 'Invalid filter') : json({ data: rows })));
  const fallback = await readLeads('f77', TOKEN, { after: new Date('2026-12-01T00:00:00Z'), before: new Date('2026-12-10T00:00:00Z') });
  assert.equal(fallback.leads.length, 1);
  assert.deepEqual(JSON.parse(second[1].params.filtering).map((f) => f.operator), ['GREATER_THAN']);
  // A dead token is never retried as if it were the filter.
  const dead = fakeMeta(() => refuse(190, 'expired'));
  await assert.rejects(readLeads('f77', TOKEN, { before: new Date() }), (e) => e.kind === 'token');
  assert.equal(dead.length, 1);
});

test("a Page's reads use the Page's own token first, then the main token", async () => {
  // The Page's token works.
  let calls = fakeMeta((route) => (route === 'me/accounts' ? json({ data: [{ id: 'p1', access_token: PAGE_TOKEN }] }) : json({ data: [] })));
  let ask = pageReader(TOKEN);
  await ask('p1', (token) => readPageForms('p1', token));
  await ask('p1', (token) => readPageForms('p1', token));
  assert.deepEqual(calls.map((c) => [c.route, c.token === PAGE_TOKEN]), [['me/accounts', false], ['p1/leadgen_forms', true], ['p1/leadgen_forms', true]], 'the Page tokens are asked for once');

  // The Page's token is refused: the main token is tried.
  calls = fakeMeta((route, params, token) => (route === 'me/accounts' ? json({ data: [{ id: 'p1', access_token: PAGE_TOKEN }] }) : token === PAGE_TOKEN ? refuse(200, 'page token refused') : json({ data: [{ id: 'f1' }] })));
  ask = pageReader(TOKEN);
  assert.equal((await ask('p1', (token) => readPageForms('p1', token))).forms.length, 1);

  // Both refused: the person reads what the Page's token was told.
  fakeMeta((route, params, token) => (route === 'me/accounts' ? json({ data: [{ id: 'p1', access_token: PAGE_TOKEN }] }) : refuse(200, token === PAGE_TOKEN ? 'page token refused' : 'main token refused')));
  ask = pageReader(TOKEN);
  await assert.rejects(ask('p1', (token) => readPageForms('p1', token)), /page token refused/);

  // Meta gives no token for the Page (or the list of Pages is refused): the main token is used.
  calls = fakeMeta((route) => (route === 'me/accounts' ? refuse(200, 'no pages') : json({ data: [] })));
  ask = pageReader(TOKEN);
  await ask('p1', (token) => readPageForms('p1', token));
  assert.equal(calls[1].token, TOKEN);
  // A dead token stops the work at once.
  fakeMeta(() => refuse(190, 'expired'));
  await assert.rejects(pageReader(TOKEN)('p1', (token) => readPageForms('p1', token)), (e) => e.kind === 'token');
});

test('which forms are asked for leads in a run', () => {
  const now = new Date('2026-12-23T12:00:00Z');
  const ago = (minutes) => new Date(now.getTime() - minutes * 60000);
  const days = (n) => ago(n * 24 * 60);
  assert.equal(leadsDue({ leadsReadAt: null, status: 'ARCHIVED' }, now), true, 'never asked yet');
  assert.equal(leadsDue({ leadsReadAt: ago(1), status: 'ACTIVE', leadsThrough: days(2), addedAt: days(90) }, now), true, 'a lead came this week: every minute');
  assert.equal(leadsDue({ leadsReadAt: ago(1), status: 'ACTIVE', leadsThrough: null, addedAt: days(1) }, now), true, 'added this week: every minute');
  assert.equal(leadsDue({ leadsReadAt: ago(5), status: 'ACTIVE', leadsThrough: days(30), addedAt: days(90) }, now), false, 'no lead for a week: not every minute');
  assert.equal(leadsDue({ leadsReadAt: ago(16), status: 'ACTIVE', leadsThrough: days(30), addedAt: days(90) }, now), true, 'no lead for a week: every 15 minutes');
  assert.equal(leadsDue({ leadsReadAt: ago(120), status: 'ARCHIVED', leadsThrough: days(1), addedAt: days(2) }, now), false, 'an archived form: not again the same day');
  assert.equal(leadsDue({ leadsReadAt: days(1.1), status: 'ARCHIVED', addedAt: days(2) }, now), true, 'an archived form: once a day');
  assert.equal(leadsDue({ leadsReadAt: ago(3), status: 'ACTIVE', leadsNote: 'refused', leadsThrough: days(1), addedAt: days(2) }, now), false, 'the last read failed: not every minute');
  assert.equal(leadsDue({ leadsReadAt: ago(16), status: 'ACTIVE', leadsNote: 'refused', addedAt: days(2) }, now), true, 'the last read failed: tried again after 15 minutes');
});

test('an ad says how it brings people in', () => {
  assert.equal(adKind({ formId: 'f1', creative: { cta: 'WHATSAPP_MESSAGE' } }), 'form');
  assert.equal(adKind({ formId: '', creative: { cta: 'WHATSAPP_MESSAGE' } }), 'whatsapp');
  assert.equal(adKind({ formId: '', creative: { cta: 'CALL_NOW' } }), 'call');
  assert.equal(adKind({ formId: '', creative: { cta: 'MESSAGE_PAGE' } }), 'message');
  assert.equal(adKind({ formId: '', creative: { cta: 'LEARN_MORE', link: 'https://site.in' } }), 'website');
  assert.equal(adKind({ formId: '', creative: {} }), '');
});

test('a day filter starts at midnight in Indian time', () => {
  assert.equal(dayStart('2026-12-23').toISOString(), '2026-12-22T18:30:00.000Z');
  assert.equal(dayStart('23-12-2026'), null);
  assert.equal(dayStart(''), null);
});
