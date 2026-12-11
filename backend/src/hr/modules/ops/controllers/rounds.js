const mongoose = require('mongoose');
const { asyncHandler } = require('../../../../middleware/errorHandler');
const { logActivity } = require('../../../services/activity');
const { loadSettings, workingPeople, ensureProfile } = require('../../../services/people');
const { isHrAdminLevel } = require('../../../utils/access');
const input = require('../../../utils/input');
const { today: todayOf, addDays } = require('../../../utils/dates');
const { ROUND_AREAS } = require('../library');
const { HrRound, HrRoundIssue, HrPing, HrDoctorAudit } = require('../models/rounds');
const S = require('../service');
const R = require('../rules');

const fail = (res, status, message) => res.status(status).json({ success: false, message });
const isAdmin = (req) => isHrAdminLevel(req.hr.level);
// Rounds and surprise checks are the HR team's work (HR and HR Admin logins); the Super Admin audits.
const isHrLogin = (req) => Boolean(S.levelOfRole(req.user.role));
const DEFAULT_QUESTION = 'What are you doing right now and what is the next thing you will do?';
const issueView = (i, day) => ({
  id: String(i._id), day: i.day, time: i.time, area: i.area, what: i.what, responsibleName: i.responsibleName, fixBy: i.fixBy, status: i.status,
  rechecks: (i.rechecks || []).length, lastRecheck: (i.rechecks || []).slice(-1)[0] || null, closedAt: i.closedAt, byName: i.byName,
  overdue: i.status === 'Open' && (i.day < day || (i.fixBy && R.minutesOf(i.fixBy) < R.minutesNow())),
});

// @route GET /api/hr/ops/rounds/today   The floor-rounds page: today's slots, rounds, checks, issues and who to ask.
const today = asyncHandler(async (req, res) => {
  const settings = await loadSettings();
  const config = await S.loadConfig();
  const day = todayOf();
  const nowMin = R.minutesNow();
  const working = R.isWorkingDay(day, settings);
  const [roundsToday, openRound, minutesWeek, pingDocs, openIssues] = await Promise.all([
    HrRound.find({ day, status: 'saved' }).sort({ savedAt: -1 }).lean(),
    HrRound.findOne({ day, status: 'open', by: req.user._id }).lean(),
    S.roundMinutesByDay(R.mondayOf(day), day),
    HrPing.find({ day }).lean(),
    HrRoundIssue.find({ status: 'Open' }).sort({ day: -1, createdAt: -1 }).lean(),
  ]);
  const todayRounds = working ? S.roundsOfDay(day, settings, minutesWeek[day], nowMin) : null;
  let weekDone = 0; let weekMissed = 0;
  for (const d of R.daysIn(R.mondayOf(day), day).filter((x) => R.isWorkingDay(x, settings))) {
    const r = S.roundsOfDay(d, settings, minutesWeek[d], d === day ? nowMin : null);
    weekDone += r.done; weekMissed += r.missed;
  }
  const answered = Object.fromEntries(pingDocs.map((p) => [p.slot, p.answeredMinute]));
  const pings = S.pingsOfDay(day, settings, config.secret, answered, nowMin);
  const seeTimes = isAdmin(req); // the Super Admin and the HR Admin
  // The HR role never sees the times of checks still to come.
  const pingView = pings.map((p) => (seeTimes || p.state !== 'later' ? p : { slot: p.slot, state: 'later' }));
  const active = pings.find((p) => p.state === 'active') || null;

  // Ask staff live: the working people not asked for the longest.
  const people = await workingPeople(settings);
  const lastAsked = await HrRound.aggregate([{ $match: { status: 'saved' } }, { $unwind: '$checks' }, { $group: { _id: '$checks.person', last: { $max: '$day' } } }]);
  const askedOn = new Map(lastAsked.map((a) => [String(a._id), a.last]));
  const askNext = people.map((p) => ({ id: p.id, name: p.name, department: p.department, last: (p.profileId && askedOn.get(p.profileId)) || '' }))
    .sort((a, b) => (a.last || '').localeCompare(b.last || '') || a.name.localeCompare(b.name)).slice(0, 4);

  const due = todayRounds?.slots.find((s) => s.state === 'due') || null;
  const next = todayRounds?.slots.find((s) => s.state === 'later') || null;
  res.json({
    success: true, day, now: R.clockText(nowMin), working, areas: ROUND_AREAS, defaultQuestion: DEFAULT_QUESTION,
    rounds: todayRounds ? { slots: todayRounds.slots, done: todayRounds.done, missed: todayRounds.missed, total: todayRounds.total, target: todayRounds.target, due, next } : null,
    weekPercent: weekDone + weekMissed ? Math.round((weekDone / (weekDone + weekMissed)) * 100) : null,
    roundsToday: roundsToday.map((r) => ({ id: String(r._id), time: R.clockText(r.savedMinute), minutes: r.minutes, byName: r.byName, issues: r.areas.filter((a) => a.status === 'issue').length, checks: r.checks.map((c) => ({ personName: c.personName, match: c.match })) })),
    openRound: openRound ? { id: String(openRound._id), startedAt: openRound.startedAt, minutes: Math.floor((Date.now() - new Date(openRound.startedAt).getTime()) / 60000) } : null,
    pings: pingView, activePing: active ? { slot: active.slot, closesAt: R.clockText(active.minute + R.PING_ANSWER_MINUTES), minutesLeft: active.minute + R.PING_ANSWER_MINUTES - nowMin } : null,
    pingsAnswered: pings.filter((p) => p.state === 'answered').length, pingsMissed: pings.filter((p) => p.state === 'missed').length, pingsTotal: pings.length,
    openIssues: openIssues.length, openIssuesEarlier: openIssues.filter((i) => i.day < day).length,
    askNext,
    can: { round: isHrLogin(req), answer: isHrLogin(req), audit: isAdmin(req), verdict: isAdmin(req), seeTimes },
  });
});

// @route POST /api/hr/ops/rounds/start   Starts a round now (server time). One open round per person.
const start = asyncHandler(async (req, res) => {
  if (!isHrLogin(req)) return fail(res, 403, 'Floor rounds are done by the HR team');
  const day = todayOf();
  const open = await HrRound.findOne({ day, status: 'open', by: req.user._id });
  if (open) return res.json({ success: true, id: String(open._id), startedAt: open.startedAt });
  const round = await HrRound.create({ day, by: req.user._id, byName: req.user.name, startedAt: new Date() });
  logActivity(req, { area: 'rounds', action: 'Round started', text: `Floor round started at ${R.clockText(R.minutesNow())}`, refType: 'round', refId: round._id });
  res.status(201).json({ success: true, id: String(round._id), startedAt: round.startedAt });
});

const ownOpenRound = async (req) => {
  if (!mongoose.isValidObjectId(req.params.id)) return null;
  return HrRound.findOne({ _id: req.params.id, by: req.user._id, status: 'open' });
};

// @route POST /api/hr/ops/rounds/:id/cancel
const cancel = asyncHandler(async (req, res) => {
  const round = await ownOpenRound(req);
  if (!round) return fail(res, 404, 'No open round of yours was found');
  round.status = 'cancelled';
  await round.save();
  logActivity(req, { area: 'rounds', action: 'Round cancelled', text: 'Floor round cancelled', refType: 'round', refId: round._id });
  res.json({ success: true });
});

// Reads the round form. Returns { areas, issues, checks } or { error }.
const readRound = async (body, req) => {
  const sent = Array.isArray(body?.areas) ? body.areas : [];
  const areas = []; const issues = [];
  for (const area of ROUND_AREAS) {
    const row = sent.find((a) => a?.area === area);
    if (!row || !['ok', 'issue'].includes(row.status)) return { error: 'Mark every area as OK or Issue.' };
    areas.push({ area, status: row.status });
    if (row.status === 'issue') {
      const what = input.text(row.what, 500);
      const fixBy = input.time(row.fixBy);
      if (what.length < 8 || !row.responsible || !fixBy) return { error: 'For every issue write what is wrong, who is responsible and the fix time.' };
      const profile = await ensureProfile(row.responsible, req);
      if (!profile) return { error: `The person responsible for "${area}" was not found` };
      issues.push({ area, what, fixBy, responsible: profile._id, responsibleName: profile.name || '' });
    }
  }
  const checks = [];
  for (const row of Array.isArray(body?.checks) ? body.checks : []) {
    const answer = input.text(row?.answer, 500);
    if (!row?.person || answer.length < 10 || !['yes', 'partly', 'no'].includes(row?.match)) continue;
    const profile = await ensureProfile(row.person, req);
    if (!profile) continue;
    checks.push({ person: profile._id, personName: profile.name || '', question: input.text(row.question, 300) || DEFAULT_QUESTION, answer, match: row.match });
  }
  if (!checks.length) return { error: 'Ask at least one employee live. Write their name, what they answered (10+ characters) and whether it matched what you saw.' };
  return { areas, issues, checks };
};

// @route POST /api/hr/ops/rounds/:id/save   { areas: [{ area, status, what, responsible, fixBy }], checks: [...] }
const save = asyncHandler(async (req, res) => {
  const round = await ownOpenRound(req);
  if (!round) return fail(res, 404, 'No open round of yours was found. Start a round first.');
  const minutes = Math.floor((Date.now() - round.startedAt.getTime()) / 60000);
  if (minutes < R.MIN_ROUND_MINUTES) {
    const left = R.MIN_ROUND_MINUTES - minutes;
    return fail(res, 400, `A real round takes time. You can save this round after ${left} more minute${left === 1 ? '' : 's'}.`);
  }
  const read = await readRound(req.body, req);
  if (read.error) return fail(res, 400, read.error);
  const savedMinute = R.minutesNow();
  // Names of people with a login come from the login (the HR record keeps a copy).
  const people = await workingPeople();
  const nameOf = (profileId, fallback) => people.find((p) => p.profileId === String(profileId))?.name || fallback;
  round.set({ status: 'saved', savedAt: new Date(), savedMinute, minutes, areas: read.areas, checks: read.checks.map((c) => ({ ...c, personName: nameOf(c.person, c.personName) })) });
  await round.save();
  if (read.issues.length) {
    await HrRoundIssue.insertMany(read.issues.map((i) => ({ ...i, responsibleName: nameOf(i.responsible, i.responsibleName), day: round.day, time: R.clockText(savedMinute), round: round._id, byName: req.user.name })));
  }
  logActivity(req, { area: 'rounds', action: 'Round saved', text: `Floor round saved at ${R.clockText(savedMinute)} (${minutes} min, ${read.issues.length} issue${read.issues.length === 1 ? '' : 's'})`, refType: 'round', refId: round._id });
  res.json({ success: true, time: R.clockText(savedMinute) });
});

// @route GET /api/hr/ops/rounds/issues   Open issues, recently closed ones and what keeps repeating.
const issues = asyncHandler(async (req, res) => {
  const day = todayOf();
  const since = addDays(day, -30);
  const [open, closed, recent] = await Promise.all([
    HrRoundIssue.find({ status: 'Open' }).sort({ day: -1, createdAt: -1 }).lean(),
    HrRoundIssue.find({ status: 'Closed', day: { $gte: since } }).sort({ closedAt: -1 }).limit(30).lean(),
    HrRoundIssue.find({ day: { $gte: since } }).select('area responsibleName').lean(),
  ]);
  const count = (key) => { const m = new Map(); recent.forEach((i) => { if (i[key]) m.set(i[key], (m.get(i[key]) || 0) + 1); }); return [...m.entries()].filter(([, n]) => n >= 3).map(([name, n]) => ({ name, count: n })); };
  res.json({ success: true, open: open.map((i) => issueView(i, day)), closed: closed.map((i) => issueView(i, day)), repeats: { areas: count('area'), people: count('responsibleName') } });
});

// @route POST /api/hr/ops/rounds/issues/:id/recheck   { note, result: fixed | not_fixed, newFixBy }
const recheck = asyncHandler(async (req, res) => {
  if (!isHrLogin(req) && !isAdmin(req)) return fail(res, 403, 'Rechecks are done by the HR team');
  const issue = mongoose.isValidObjectId(req.params.id) ? await HrRoundIssue.findById(req.params.id) : null;
  if (!issue) return fail(res, 404, 'Issue not found');
  if (issue.status === 'Closed') return fail(res, 400, 'This issue is already closed');
  const note = input.text(req.body?.note, 500);
  if (note.length < 10) return fail(res, 400, 'Write what you saw when you rechecked in person (at least 10 characters)');
  const result = req.body?.result;
  if (!['fixed', 'not_fixed'].includes(result)) return fail(res, 400, 'Choose the result: fixed, or not fixed');
  let newFixBy = '';
  if (result === 'not_fixed') { newFixBy = input.time(req.body?.newFixBy); if (!newFixBy) return fail(res, 400, 'Give the new fix time'); }
  issue.rechecks.push({ at: new Date(), byName: req.user.name, note, result, newFixBy });
  if (result === 'fixed') Object.assign(issue, { status: 'Closed', closedAt: new Date() }); else issue.fixBy = newFixBy;
  await issue.save();
  logActivity(req, { area: 'rounds', action: result === 'fixed' ? 'Issue closed' : 'Issue rechecked', text: `${issue.area}: ${result === 'fixed' ? 'fixed' : `not fixed, new time ${newFixBy}`}`, refType: 'issue', refId: issue._id });
  res.json({ success: true });
});

// @route GET /api/hr/ops/pings   Answers (last 30) and the doctor's own audits (last 20).
const pings = asyncHandler(async (req, res) => {
  const [answers, audits] = await Promise.all([HrPing.find({}).sort({ answeredAt: -1 }).limit(30).lean(), HrDoctorAudit.find({}).sort({ at: -1 }).limit(20).lean()]);
  res.json({
    success: true,
    answers: answers.map((p) => ({ id: String(p._id), day: p.day, time: p.time, answeredAt: R.clockText(p.answeredMinute ?? 0), area: p.area, personName: p.personName, doing: p.doing, byName: p.byName, verdict: p.verdict, verdictByName: p.verdictByName })),
    audits: audits.map((a) => ({ id: String(a._id), day: a.day, time: a.time, area: a.area, personName: a.personName, finding: a.finding, problem: a.problem, hrSaid: a.hrSaid, mismatch: a.mismatch, byName: a.byName })),
  });
});

// @route POST /api/hr/ops/pings/:slot/answer   { area, person, doing }   While the check is open (10 minutes).
const answer = asyncHandler(async (req, res) => {
  if (!isHrLogin(req)) return fail(res, 403, 'Surprise checks are answered by the HR team');
  const slot = Number(req.params.slot);
  if (![0, 1, 2, 3].includes(slot)) return fail(res, 404, 'Check not found');
  const settings = await loadSettings();
  const config = await S.loadConfig();
  const day = todayOf();
  const nowMin = R.minutesNow();
  const check = S.pingsOfDay(day, settings, config.secret, {}, nowMin)[slot];
  if (!check) return fail(res, 400, 'There are no surprise checks today');
  if (check.state === 'later') return fail(res, 400, 'This check has not started yet');
  if (check.state === 'missed') return fail(res, 400, 'This check has closed and is marked as missed.');
  const area = ROUND_AREAS.includes(req.body?.area) ? req.body.area : '';
  if (!area) return fail(res, 400, 'Choose the area you are standing in');
  const doing = input.text(req.body?.doing, 500);
  if (doing.length < 15) return fail(res, 400, 'Write what that person is doing at this moment (at least 15 characters)');
  const profile = req.body?.person ? await ensureProfile(req.body.person, req) : null;
  if (!profile) return fail(res, 400, 'Choose the employee nearest you');
  const people = await workingPeople(settings);
  try {
    await HrPing.create({ day, slot, time: check.time, answeredAt: new Date(), answeredMinute: nowMin, area, person: profile._id, personName: people.find((p) => p.profileId === String(profile._id))?.name || profile.name, doing, by: req.user._id, byName: req.user.name });
  } catch (error) {
    if (error?.code === 11000) return fail(res, 400, 'This check is already answered');
    throw error;
  }
  logActivity(req, { area: 'rounds', action: 'Surprise check answered', text: `Surprise check answered at ${R.clockText(nowMin)}: ${area}`, refType: 'ping' });
  res.status(201).json({ success: true });
});

// @route POST /api/hr/ops/pings/:id/verdict   { verdict: pass | fail }   (HR Admin / Super Admin)
const verdict = asyncHandler(async (req, res) => {
  const ping = mongoose.isValidObjectId(req.params.id) ? await HrPing.findById(req.params.id) : null;
  if (!ping) return fail(res, 404, 'Answer not found');
  if (!['pass', 'fail'].includes(req.body?.verdict)) return fail(res, 400, 'Choose Correct or Wrong');
  if (String(ping.by) === String(req.user._id)) return fail(res, 400, 'You cannot check your own answer');
  Object.assign(ping, { verdict: req.body.verdict, verdictByName: req.user.name });
  await ping.save();
  logActivity(req, { area: 'rounds', action: 'Surprise check marked', text: `Surprise check of ${ping.day} ${ping.time} marked ${req.body.verdict === 'pass' ? 'correct' : 'wrong'}`, refType: 'ping', refId: ping._id });
  res.json({ success: true });
});

// @route POST /api/hr/ops/audits   { area, person?, finding, result: fine | problem }   (HR Admin / Super Admin)
const audit = asyncHandler(async (req, res) => {
  const area = [...ROUND_AREAS, 'An employee (live question)'].includes(req.body?.area) ? req.body.area : '';
  if (!area) return fail(res, 400, 'Choose the area or person checked');
  const finding = input.text(req.body?.finding, 1000);
  if (finding.length < 5) return fail(res, 400, 'Write what you found');
  if (!['fine', 'problem'].includes(req.body?.result)) return fail(res, 400, 'Choose the result: all fine, or problem found');
  const profile = req.body?.person ? await ensureProfile(req.body.person, req) : null;
  const day = todayOf();
  const nowMin = R.minutesNow();
  // What HR's last round today said about this area, and whether it said OK shortly before a problem was found.
  const last = await HrRound.findOne({ day, status: 'saved', 'areas.area': area }).sort({ savedAt: -1 }).lean();
  const said = last ? last.areas.find((a) => a.area === area)?.status : '';
  const problem = req.body.result === 'problem';
  const mismatch = problem && said === 'ok' && nowMin - (last?.savedMinute ?? -999) <= 90;
  await HrDoctorAudit.create({ day, time: R.clockText(nowMin), area, person: profile?._id || null, personName: profile?.name || '', finding, problem, hrSaid: last ? `${said === 'ok' ? 'OK' : 'Issue'} at ${R.clockText(last.savedMinute)}` : 'no round logged', mismatch, byName: req.user.name });
  logActivity(req, { area: 'rounds', action: 'Surprise audit', text: `Surprise audit: ${area}, ${problem ? 'problem found' : 'all fine'}${mismatch ? ' (HR had reported OK)' : ''}`, refType: 'audit' });
  res.status(201).json({ success: true, mismatch });
});

module.exports = { today, start, cancel, save, issues, recheck, pings, answer, verdict, audit };
