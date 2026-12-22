const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('./rules');

const TODAY = '2026-12-09';

test('a new manpower request always starts as Planned', () => {
  assert.equal(R.readRequest({ role: 'Receptionist', positions: 2 }, { creating: true }).value.status, 'Planned');
  assert.match(R.readRequest({ role: 'X', status: 'Approved' }, { creating: true }).error, /starts as Planned/);
  assert.match(R.readRequest({ positions: 2 }, { creating: true }).error, /role/);
  assert.match(R.readRequest({ role: 'X', positions: 0 }, { creating: true }).error, /Positions/);
});

test('approving and cancelling are not ordinary edits', () => {
  assert.match(R.readRequest({ status: 'Approved' }, { current: { status: 'Planned' } }).error, /Approve/);
  assert.match(R.readRequest({ status: 'Cancelled' }, { current: { status: 'Open' } }).error, /Cancel/);
  assert.equal(R.readRequest({ status: 'Open' }, { current: { status: 'Approved' } }).value.status, 'Open');
  assert.equal(R.readRequest({ status: 'Filled' }, { current: { status: 'Open' } }).value.status, 'Filled');
  assert.match(R.readRequest({ status: 'Open' }, { current: { status: 'Planned' } }).error, /cannot be moved/);
});

test('request dates and salary range are checked', () => {
  assert.match(R.readRequest({ raisedOn: '2026-12-10', neededBy: '2026-12-01' }, { current: { status: 'Open' } }).error, /Needed by/);
  assert.match(R.readRequest({ salaryMin: 30000, salaryMax: 20000 }, { current: { status: 'Open' } }).error, /highest salary/);
});

test('job posts: counts must add up and links must be web links', () => {
  assert.equal(R.readPost({ role: 'Sales', channel: 'Naukri' }, { creating: true }).value.channel, 'Naukri');
  assert.match(R.readPost({ role: 'Sales' }, { creating: true }).error, /channel/);
  assert.match(R.readPost({ role: 'S', channel: 'Indeed', applicants: 3, shortlisted: 5 }, { creating: true }).error, /Shortlisted/);
  assert.match(R.readPost({ role: 'S', channel: 'Indeed', link: 'naukri.com/x' }, { creating: true }).error, /http/);
});

test('candidates need a name and a phone; Joined (TRP) comes only from an offer', () => {
  assert.match(R.readCandidate({ name: 'Asha' }, { creating: true }).error, /phone/);
  assert.equal(R.readCandidate({ name: 'Asha', phone: '98765 43210' }, { creating: true }).value.name, 'Asha');
  assert.match(R.readCandidate({ stage: 'Joined (TRP)' }, { current: { stage: 'Offer' } }).error, /Final Round & Offers/);
  assert.match(R.readCandidate({ stage: 'Offer' }, { current: { stage: 'Joined (TRP)' } }).error, /has joined/);
  assert.equal(R.readCandidate({ stage: 'Hold' }, { current: { stage: 'Round 1 (HR)' } }).value.stage, 'Hold');
});

test('the pipeline arrows move one main stage at a time', () => {
  assert.equal(R.movedStage('New', 1).stage, 'Contacted');
  assert.equal(R.movedStage('Contacted', -1).stage, 'New');
  assert.match(R.movedStage('New', -1).error, /first stage/);
  assert.match(R.movedStage('Offer', 1).error, /Final Round & Offers/);
  assert.match(R.movedStage('Hold', 1).error, /not on the pipeline/);
});

test('a call moves the candidate as in the sample', () => {
  assert.equal(R.stageAfterCall('New', 'Connected: interested'), 'Interested');
  assert.equal(R.stageAfterCall('Contacted', 'Connected: interested'), 'Interested');
  assert.equal(R.stageAfterCall('Round 1 (HR)', 'Connected: interested'), 'Round 1 (HR)');
  assert.equal(R.stageAfterCall('Offer', 'Not interested'), 'Dropped');
  assert.equal(R.stageAfterCall('New', 'No answer'), 'Contacted');
  assert.equal(R.stageAfterCall('Joined (TRP)', 'Not interested'), 'Joined (TRP)');
});

test('call form: outcome, dates, and no follow-up after "Not interested"', () => {
  assert.match(R.readCall({}, TODAY).error, /outcome/);
  assert.equal(R.readCall({ outcome: 'No answer' }, TODAY).value.date, TODAY);
  assert.match(R.readCall({ outcome: 'No answer', date: '2026-12-10' }, TODAY).error, /future/);
  assert.match(R.readCall({ outcome: 'No answer', nextFollowUp: '2026-12-01' }, TODAY).error, /before the call/);
  assert.equal(R.readCall({ outcome: 'Not interested', nextFollowUp: '2026-12-12' }, TODAY).value.nextFollowUp, '');
});

test('pre-interview form fills the candidate and moves early stages', () => {
  const { answers, fill } = R.readPreForm({ cur: 'ABC Clinic', yrs: '2.5', cc: '18000', ec: '22000', np: '30', shift: 'Yes' });
  assert.equal(answers.length, 6);
  assert.deepEqual(fill, { experienceYears: 2.5, currentSalary: 18000, expectedSalary: 22000, noticeDays: 30 });
  assert.match(R.readPreForm({ cc: 'lots' }).error, /Current salary/);
  assert.match(R.readPreForm({ shift: 'Maybe' }).error, /options/);
  assert.equal(R.stageAfterPreForm('Interested'), 'Pre-form done');
  assert.equal(R.stageAfterPreForm('Round 1 (HR)'), 'Round 1 (HR)');
  assert.equal(R.PRE_FIELDS.length, 15);
});

test('follow-ups are due for open candidates only', () => {
  assert.equal(R.isFollowUpDue({ nextFollowUp: '2026-12-08', stage: 'New' }, TODAY), true);
  assert.equal(R.isFollowUpDue({ nextFollowUp: TODAY, stage: 'Offer' }, TODAY), true);
  assert.equal(R.isFollowUpDue({ nextFollowUp: '2026-12-10', stage: 'New' }, TODAY), false);
  assert.equal(R.isFollowUpDue({ nextFollowUp: '2026-12-08', stage: 'Hold' }, TODAY), false);
  assert.equal(R.isFollowUpDue({ nextFollowUp: '2026-12-08', stage: 'Dropped' }, TODAY), false);
});

test('journey counts', () => {
  const requests = [
    { _id: 'r1', status: 'Open', positions: 3, filled: 1, role: 'Sales' },
    { _id: 'r2', status: 'Approved', positions: 1, role: 'Reception' },
    { _id: 'r3', status: 'Planned', positions: 2, role: 'HR' },
    { _id: 'r4', status: 'Filled', positions: 1, role: 'Doctor' },
  ];
  const posts = [{ _id: 'p1', request: 'r1', status: 'Live' }, { _id: 'p2', request: 'r2', status: 'Paused' }];
  const candidates = [
    { stage: 'New', nextFollowUp: '2026-12-08' }, { stage: 'Offer' }, { stage: 'Hold', nextFollowUp: '2026-12-01' },
    { stage: 'Joined (TRP)' }, { stage: 'Rejected' },
  ];
  assert.deepEqual(R.journeyOf({ requests, posts, candidates, today: TODAY }), { openPositions: 3, toApprove: 1, livePosts: 1, notPosted: 1, activeCandidates: 2, followUpsDue: 1 });
});

test('request pipeline and channel performance', () => {
  const posts = [{ _id: 'p1', request: 'r1', status: 'Live', channel: 'Naukri', cost: 3000 }, { _id: 'p2', channel: 'Referral', cost: 0 }];
  const candidates = [
    { request: 'r1', post: 'p1', source: 'Naukri', stage: 'Round 1 (HR)' },
    { request: 'r1', post: 'p1', source: 'Naukri', stage: 'Joined (TRP)' },
    { request: 'r1', source: 'Naukri', stage: 'New' },
    { source: 'Walk-in', stage: 'Offer' },
  ];
  assert.deepEqual(R.requestPipeline({ _id: 'r1' }, posts, candidates), { posts: 1, livePosts: 1, applicants: 3, interviewing: 1, offers: 0, joined: 1 });
  const naukri = R.channelPerformance(posts, candidates).find((row) => row.channel === 'Naukri');
  assert.deepEqual(naukri, { channel: 'Naukri', posts: 1, cost: 3000, candidates: 3, interviewed: 2, joined: 1, costPerCandidate: 1000, costPerHire: 3000 });
  const channels = R.channelPerformance(posts, candidates).map((row) => row.channel);
  assert.ok(channels.includes('Walk-in') && channels.includes('Referral') && !channels.includes('Indeed'));
});

test('replacements are suggested once per open exit without a live request', () => {
  const exits = [{ name: 'Ravi', role: 'Sales Counsellor', roleFamily: 'counsellor' }, { name: 'Meena', role: 'Receptionist', roleFamily: 'reception' }];
  const requests = [{ role: 'receptionist', status: 'Open' }];
  const suggestions = R.replacementSuggestions(exits, requests);
  assert.equal(suggestions.length, 1);
  assert.equal(suggestions[0].department, 'Sales');
  assert.match(suggestions[0].reason, /Replacement for Ravi/);
});

test('job post text uses the office hours and Wednesday off', () => {
  const text = R.jobPostText(R.DEFAULT_JDS[0], { shiftStart: '10:00', shiftEnd: '19:00', weeklyOff: 3, trpDays: 2 });
  assert.match(text, /^We are hiring: Sales Counsellor/);
  assert.match(text, /VS Plaza, Sector 27/);
  assert.match(text, /10 AM to 7 PM, six days a week \(Wednesday off\)/);
  assert.match(text, /- Call new leads within 5 minutes/);
  assert.match(text, /2-day Training and Review Period/);
  assert.equal(R.DEFAULT_JDS.length, 8);
  assert.equal(R.clockText('09:30'), '9:30 AM');
});

// ---------- Channel performance in detail ----------
const { channelReport, reachedOf, bucketKey } = require('./channelReport');

test('channel report: how far a candidate got comes from the history, not only the present stage', () => {
  assert.equal(reachedOf({ stage: 'Rejected', stageHistory: [{ from: 'New', to: 'Round 1 (HR)' }, { from: 'Round 1 (HR)', to: 'Rejected' }] }), 4);
  assert.equal(reachedOf({ stage: 'Hold', holdFrom: 'Offer' }), 7);
  assert.equal(reachedOf({ stage: 'Dropped' }), 0);
  assert.equal(bucketKey('2026-12-10', 'week'), '2026-12-07'); // a Thursday: its week starts on Monday
  assert.equal(bucketKey('2026-12-10', 'month'), '2026-12');
});

test('channel report: cost, percentages, funnel, timeline and why candidates were lost', () => {
  const at = (day) => new Date(`${day}T06:00:00Z`);
  const posts = [{ channel: 'Naukri', postedOn: '2026-12-01', cost: 3000 }, { channel: 'Indeed', postedOn: '2026-12-08', cost: 1000 }, { channel: 'Naukri', postedOn: '2026-10-01', cost: 9000 }];
  const ads = [{ start: '2026-12-02', spend: 2000 }];
  const candidates = [
    { source: 'Naukri', stage: 'Joined (TRP)', createdAt: at('2026-12-02'), stageHistory: [{ from: 'New', to: 'Round 1 (HR)', at: at('2026-12-03') }, { from: 'Round 1 (HR)', to: 'Offer', at: at('2026-12-05') }, { from: 'Offer', to: 'Joined (TRP)', at: at('2026-12-09') }] },
    { source: 'Naukri', stage: 'Rejected', closedReason: 'Did not clear the interview', createdAt: at('2026-12-02'), stageHistory: [{ from: 'New', to: 'Round 1 (HR)', at: at('2026-12-04') }, { from: 'Round 1 (HR)', to: 'Rejected', at: at('2026-12-04') }] },
    { source: 'Naukri', stage: 'Dropped', closedReason: 'Declined the offer', createdAt: at('2026-12-03'), stageHistory: [{ from: 'New', to: 'Offer', at: at('2026-12-08') }, { from: 'Offer', to: 'Dropped', at: at('2026-12-10') }] },
    { source: 'Naukri', stage: 'New', createdAt: at('2026-12-09'), stageHistory: [] },
    { source: 'Meta hiring ad', stage: 'Contacted', createdAt: at('2026-12-04'), stageHistory: [] },
    { source: 'Naukri', stage: 'Joined (TRP)', createdAt: at('2026-10-05'), stageHistory: [] }, // before the period
  ];
  const r = channelReport({ posts, ads, candidates, from: '2026-12-01', to: '2026-12-14', group: 'week', today: '2026-12-15' });
  const naukri = r.channels.find((c) => c.channel === 'Naukri');
  assert.deepEqual([naukri.posts, naukri.cost, naukri.candidates, naukri.interviewed, naukri.selected, naukri.joined, naukri.rejected, naukri.dropped, naukri.active], [1, 3000, 4, 3, 2, 1, 1, 1, 1]);
  assert.deepEqual([naukri.share, naukri.costShare, naukri.interviewedPct, naukri.selectedPct, naukri.joinedPct], [80, 50, 75, 50, 25]);
  assert.deepEqual([naukri.costPerCandidate, naukri.costPerInterview, naukri.costPerHire], [750, 1000, 3000]);
  const meta = r.channels.find((c) => c.channel === 'Meta hiring ad');
  assert.deepEqual([meta.posts, meta.cost, meta.adSpend, meta.candidates, meta.joinedPct, meta.costPerHire], [0, 2000, 2000, 1, 0, null]);
  const indeed = r.channels.find((c) => c.channel === 'Indeed');
  assert.deepEqual([indeed.cost, indeed.candidates, indeed.joinedPct], [1000, 0, null]);
  assert.deepEqual([r.totals.cost, r.totals.candidates, r.totals.joined, r.totals.joinedPct, r.totals.costPerHire], [6000, 5, 1, 20, 6000]);
  assert.deepEqual(r.funnel.map((s) => `${s.key}:${s.count}:${s.ofAll}:${s.ofPrevious}`), ['candidates:5:100:null', 'screened:3:60:60', 'interviewed:3:60:100', 'selected:2:40:67', 'joined:1:20:50']);
  assert.deepEqual(r.timeline.map((b) => `${b.key} ${b.spend} ${b.posts} ${b.came} ${b.interviewed} ${b.selected} ${b.joined}`), ['2026-11-30 5000 1 4 2 1 0', '2026-12-07 1000 1 1 1 1 1', '2026-12-14 0 0 0 0 0 0']);
  assert.deepEqual(r.lost.map((l) => `${l.kind}|${l.reason}|${l.count}|${l.pct}`).sort(), ['Candidate backed out|Declined the offer|1|50', 'Rejected by us|Did not clear the interview|1|50']);
  // All time, by day: too many days, so it is shown by week or month; nothing asked is lost.
  const all = channelReport({ posts, ads, candidates, group: 'day', today: '2026-12-15' });
  assert.equal(all.period.from, '2026-10-01');
  assert.equal(all.period.group, 'week');
  assert.equal(all.totals.cost, 15000);
  assert.equal(all.totals.candidates, 6);
  assert.equal(all.timeline.reduce((sum, b) => sum + b.spend, 0), 15000);
  const none = channelReport({ today: '2026-12-15', from: '2026-12-01', group: 'month' });
  assert.deepEqual([none.channels.length, none.totals.joinedPct, none.timeline.length, none.lost.length], [0, null, 1, 0]);
});

test('channel report: marked joined but did not come counts up to the offer, not as joined', () => {
  assert.equal(reachedOf({ stage: 'Dropped', stageHistory: [{ from: 'Offer', to: 'Joined (TRP)' }, { from: 'Joined (TRP)', to: 'Dropped' }] }), 7);
  assert.equal(reachedOf({ stage: 'Joined (TRP)', stageHistory: [] }), 8);
});

test('a JD PDF is downloaded with its own name, made safe, always ending in .pdf', () => {
  assert.equal(R.pdfFileName('Sales Counsellor JD.pdf'), 'Sales Counsellor JD.pdf');
  assert.equal(R.pdfFileName('Sales JD.PDF'), 'Sales JD.pdf');
  assert.equal(R.pdfFileName('..\\..\\secret/JD: final?.pdf'), 'secret JD final.pdf');
  assert.equal(R.pdfFileName('', 'Receptionist'), 'Receptionist.pdf');
  assert.equal(R.pdfFileName('.pdf', ''), 'Job description.pdf');
  assert.equal(R.pdfFileName('सेल्स काउंसलर.pdf'), 'सेल्स काउंसलर.pdf');
  assert.ok(R.pdfFileName(`${'a'.repeat(400)}.pdf`).length <= 114);
});
