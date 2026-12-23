const test = require('node:test');
const assert = require('node:assert/strict');

const graph = require('./meta/graph');
const { adOf, campaignOf, deepFind, readCampaignPage, readCampaignAds, readAds } = require('./meta/ads');

const TOKEN = 'EAAB-test-token-1234567890-abcdefghijklmnop';
const json = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const fakeMeta = (answer) => {
  const calls = [];
  graph.useFetch(async (url) => {
    const address = new URL(String(url));
    const route = address.pathname.replace(/^\/v\d+\.\d+\/?/, '');
    calls.push({ route, params: Object.fromEntries(address.searchParams) });
    return answer(route, address.searchParams);
  });
  return calls;
};
test.afterEach(() => graph.useFetch());

const metaAd = (id, extra = {}) => ({
  id, account_id: '10', name: `Ad ${id}`, status: 'ACTIVE', effective_status: 'ACTIVE', created_time: '2026-12-01T10:00:00+0530',
  campaign_id: 'c1', campaign: { id: 'c1', name: 'Autism leads', objective: 'OUTCOME_LEADS' }, adset_id: 's1', adset: { id: 's1', name: 'Delhi parents' },
  preview_shareable_link: 'https://fb.me/x',
  creative: { id: 'cr1', thumbnail_url: 'https://img/t.jpg', call_to_action_type: 'SIGN_UP', object_story_spec: { page_id: 'p1', link_data: { message: 'Book a visit', name: 'Free call', link: 'https://fb.me/', call_to_action: { type: 'SIGN_UP', value: { lead_gen_form_id: 'f77' } } } } },
  ...extra,
});

test('an ad is read with its campaign, ad set, Page, text and lead form', () => {
  const ad = adOf(metaAd('a1'), 'act_10');
  assert.equal(ad.metaId, 'a1');
  assert.deepEqual([ad.accountId, ad.campaignId, ad.campaignName, ad.objective, ad.adSetId, ad.adSetName, ad.pageId], ['act_10', 'c1', 'Autism leads', 'OUTCOME_LEADS', 's1', 'Delhi parents', 'p1']);
  assert.deepEqual(ad.creative, { title: 'Free call', body: 'Book a visit', thumbnailUrl: 'https://img/t.jpg', cta: 'SIGN_UP', link: 'https://fb.me/' });
  assert.equal(ad.formId, 'f77');
  assert.equal(ad.createdTime.toISOString(), '2026-12-01T04:30:00.000Z');
  // The lead form is found wherever Meta puts it (video ads, ads with many pictures).
  assert.equal(adOf(metaAd('a2', { creative: { object_story_spec: { page_id: 'p1', video_data: { message: 'Watch', call_to_action: { type: 'LEARN_MORE', value: { lead_gen_form_id: 'f88' } } } } } })).formId, 'f88');
  assert.equal(adOf(metaAd('a3', { creative: { asset_feed_spec: { call_to_actions: [{ type: 'SIGN_UP', value: { lead_gen_form_id: 'f99' } }] } } })).formId, 'f99');
  // An ad made from a post already on the Page: the Page is read from the post's id.
  assert.equal(adOf(metaAd('a6', { creative: { effective_object_story_id: '777_12345' } })).pageId, '777');
  assert.equal(adOf(metaAd('a7', { creative: { object_story_spec: { page_id: 'p1' }, effective_object_story_id: '777_12345' } })).pageId, 'p1');
  // An ad with no lead form, and an ad with almost nothing, do not break.
  assert.equal(adOf(metaAd('a4', { creative: { object_story_spec: { page_id: 'p1', link_data: { link: 'https://site' } } } })).formId, '');
  assert.deepEqual(adOf({ id: 'a5' }).creative, { title: '', body: '', thumbnailUrl: '', cta: '', link: '' });
  assert.equal(deepFind({ a: [{ b: { lead_gen_form_id: 5 } }] }, 'lead_gen_form_id'), '5');
  assert.equal(deepFind(null, 'x'), '');
  assert.deepEqual(campaignOf({ id: 'c1', name: 'C', objective: 'OUTCOME_LEADS', status: 'PAUSED', effective_status: 'PAUSED' }, 'act_1'), { metaId: 'c1', accountId: 'act_1', name: 'C', objective: 'OUTCOME_LEADS', status: 'PAUSED', effectiveStatus: 'PAUSED' });
});

test('campaigns are read a page at a time, and the ads of a campaign only when asked', async () => {
  const calls = fakeMeta((route, params) => {
    if (route === 'act_10/campaigns' && !params.get('after')) return json({ data: [{ id: 'c1', name: 'Autism leads', effective_status: 'ACTIVE' }, { id: 'c2', name: 'Empty one', effective_status: 'PAUSED' }], paging: { cursors: { after: 'CUR1' }, next: 'https://graph/next' } });
    if (route === 'act_10/campaigns') return json({ data: [{ id: 'c3', name: 'Last one', effective_status: 'PAUSED' }], paging: { cursors: { after: 'CUR2' } } });
    if (route === 'c1/ads') return json({ data: [metaAd('a1'), metaAd('a2')] });
    return json({ error: { message: 'unknown', code: 100 } }, 400);
  });
  const first = await readCampaignPage('act_10', TOKEN);
  assert.deepEqual([first.campaigns.map((c) => [c.metaId, c.name, c.accountId]), first.next], [[['c1', 'Autism leads', 'act_10'], ['c2', 'Empty one', 'act_10']], 'CUR1']);
  assert.equal(calls[0].params.effective_status, undefined);
  const second = await readCampaignPage('act_10', TOKEN, { after: first.next, running: true });
  assert.deepEqual([second.campaigns.map((c) => c.metaId), second.next], [['c3'], ''], 'the last page has no next');
  assert.deepEqual([calls[1].params.after, calls[1].params.effective_status], ['CUR1', '["ACTIVE"]']);
  assert.equal(calls.length, 2, 'one call per page; no ad is read with the campaigns');
  const { ads, cut } = await readCampaignAds('c1', TOKEN);
  assert.deepEqual([ads.map((ad) => [ad.metaId, ad.accountId, ad.formId]), cut], [[['a1', 'act_10', 'f77'], ['a2', 'act_10', 'f77']], false]);
});

test('ads are re-read in groups; one deleted ad does not lose the others', async () => {
  const calls = fakeMeta((route, params) => {
    if (route === '' && params.get('ids')) return json({ error: { message: 'Object with ID a2 does not exist', type: 'GraphMethodException', code: 100 } }, 400);
    if (route === 'a1' || route === 'a3') return json(metaAd(route));
    return json({ error: { message: 'Object does not exist', type: 'GraphMethodException', code: 100 } }, 400);
  });
  const found = await readAds(['a1', 'a2', 'a3'], TOKEN);
  assert.deepEqual(found.map((ad) => ad.metaId), ['a1', 'a3']);
  assert.equal(found[0].accountId, 'act_10');
  assert.equal(calls.length, 4, 'one call for the group, then one per ad');
  // A dead token is not mistaken for a deleted ad.
  fakeMeta(() => json({ error: { message: 'expired', type: 'OAuthException', code: 190 } }, 400));
  await assert.rejects(readAds(['a1'], TOKEN), (e) => e.kind === 'token');
});
