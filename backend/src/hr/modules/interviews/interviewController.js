const mongoose = require('mongoose');
const { asyncHandler } = require('../../../middleware/errorHandler');
const HrCandidate = require('../../models/HrCandidate');
const HrOffer = require('../../models/HrOffer');
const HrQuestion = require('./models/HrQuestion');
const HrInterview = require('./models/HrInterview');
const HrScorecard = require('./models/HrScorecard');
const { INTERVIEW_STATUSES, INTERVIEW_MODES } = require('./models/HrInterview');
const { applyStage } = require('../../services/candidateStage');
const { INTERVIEW_ROUNDS, CLOSED_STAGES, ROLE_FAMILIES, ROLE_FAMILY_KEYS, roleFamilyOf } = require('../../constants');
const { loadSettings } = require('../../services/people');
const { logActivity } = require('../../services/activity');
const { isHrAdminLevel } = require('../../utils/access');
const input = require('../../utils/input');
const { today, addDays } = require('../../utils/dates');
const { rulesOf, scoreInterview, stageAfter, carriedAnswers, candidateTotal, roundForStage } = require('./scoring');
const { BANKS, BANK_TITLES, COMMON_BANKS, ensureKits, loadBanks, kitFrom, questionIndex } = require('./kits');

const fail = (res, status, message) => res.status(status).json({ success: false, message });
const validId = (id) => mongoose.isValidObjectId(id);
const nowClock = () => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
const familyName = (key) => roleFamilyOf(key).name;
const ACTIVE_FILTER = { stage: { $nin: CLOSED_STAGES } };

// ---------- shapes sent to the pages ----------
const viewCandidate = (c) => ({
  id: String(c._id), name: c.name, phone: c.phone || '', email: c.email || '', role: c.role || '', roleFamily: c.roleFamily || 'other',
  roleFamilyName: familyName(c.roleFamily), stage: c.stage, source: c.source || '', experienceYears: c.experienceYears || 0,
  currentSalary: c.currentSalary || 0, expectedSalary: c.expectedSalary || 0, noticeDays: c.noticeDays || 0, location: c.location || '',
});
const viewInterview = (iv, today_ = today()) => ({
  id: String(iv._id), candidateId: String(iv.candidate), candidateName: iv.candidateName, round: iv.round,
  interviewerId: iv.interviewerId || '', interviewerName: iv.interviewerName || '', date: iv.date, time: iv.time || '', mode: iv.mode,
  status: iv.status, note: iv.note || '', scorecardId: iv.scorecard ? String(iv.scorecard) : '',
  isToday: iv.date === today_, notMarked: iv.status === 'Scheduled' && iv.date < today_,
});
const viewScorecard = (card, { withAnswers = false } = {}) => ({
  id: String(card._id), candidateId: String(card.candidate), candidateName: card.candidateName, interviewId: card.interview ? String(card.interview) : '',
  round: card.round, roleFamily: card.roleFamily, pct: card.pct, commonPct: card.commonPct, rolePct: card.rolePct, rated: card.rated,
  decision: card.decision || null, criticalLow: card.criticalLow || [], mustPending: card.mustPending || [], notes: card.notes || '',
  applied: Boolean(card.applied), stageBefore: card.stageBefore || '', stageAfter: card.stageAfter || '',
  interviewerName: card.interviewerName || '', byName: card.byName || '', date: card.date || '', at: card.createdAt,
  ...(withAnswers ? { answers: (card.answers || []).map((a) => ({ qid: a.qid, rating: a.rating, note: a.note || '' })) } : {}),
});

// ---------- rules shown on the pages ----------
const rulesView = (settings) => rulesOf(settings);
const canEditKits = (req) => isHrAdminLevel(req.hr?.level);

// A candidate's total across rounds, and what it is made of.
const totalFor = (candidate, cards, banks, settings) => candidateTotal({ kit: kitFrom(banks, candidate.roleFamily), scorecards: cards, settings });

// ---------- reading the forms ----------
const readSchedule = (body = {}, { partial = false } = {}) => {
  const value = {};
  const problems = [];
  const sent = (key) => body[key] !== undefined;
  if (!partial || sent('round')) {
    if (!INTERVIEW_ROUNDS.includes(body.round)) problems.push('Choose the round');
    else value.round = body.round;
  }
  if (!partial || sent('date')) {
    const date = input.day(body.date);
    if (!date) problems.push('Choose the interview date');
    else value.date = date;
  }
  if (!partial || sent('time')) {
    const time = input.time(body.time);
    if (time === undefined) problems.push('Enter a valid time');
    else value.time = time;
  }
  if (!partial || sent('mode')) {
    const mode = body.mode || 'In person';
    if (!INTERVIEW_MODES.includes(mode)) problems.push('Choose the mode: in person, phone or video');
    else value.mode = mode;
  }
  if (!partial || sent('interviewerName') || sent('interviewerId')) {
    value.interviewerName = input.text(body.interviewerName, 100);
    value.interviewerId = validId(body.interviewerId) ? String(body.interviewerId) : '';
    if (!value.interviewerName) problems.push('Enter who takes the interview');
  }
  if (sent('note')) value.note = input.text(body.note, 500);
  if (sent('status')) {
    if (!INTERVIEW_STATUSES.includes(body.status)) problems.push('Choose the status');
    else value.status = body.status;
  }
  return problems.length ? { error: problems[0] } : { value };
};

const findCandidate = async (id) => (validId(id) ? HrCandidate.findById(id) : null);

// ---------- Interviews page ----------
// @route GET /api/hr/interviews/overview   Everything the Interviews page shows (every tab).
const overview = asyncHandler(async (req, res) => {
  const [settings, banks, candidates, interviews, cards] = await Promise.all([
    loadSettings(), loadBanks(),
    HrCandidate.find({}).select('name phone email role roleFamily stage source experienceYears currentSalary expectedSalary noticeDays location').lean(),
    HrInterview.find({}).sort({ date: -1, time: -1 }).limit(1000).lean(),
    HrScorecard.find({}).sort({ createdAt: 1 }).lean(),
  ]);
  const t = today();
  const byCandidate = new Map();
  cards.forEach((card) => { const key = String(card.candidate); if (!byCandidate.has(key)) byCandidate.set(key, []); byCandidate.get(key).push(card); });
  const rankings = candidates.filter((c) => byCandidate.has(String(c._id))).map((c) => {
    const total = totalFor(c, byCandidate.get(String(c._id)), banks, settings);
    return { ...viewCandidate(c), total };
  }).sort((a, b) => (b.total?.pct ?? -1) - (a.total?.pct ?? -1));
  const kitSizes = Object.fromEntries(ROLE_FAMILY_KEYS.map((family) => {
    const kit = kitFrom(banks, family);
    return [family, { common: kit.common.length, role: kit.role.length, mustAsk: [...kit.common, ...kit.role].filter((q) => q.mustAsk).length }];
  }));
  res.json({
    success: true,
    today: t,
    rules: rulesView(settings),
    candidates: candidates.filter((c) => !CLOSED_STAGES.includes(c.stage)).map(viewCandidate).sort((a, b) => a.name.localeCompare(b.name)),
    interviews: interviews.map((iv) => viewInterview(iv, t)),
    scorecards: [...cards].reverse().slice(0, 500).map((card) => viewScorecard(card)),
    rankings,
    kitSizes,
    families: ROLE_FAMILIES.map(({ key, name }) => ({ key, name })),
    rounds: INTERVIEW_ROUNDS, statuses: INTERVIEW_STATUSES, modes: INTERVIEW_MODES,
    canEditKits: canEditKits(req),
  });
});

// @route POST /api/hr/interviews/schedule   { candidate, round, interviewerName, interviewerId, date, time, mode, note }
const scheduleInterview = asyncHandler(async (req, res) => {
  const candidate = await findCandidate(req.body?.candidate);
  if (!candidate) return fail(res, 400, 'Choose the candidate');
  if (CLOSED_STAGES.includes(candidate.stage)) return fail(res, 400, `${candidate.name} is ${candidate.stage}. Interviews are only for active candidates.`);
  const { value, error } = readSchedule(req.body);
  if (error) return fail(res, 400, error);
  if (value.date < today()) return fail(res, 400, 'The interview date cannot be in the past');
  const planned = await HrInterview.findOne({ candidate: candidate._id, round: value.round, status: { $in: OPEN_STATUSES }, scorecard: null }).select('date time').lean();
  if (planned) return fail(res, 400, `${value.round} is already planned for ${candidate.name} on ${plannedText(planned)}. Change that interview (or conduct it now) instead of adding a second one.`);
  const iv = await HrInterview.create({ ...value, candidate: candidate._id, candidateName: candidate.name, status: 'Scheduled', createdByName: req.user.name || '', updatedByName: req.user.name || '' });
  logActivity(req, { area: 'interviews', action: 'Interview scheduled', text: `${value.round} for ${candidate.name} on ${value.date}${value.time ? ` at ${value.time}` : ''} with ${value.interviewerName}`, refType: 'candidate', refId: candidate._id });
  res.status(201).json({ success: true, interview: viewInterview(iv) });
});

// @route PATCH /api/hr/interviews/schedule/:id   (Done comes from saving the scorecard)
const updateInterview = asyncHandler(async (req, res) => {
  const iv = validId(req.params.id) ? await HrInterview.findById(req.params.id) : null;
  if (!iv) return fail(res, 404, 'This interview was not found');
  if (iv.scorecard) return fail(res, 400, 'This interview has its scorecard saved and cannot be changed');
  const { value, error } = readSchedule(req.body, { partial: true });
  if (error) return fail(res, 400, error);
  if (value.status === 'Done') return fail(res, 400, 'An interview is marked Done by saving its scorecard. Use Conduct.');
  if (!Object.keys(value).length) return fail(res, 400, 'Nothing to save');
  const wasNoShow = iv.status === 'No-show';
  iv.set({ ...value, updatedByName: req.user.name || '' });
  await iv.save();
  // A candidate who does not turn up: a call tomorrow the first time, dropped the second time.
  if (value.status === 'No-show' && !wasNoShow) {
    const candidate = await HrCandidate.findById(iv.candidate);
    if (candidate && !CLOSED_STAGES.includes(candidate.stage)) {
      candidate.noShows = (candidate.noShows || 0) + 1;
      if (candidate.noShows >= 2) await applyStage(candidate, 'Dropped', { reason: 'Did not turn up', round: iv.round, note: `No-show ${candidate.noShows} times`, byName: req.user.name || '' });
      else candidate.nextFollowUp = addDays(today(), 1);
      candidate.updatedByName = req.user.name || '';
      await candidate.save();
    }
  }
  logActivity(req, { area: 'interviews', action: 'Interview updated', text: `${iv.round} of ${iv.candidateName}: ${iv.status}, ${iv.date}${iv.time ? ` ${iv.time}` : ''}`, refType: 'candidate', refId: iv.candidate });
  res.json({ success: true, interview: viewInterview(iv) });
});

// ---- one round, one interview ----
// A round that is already on the calendar is held in that same interview, also when the candidate comes before the
// day: the interview takes the real date and time, and its note keeps when it was planned for.
const OPEN_STATUSES = ['Scheduled', 'Rescheduled'];
const plannedText = (iv) => `${iv.date}${iv.time ? ` ${iv.time}` : ''}`;
const heldNow = (iv) => {
  const day = today();
  if (iv.date === day) return false;
  const planned = plannedText(iv);
  iv.note = [iv.note, `Held on ${day}; it was planned for ${planned}`].filter(Boolean).join(' · ').slice(0, 500);
  iv.date = day;
  iv.time = nowClock();
  return true;
};
// A planned interview of a round that was then held in another interview (put on the calendar first, held after) no
// longer waits: it is closed, so the round is counted once. A round planned again AFTER it was held stays.
const closeSuperseded = async (candidateId) => {
  const list = await HrInterview.find({ candidate: candidateId }).select('round status scorecard createdAt date').lean();
  const done = list.filter((iv) => iv.status === 'Done');
  const stale = list.filter((iv) => OPEN_STATUSES.includes(iv.status) && !iv.scorecard && done.some((d) => d.round === iv.round && new Date(d.createdAt) > new Date(iv.createdAt)));
  for (const iv of stale) {
    const held = done.filter((d) => d.round === iv.round).sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];
    await HrInterview.updateOne({ _id: iv._id, status: { $in: OPEN_STATUSES }, scorecard: null }, { $set: { status: 'Cancelled', note: `Closed: this round was held on ${held.date}` } });
  }
  return stale.length;
};

// @route POST /api/hr/interviews/start   { candidate, round, interviewerName, interviewerId }  An interview now, then Conduct.
// If this round is already planned for the candidate, that interview is used (no second one is made).
const startInterview = asyncHandler(async (req, res) => {
  const candidate = await findCandidate(req.body?.candidate);
  if (!candidate) return fail(res, 400, 'Choose the candidate');
  if (CLOSED_STAGES.includes(candidate.stage)) return fail(res, 400, `${candidate.name} is ${candidate.stage}. Interviews are only for active candidates.`);
  const { value, error } = readSchedule({ ...req.body, date: today(), time: nowClock(), mode: req.body?.mode || 'In person' });
  if (error) return fail(res, 400, error);
  const planned = await HrInterview.findOne({ candidate: candidate._id, round: value.round, status: { $in: OPEN_STATUSES }, scorecard: null }).sort({ date: 1, time: 1 });
  if (planned) {
    const was = plannedText(planned);
    const early = heldNow(planned);
    planned.set({ interviewerName: value.interviewerName || planned.interviewerName, interviewerId: value.interviewerId || planned.interviewerId, status: 'Scheduled', updatedByName: req.user.name || '' });
    await planned.save();
    logActivity(req, { area: 'interviews', action: 'Interview started', text: `${value.round} with ${candidate.name} (${planned.interviewerName})${early ? `, planned for ${was}` : ''}`, refType: 'candidate', refId: candidate._id });
    return res.json({ success: true, interview: viewInterview(planned), reused: true, plannedFor: early ? was : '' });
  }
  const iv = await HrInterview.create({ ...value, candidate: candidate._id, candidateName: candidate.name, status: 'Scheduled', note: 'Started from the interview tool', createdByName: req.user.name || '', updatedByName: req.user.name || '' });
  logActivity(req, { area: 'interviews', action: 'Interview started', text: `${value.round} with ${candidate.name} (${value.interviewerName})`, refType: 'candidate', refId: candidate._id });
  res.status(201).json({ success: true, interview: viewInterview(iv) });
});

// ---------- conduct ----------
// @route GET /api/hr/interviews/conduct/:id
const getConduct = asyncHandler(async (req, res) => {
  const iv = validId(req.params.id) ? await HrInterview.findById(req.params.id).lean() : null;
  if (!iv) return fail(res, 404, 'This interview was not found');
  const candidate = await HrCandidate.findById(iv.candidate).lean();
  if (!candidate) return fail(res, 404, 'The candidate of this interview was not found');
  const [settings, banks, cards] = await Promise.all([loadSettings(), loadBanks(), HrScorecard.find({ candidate: candidate._id }).sort({ createdAt: 1 }).lean()]);
  const before = cards.filter((card) => String(card.interview) !== String(iv._id));
  const carried = carriedAnswers(before);
  const own = cards.find((card) => String(card.interview) === String(iv._id));
  res.json({
    success: true,
    interview: viewInterview(iv),
    candidate: { ...viewCandidate(candidate), preForm: (candidate.preForm || []).filter((a) => a.value).map(({ key, label, value }) => ({ key, label, value })) },
    kit: kitFrom(banks, candidate.roleFamily),
    previous: { answers: carried.answers, from: carried.from, rounds: before.length },
    scorecard: own ? viewScorecard(own, { withAnswers: true }) : null,
    rules: rulesView(settings),
    canConduct: ['Scheduled', 'Rescheduled'].includes(iv.status) && !own,
    // Held before (or after) the planned day: it is saved in this same interview, with today's date.
    plannedFor: ['Scheduled', 'Rescheduled'].includes(iv.status) && !own && iv.date !== today() ? plannedText(iv) : '',
  });
});

// Ratings sent by the conduct screen, kept to the questions of the kit.
const readAnswers = (raw, kit) => {
  const ids = new Set([...kit.common, ...kit.role].map((q) => q.id));
  const list = Array.isArray(raw) ? raw : Object.entries(raw || {}).map(([qid, a]) => ({ qid, ...(a || {}) }));
  const answers = [];
  const seen = new Set();
  for (const item of list) {
    const qid = String(item?.qid || '');
    const rating = Number(item?.rating);
    if (!ids.has(qid) || seen.has(qid)) continue;
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      if (item?.rating === undefined || item?.rating === null || item?.rating === '' || item?.rating === 0) continue;
      return { error: 'Every rating must be a whole number from 1 to 5' };
    }
    seen.add(qid);
    answers.push({ qid, rating, note: input.text(item.note, 500) });
  }
  return { answers };
};
const answerMap = (answers) => Object.fromEntries(answers.map((a) => [a.qid, { rating: a.rating, note: a.note }]));

// @route POST /api/hr/interviews/conduct/:id   { answers, notes, apply }
const saveConduct = asyncHandler(async (req, res) => {
  const iv = validId(req.params.id) ? await HrInterview.findById(req.params.id) : null;
  if (!iv) return fail(res, 404, 'This interview was not found');
  if (!['Scheduled', 'Rescheduled'].includes(iv.status) || iv.scorecard) return fail(res, 409, `This interview is ${iv.status} and its scorecard cannot be saved again. Schedule a new interview for another round.`);
  const candidate = await HrCandidate.findById(iv.candidate);
  if (!candidate) return fail(res, 404, 'The candidate of this interview was not found');
  const [settings, banks, before] = await Promise.all([loadSettings(), loadBanks(), HrScorecard.find({ candidate: candidate._id }).sort({ createdAt: 1 }).lean()]);
  const kit = kitFrom(banks, candidate.roleFamily);
  const { answers, error } = readAnswers(req.body?.answers, kit);
  if (error) return fail(res, 400, error);
  if (!answers.length) return fail(res, 400, 'Rate at least one answer before saving');
  const current = answerMap(answers);
  const seen = { ...carriedAnswers(before).answers, ...current };
  const score = scoreInterview({ kit, answers: current, settings, round: iv.round, seen });
  const apply = req.body?.apply === true || req.body?.apply === 'true';
  const target = apply ? stageAfter(score.decision, iv.round) : null;
  if (apply && !target) return fail(res, 400, `${score.decision.reason}. Rate more answers, or use Save only.`);
  const closed = CLOSED_STAGES.includes(candidate.stage);
  if (apply && closed) return fail(res, 400, `${candidate.name} is already ${candidate.stage}. Use Save only.`);

  const card = await HrScorecard.create({
    candidate: candidate._id, candidateName: candidate.name, interview: iv._id, round: iv.round, roleFamily: kit.roleFamily, answers,
    pct: score.pct, commonPct: score.commonPct, rolePct: score.rolePct, rated: score.rated, decision: score.decision,
    criticalLow: score.low, mustPending: score.mustPending, notes: input.longText(req.body?.notes, 2000),
    applied: Boolean(target), stageBefore: candidate.stage, stageAfter: target || candidate.stage,
    interviewerName: iv.interviewerName, date: today(), by: req.user._id, byName: req.user.name || '',
  });
  heldNow(iv);
  iv.set({ status: 'Done', scorecard: card._id, updatedByName: req.user.name || '' });
  await iv.save();
  await closeSuperseded(candidate._id);
  if (target && target !== candidate.stage) {
    // Rejected / on hold after an interview: the round, the score and the decision are kept as the reason.
    const why = target === 'Rejected' ? 'Did not clear the interview' : target === 'Hold' ? 'Second opinion needed' : '';
    await applyStage(candidate, target, { reason: why, round: iv.round, note: `${score.pct ?? '-'}% · ${score.decision.label}`, byName: req.user.name || '' });
    candidate.updatedByName = req.user.name || '';
    await candidate.save();
  }
  logActivity(req, {
    area: 'interviews', action: 'Scorecard saved',
    text: `${iv.round} of ${candidate.name}: ${score.pct ?? '-'}% · ${score.decision.label}${target ? ` → moved to ${target}` : ''}`,
    refType: 'candidate', refId: candidate._id,
  });
  const total = candidateTotal({ kit, scorecards: [...before, card.toObject()], settings });
  res.status(201).json({ success: true, scorecard: viewScorecard(card, { withAnswers: true }), total, candidateStage: candidate.stage });
});

// ---------- scorecards, rankings, reports ----------
// @route GET /api/hr/interviews/scorecards/:id   One scorecard with every answer and its question.
const getScorecard = asyncHandler(async (req, res) => {
  const card = validId(req.params.id) ? await HrScorecard.findById(req.params.id).lean() : null;
  if (!card) return fail(res, 404, 'This scorecard was not found');
  const index = await questionIndex();
  res.json({
    success: true,
    scorecard: viewScorecard(card, { withAnswers: true }),
    questions: Object.fromEntries((card.answers || []).map((a) => [a.qid, index.get(a.qid) || { id: a.qid, text: 'Question removed', competency: '' }])),
  });
});

// The interview report of a candidate, as the sample's "Candidate reports" (text that can be copied, and its parts).
const buildReport = ({ candidate, cards, banks, settings, index }) => {
  const kit = kitFrom(banks, candidate.roleFamily);
  const total = candidateTotal({ kit, scorecards: cards, settings });
  const lines = [
    `INTERVIEW REPORT: ${candidate.name}`,
    `Role: ${candidate.role || familyName(candidate.roleFamily)} (${familyName(candidate.roleFamily)}) · Source: ${candidate.source || '-'} · Experience: ${candidate.experienceYears || 0} years`,
    `Current stage: ${candidate.stage}`,
  ];
  if (total) {
    lines.push(`Total score: ${total.pct ?? '-'}% (common ${total.commonPct ?? '-'}%, position ${total.rolePct ?? '-'}%) across ${total.rounds} round${total.rounds === 1 ? '' : 's'}`);
    lines.push(`Must-ask questions not yet asked: ${total.mustPending.length ? total.mustPending.map((id) => index.get(id)?.competency || id).join(', ') : 'none'}`);
  }
  const rounds = cards.map((card) => {
    const byCompetency = new Map();
    (card.answers || []).forEach((a) => {
      const q = index.get(a.qid);
      const name = q?.competency || 'Other';
      const list = byCompetency.get(name) || [];
      list.push(a.rating);
      byCompetency.set(name, list);
    });
    const competencies = [...byCompetency.entries()].map(([name, list]) => ({ name, pct: Math.round((list.reduce((s, r) => s + r, 0) / list.length / 5) * 100) }));
    const strengths = (card.answers || []).filter((a) => a.rating === 5).map((a) => ({ competency: index.get(a.qid)?.competency || '', question: index.get(a.qid)?.text || '', note: a.note || '' }));
    const concerns = (card.answers || []).filter((a) => a.rating <= 2).map((a) => ({ competency: index.get(a.qid)?.competency || '', question: index.get(a.qid)?.text || '', note: a.note || '', rating: a.rating }));
    lines.push('', `${card.round} · ${card.date} · interviewer ${card.interviewerName || card.byName || '-'}`);
    lines.push(`Score: ${card.pct ?? '-'}% → ${card.decision?.label || '-'} (${card.decision?.reason || ''})`);
    if (competencies.length) lines.push(`By competency: ${competencies.map((c) => `${c.name} ${c.pct}%`).join(', ')}`);
    if (strengths.length) lines.push(`Strengths: ${strengths.map((s) => `${s.competency}${s.note ? ` (${s.note})` : ''}`).join('; ')}`);
    if (concerns.length) lines.push(`Concerns: ${concerns.map((s) => `${s.competency}${s.note ? ` (${s.note})` : ''}`).join('; ')}`);
    if (card.notes) lines.push(`Notes: ${card.notes}`);
    return { ...viewScorecard(card), competencies, strengths, concerns };
  });
  const last = cards[cards.length - 1];
  if (last) lines.push('', `RECOMMENDATION: ${last.decision?.key === 'advance' ? `Advance to ${last.stageAfter && last.applied ? last.stageAfter : last.decision.reason.replace(/^Move to /, '')}` : last.decision?.label || '-'}`);
  return { candidate: viewCandidate(candidate), total, rounds, text: lines.join('\n') };
};

// @route GET /api/hr/interviews/report/:candidateId
const getReport = asyncHandler(async (req, res) => {
  const candidate = await findCandidate(req.params.candidateId);
  if (!candidate) return fail(res, 404, 'This candidate was not found');
  const [settings, banks, cards, index] = await Promise.all([loadSettings(), loadBanks(), HrScorecard.find({ candidate: candidate._id }).sort({ createdAt: 1 }).lean(), questionIndex()]);
  if (!cards.length) return fail(res, 404, 'Run an interview first: this candidate has no scorecard yet');
  res.json({ success: true, report: buildReport({ candidate: candidate.toObject(), cards, banks, settings, index }) });
});

// @route GET /api/hr/interviews/candidate/:id   The interviews, scorecards, total score and offers of one candidate
// (for the candidate's page in Candidates).
const forCandidate = asyncHandler(async (req, res) => {
  const candidate = await findCandidate(req.params.id);
  if (!candidate) return fail(res, 404, 'This candidate was not found');
  // Tidies a round that was planned and then held in a second interview (before one round = one interview).
  await closeSuperseded(candidate._id);
  const [settings, banks, interviews, cards, offers] = await Promise.all([
    loadSettings(), loadBanks(),
    HrInterview.find({ candidate: candidate._id }).sort({ date: -1, time: -1 }).lean(),
    HrScorecard.find({ candidate: candidate._id }).sort({ createdAt: 1 }).lean(),
    HrOffer.find({ candidate: candidate._id }).sort({ createdAt: -1 }).lean(),
  ]);
  const t = today();
  res.json({
    success: true,
    interviews: interviews.map((iv) => viewInterview(iv, t)),
    // `recommendation` and `cPct` / `rPct` are the names the candidate page reads (as in the sample).
    scorecards: [...cards].reverse().map((card) => ({ ...viewScorecard(card), recommendation: card.decision || null })),
    score: (() => { const total = totalFor(candidate, cards, banks, settings); return total ? { ...total, cPct: total.commonPct, rPct: total.rolePct } : null; })(),
    nextRound: roundForStage(candidate.stage),
    offers: offers.map((o) => ({ id: String(o._id), role: o.role, ctc: o.ctc, joiningDate: o.joiningDate, offerDate: o.offerDate, status: o.status, referencesChecked: o.referencesChecked, notes: o.notes || '', employeeId: o.employee ? String(o.employee) : '' })),
    rules: rulesView(settings),
  });
});

// @route GET /api/hr/interviews/scores   Every candidate's total score across rounds: { [candidateId]: pct } (for lists).
const scores = asyncHandler(async (req, res) => {
  const [settings, banks, cards] = await Promise.all([loadSettings(), loadBanks(), HrScorecard.find({}).select('candidate round answers pct decision createdAt').sort({ createdAt: 1 }).lean()]);
  const byCandidate = new Map();
  cards.forEach((card) => { const key = String(card.candidate); if (!byCandidate.has(key)) byCandidate.set(key, []); byCandidate.get(key).push(card); });
  const families = new Map((await HrCandidate.find({ _id: { $in: [...byCandidate.keys()] } }).select('roleFamily').lean()).map((c) => [String(c._id), c]));
  const result = {};
  byCandidate.forEach((list, id) => { const total = totalFor(families.get(id) || { roleFamily: 'other' }, list, banks, settings); if (total) result[id] = total.pct; });
  res.json({ success: true, scores: result, advance: settings.ivAdvance, hold: settings.ivHold });
});

// ---------- interview kits ----------
// @route GET /api/hr/interviews/kits
const getKits = asyncHandler(async (req, res) => {
  const [settings, banks] = await Promise.all([loadSettings(), loadBanks()]);
  res.json({
    success: true, banks,
    titles: { ...BANK_TITLES, ...Object.fromEntries(ROLE_FAMILIES.map(({ key, name }) => [key, `${name} questions`])) },
    families: ROLE_FAMILIES.map(({ key, name }) => ({ key, name })),
    rules: rulesView(settings), canEdit: canEditKits(req),
  });
});

const readQuestion = (body = {}, { partial = false } = {}) => {
  const value = {};
  const sent = (key) => body[key] !== undefined;
  if (!partial || sent('text')) { value.text = input.longText(body.text, 600); if (!value.text) return { error: 'Write the question' }; }
  if (!partial || sent('competency')) value.competency = input.text(body.competency, 60) || 'Role fit';
  for (const key of ['good', 'flag', 'probeLow', 'probeHigh']) if (!partial || sent(key)) value[key] = input.longText(body[key], 400);
  if (!partial || sent('mustAsk')) value.mustAsk = body.mustAsk === true || body.mustAsk === 'true';
  if (!partial || sent('weight')) {
    const weight = body.weight === undefined || body.weight === '' ? 1 : Number(body.weight);
    if (!Number.isFinite(weight) || weight < 0.5 || weight > 5) return { error: 'Weight is a number from 0.5 to 5 (1 = normal, 2 = double)' };
    value.weight = Math.round(weight * 2) / 2;
  }
  return { value };
};

// @route POST /api/hr/interviews/kits/questions   (HR Admin / Super Admin) { bank, text, competency, ... }
const addQuestion = asyncHandler(async (req, res) => {
  const bank = String(req.body?.bank || '');
  if (!BANKS.includes(bank)) return fail(res, 400, 'Choose the kit the question belongs to');
  const { value, error } = readQuestion(req.body);
  if (error) return fail(res, 400, error);
  await ensureKits();
  const last = await HrQuestion.findOne({ bank }).sort({ order: -1 }).select('order').lean();
  const doc = await HrQuestion.create({ ...value, bank, qid: `${bank}_${Date.now().toString(36)}${Math.round(Math.random() * 1e4).toString(36)}`, order: (last?.order ?? -1) + 1, updatedByName: req.user.name || '' });
  logActivity(req, { area: 'interviews', action: 'Question added', text: `${COMMON_BANKS.includes(bank) ? 'Common' : familyName(bank)} kit: ${value.text.slice(0, 120)}` });
  res.status(201).json({ success: true, banks: await loadBanks() });
});

// @route PATCH /api/hr/interviews/kits/questions/:qid   (HR Admin / Super Admin) edit, or { active: false } to remove.
const updateQuestion = asyncHandler(async (req, res) => {
  await ensureKits();
  const doc = await HrQuestion.findOne({ qid: String(req.params.qid) });
  if (!doc) return fail(res, 404, 'This question was not found');
  if (req.body?.active === false || req.body?.active === 'false') {
    doc.set({ active: false, updatedByName: req.user.name || '' });
    await doc.save();
    logActivity(req, { area: 'interviews', action: 'Question removed', text: doc.text.slice(0, 160) });
    return res.json({ success: true, banks: await loadBanks() });
  }
  const { value, error } = readQuestion(req.body, { partial: true });
  if (error) return fail(res, 400, error);
  if (!Object.keys(value).length) return fail(res, 400, 'Nothing to save');
  doc.set({ ...value, updatedByName: req.user.name || '' });
  await doc.save();
  logActivity(req, { area: 'interviews', action: 'Question edited', text: doc.text.slice(0, 160) });
  res.json({ success: true, banks: await loadBanks() });
});

// @route POST /api/hr/interviews/kits/questions/:qid/move   (HR Admin / Super Admin) { dir: -1 | 1 }
const moveQuestion = asyncHandler(async (req, res) => {
  await ensureKits();
  const doc = await HrQuestion.findOne({ qid: String(req.params.qid), active: true });
  if (!doc) return fail(res, 404, 'This question was not found');
  const dir = Number(req.body?.dir) < 0 ? -1 : 1;
  const list = await HrQuestion.find({ bank: doc.bank, active: true }).sort({ order: 1, createdAt: 1 });
  const at = list.findIndex((q) => String(q._id) === String(doc._id));
  const other = list[at + dir];
  if (!other) return res.json({ success: true, banks: await loadBanks() });
  // Renumber the bank in its new order, so equal numbers never stall a move.
  [list[at], list[at + dir]] = [list[at + dir], list[at]];
  await HrQuestion.bulkWrite(list.map((q, order) => ({ updateOne: { filter: { _id: q._id }, update: { $set: { order } } } })));
  res.json({ success: true, banks: await loadBanks() });
});

module.exports = {
  overview, scheduleInterview, updateInterview, startInterview, getConduct, saveConduct, getScorecard, getReport, forCandidate, scores,
  getKits, addQuestion, updateQuestion, moveQuestion,
  // for the offers controller and summary
  viewCandidate, viewScorecard, buildReport,
};
