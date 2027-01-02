// Channel performance, in detail (Job Posts & Sourcing > Channel performance): for a period, what each channel cost,
// how many candidates it brought and how far they got (as percentages), the money and the people by day, week or
// month, and why candidates were lost. No database here (tested in intake.test.js); the controller reads the records.
const { today: dayOfDate, addDays, daysBetween, weekdayOf } = require('../../utils/dates');
const { CHANNELS } = require('../../constants');

const AD_CHANNEL = 'Meta hiring ad';
// How far a candidate got. Hold / Rejected / Dropped are outcomes, not steps: the steps they reached come from the history.
const RANK = { New: 0, Contacted: 1, Interested: 2, 'Pre-form done': 3, 'Round 1 (HR)': 4, 'Round 2 (Role)': 5, 'Final round': 6, Offer: 7, 'Joined (TRP)': 8 };
const STEPS = [
  { key: 'candidates', label: 'Came in', rank: 0 },
  { key: 'screened', label: 'Pre-form done', rank: 3 },
  { key: 'interviewed', label: 'Interviewed', rank: 4 },
  { key: 'selected', label: 'Selected (offer)', rank: 7 },
  { key: 'joined', label: 'Joined', rank: 8 },
];
const GROUPS = ['day', 'week', 'month'];
const MOST = { day: 62, week: 53, month: 36 };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : null);
const per = (cost, n) => (n > 0 && cost > 0 ? Math.round(cost / n) : null);
const dayOf = (value) => (value ? (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : dayOfDate(new Date(value))) : '');
const rankOf = (stage) => (stage in RANK ? RANK[stage] : -1);
// The furthest step this candidate reached. Joined counts only while they are joined: someone marked joined who then
// did not come (Dropped) got as far as the offer.
const reachedOf = (c) => (c.stage === 'Joined (TRP)' ? 8 : Math.min(7, furthestOf(c)));
const furthestOf = (c) => Math.max(0, rankOf(c.stage), rankOf(c.holdFrom), ...(c.stageHistory || []).flatMap((h) => [rankOf(h.from), rankOf(h.to)]));
// The day they first reached a step (from the history; else the day of their present stage).
const reachedOn = (c, rank) => {
  const hit = (c.stageHistory || []).filter((h) => rankOf(h.to) >= rank && h.at).map((h) => dayOf(h.at)).sort()[0];
  return hit || (rankOf(c.stage) >= rank ? dayOf(c.stageAt || c.createdAt) : '');
};

const bucketKey = (day, group) => (group === 'month' ? day.slice(0, 7) : group === 'week' ? addDays(day, -((weekdayOf(day) + 6) % 7)) : day);
const dayLabel = (day) => `${day.slice(8)} ${MONTHS[Number(day.slice(5, 7)) - 1]}`;
const bucketLabel = (key, group) => (group === 'month' ? `${MONTHS[Number(key.slice(5)) - 1]} ${key.slice(0, 4)}` : group === 'week' ? `Week of ${dayLabel(key)}` : dayLabel(key));
const nextKey = (key, group) => {
  if (group !== 'month') return addDays(key, group === 'week' ? 7 : 1);
  const [y, m] = key.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
};
const keysBetween = (from, to, group) => { const keys = []; for (let k = bucketKey(from, group); k <= bucketKey(to, group) && keys.length < 400; k = nextKey(k, group)) keys.push(k); return keys; };

const emptyRow = (channel) => ({ channel, posts: 0, cost: 0, adSpend: 0, candidates: 0, screened: 0, interviewed: 0, selected: 0, joined: 0, rejected: 0, dropped: 0, hold: 0, active: 0 });
const finishRow = (row, all) => ({
  ...row,
  share: pct(row.candidates, all.candidates), costShare: pct(row.cost, all.cost),
  screenedPct: pct(row.screened, row.candidates), interviewedPct: pct(row.interviewed, row.candidates), selectedPct: pct(row.selected, row.candidates), joinedPct: pct(row.joined, row.candidates),
  rejectedPct: pct(row.rejected, row.candidates), droppedPct: pct(row.dropped, row.candidates),
  costPerCandidate: per(row.cost, row.candidates), costPerInterview: per(row.cost, row.interviewed), costPerHire: per(row.cost, row.joined),
});

// posts: job posts; ads: Meta hiring ads (their spend counts under "Meta hiring ad"); candidates with stageHistory.
// from / to: 'YYYY-MM-DD' ('' from = since the first record). group: 'day' | 'week' | 'month'.
const channelReport = ({ posts = [], ads = [], candidates = [], from = '', to = '', group = 'week', today }) => {
  const end = to && to < today ? to : today;
  const spends = [
    ...posts.map((p) => ({ day: dayOf(p.postedOn || p.createdAt), channel: p.channel, cost: Number(p.cost) || 0, post: true })),
    ...ads.map((a) => ({ day: dayOf(a.start || a.createdAt), channel: AD_CHANNEL, cost: Number(a.spend) || 0, post: false })),
  ].filter((s) => s.day);
  const people = candidates.map((c) => ({ c, day: dayOf(c.createdAt), reached: reachedOf(c) })).filter((x) => x.day);
  const start = from || [...spends.map((s) => s.day), ...people.map((x) => x.day), end].sort()[0];
  const inside = (day) => day >= start && day <= end;

  // By channel: the posts made and the candidates who came in the period, and how far those candidates got.
  const rows = new Map();
  const rowOf = (channel) => { const name = channel || 'Other'; if (!rows.has(name)) rows.set(name, emptyRow(name)); return rows.get(name); };
  const total = emptyRow('All channels');
  const count = (channel, change) => { change(rowOf(channel)); change(total); };
  spends.filter((s) => inside(s.day)).forEach((s) => count(s.channel, (row) => { row.cost += s.cost; if (s.post) row.posts += 1; else row.adSpend += s.cost; }));
  const cohort = people.filter((x) => inside(x.day));
  const lost = new Map();
  cohort.forEach(({ c, reached }) => {
    count(c.source, (row) => {
      row.candidates += 1;
      STEPS.slice(1).forEach((step) => { if (reached >= step.rank) row[step.key] += 1; });
      if (c.stage === 'Rejected') row.rejected += 1; else if (c.stage === 'Dropped') row.dropped += 1; else if (c.stage === 'Hold') row.hold += 1; else if (c.stage !== 'Joined (TRP)') row.active += 1;
    });
    if (c.stage === 'Rejected' || c.stage === 'Dropped') {
      const key = `${c.stage}|${c.closedReason || 'No reason written'}`;
      lost.set(key, (lost.get(key) || 0) + 1);
    }
  });
  const order = (name) => { const i = CHANNELS.indexOf(name); return i < 0 ? CHANNELS.length : i; };
  const channels = [...rows.values()].map((row) => finishRow(row, total)).sort((a, b) => b.candidates - a.candidates || b.cost - a.cost || order(a.channel) - order(b.channel));
  const totals = finishRow(total, total);

  const funnel = STEPS.map((step, i) => ({ key: step.key, label: step.label, count: totals[step.key], ofAll: pct(totals[step.key], totals.candidates), ofPrevious: i ? pct(totals[step.key], totals[STEPS[i - 1].key]) : null }));

  // By day, week or month: what happened on those days (money by the day the post or ad started; people by the day
  // they came in, were selected, joined).
  let unit = GROUPS.includes(group) ? group : 'week';
  while (unit !== 'month' && keysBetween(start, end, unit).length > MOST[unit]) unit = GROUPS[GROUPS.indexOf(unit) + 1];
  const keys = keysBetween(start, end, unit).slice(-MOST[unit]);
  const buckets = new Map(keys.map((key) => [key, { key, label: bucketLabel(key, unit), spend: 0, posts: 0, came: 0, interviewed: 0, selected: 0, joined: 0 }]));
  const put = (day, change) => { if (!day || !inside(day)) return; const bucket = buckets.get(bucketKey(day, unit)); if (bucket) change(bucket); };
  spends.forEach((s) => put(s.day, (b) => { b.spend += s.cost; if (s.post) b.posts += 1; }));
  people.forEach(({ c, day, reached }) => {
    put(day, (b) => { b.came += 1; });
    if (reached >= 4) put(reachedOn(c, 4), (b) => { b.interviewed += 1; });
    if (reached >= 7) put(reachedOn(c, 7), (b) => { b.selected += 1; });
    if (reached >= 8) put(reachedOn(c, 8), (b) => { b.joined += 1; });
  });

  // Where the candidates of the period stand today, who brought them in, and how long joining took.
  const NOW = ['New', 'Contacted', 'Interested', 'Pre-form done', 'Round 1 (HR)', 'Round 2 (Role)', 'Final round', 'Offer', 'Hold', 'Joined (TRP)', 'Rejected', 'Dropped'];
  const stagesNow = NOW.map((stage) => ({ stage, count: cohort.filter((x) => x.c.stage === stage).length })).filter((s) => s.count);
  const byRecruiter = new Map();
  cohort.forEach(({ c, reached }) => {
    const name = c.recruiterName || c.addedByName || 'Not set';
    if (!byRecruiter.has(name)) byRecruiter.set(name, { name, candidates: 0, interviewed: 0, selected: 0, joined: 0 });
    const row = byRecruiter.get(name);
    row.candidates += 1; if (reached >= 4) row.interviewed += 1; if (reached >= 7) row.selected += 1; if (reached >= 8) row.joined += 1;
  });
  const recruiters = [...byRecruiter.values()].map((row) => ({ ...row, joinedPct: pct(row.joined, row.candidates) })).sort((a, b) => b.candidates - a.candidates);
  const took = cohort.filter((x) => x.reached >= 8).map((x) => daysBetween(x.day, reachedOn(x.c, 8) || x.day)).filter((n) => n >= 0);
  const daysToHire = took.length ? Math.round(took.reduce((a, n) => a + n, 0) / took.length) : null;

  const lostTotal = totals.rejected + totals.dropped;
  return {
    period: { from: start, to: end, days: daysBetween(start, end) + 1, group: unit, groupAsked: group, allTime: !from },
    totals, channels, funnel, stagesNow, recruiters, daysToHire,
    timeline: [...buckets.values()],
    lost: [...lost.entries()].map(([key, n]) => ({ kind: key.split('|')[0] === 'Rejected' ? 'Rejected by us' : 'Candidate backed out', reason: key.slice(key.indexOf('|') + 1), count: n, pct: pct(n, lostTotal) })).sort((a, b) => b.count - a.count),
  };
};

module.exports = { channelReport, reachedOf, bucketKey, STEPS, AD_CHANNEL };
