const HrTraining = require('../models/HrTraining');
const HrSkillRating = require('../models/HrSkillRating');
const D = require('../defaults');
const { asyncHandler } = require('../../../../middleware/errorHandler');
const { logActivity } = require('../../../services/activity');
const { loadSettings, workingPeople } = require('../../../services/people');
const { today } = require('../../../utils/dates');
const input = require('../../../utils/input');
const { ROLE_FAMILIES, ROLE_FAMILY_KEYS, roleFamilyOf } = require('../../../constants');
const { loadLibrary, peopleIndex, brief } = require('../service');
const { fail, validId, profileOf } = require('./common');

const FREQUENCIES = ['One time', 'Monthly', 'Quarterly', 'Yearly'];
const STATUSES = ['Planned', 'Done', 'Cancelled'];
const familyName = (key) => (key === 'ALL' ? 'All roles' : roleFamilyOf(key).name);

const viewSession = (s, byProfile) => ({
  id: String(s._id), topic: s.topic, family: s.family, familyName: familyName(s.family), frequency: s.frequency, trainer: s.trainer, date: s.date, status: s.status,
  attendees: (s.attendees || []).map((id) => { const p = byProfile.get(String(id)); return { profileId: String(id), id: p?.id || String(id), name: p?.name || 'Former employee' }; }),
  attendedCount: s.attendedCount || (s.attendees || []).length, avgScore: s.avgScore, notes: s.notes,
  forEmployee: s.forEmployee ? String(s.forEmployee) : '', forSkill: s.forSkill || '', updatedByName: s.updatedByName || s.createdByName || '',
});

// Reads the session form. Returns { value } or { error }. `partial`: only the fields sent.
const readSession = async (body = {}, req, partial = false) => {
  const value = {};
  const sent = (key) => body[key] !== undefined;
  if (!partial || sent('topic')) { const topic = input.text(body.topic, 150); if (!topic) return { error: 'Write the training topic' }; value.topic = topic; }
  if (!partial || sent('family')) { const family = body.family || 'ALL'; if (family !== 'ALL' && !ROLE_FAMILY_KEYS.includes(family)) return { error: 'Choose who the training is for' }; value.family = family; }
  if (!partial || sent('frequency')) { const frequency = body.frequency || 'One time'; if (!FREQUENCIES.includes(frequency)) return { error: 'Choose how often it runs' }; value.frequency = frequency; }
  if (!partial || sent('status')) { const status = body.status || 'Planned'; if (!STATUSES.includes(status)) return { error: 'Choose the status' }; value.status = status; }
  if (!partial || sent('trainer')) value.trainer = input.text(body.trainer, 100);
  if (!partial || sent('date')) { const date = input.day(body.date); if (date === undefined) return { error: 'Enter a valid date' }; value.date = date; }
  if (!partial || sent('notes')) value.notes = input.longText(body.notes, 1000);
  if (sent('attendedCount')) { const n = input.wholeNumber(body.attendedCount, 0, 1000); if (n === undefined) return { error: 'Attended is a number of people' }; value.attendedCount = n || 0; }
  if (sent('avgScore')) { const s = body.avgScore === '' || body.avgScore === null ? null : Number(body.avgScore); if (s !== null && !(s >= 0 && s <= 100)) return { error: 'The average score is 0 to 100' }; value.avgScore = s; }
  if (sent('attendees')) {
    if (!Array.isArray(body.attendees)) return { error: 'Send the list of attendees' };
    const ids = [];
    for (const id of body.attendees.slice(0, 300)) {
      const profile = await profileOf(id, req);
      if (!profile) return { error: 'An attendee was not found. Reload the page.' };
      if (!ids.some((x) => String(x) === String(profile._id))) ids.push(profile._id);
    }
    value.attendees = ids;
    if (!sent('attendedCount')) value.attendedCount = ids.length;
  }
  if (value.status === 'Done' && value.date && value.date > today()) return { error: 'A training in the future cannot be marked Done' };
  return { value };
};

// @route GET /api/hr/joining/training
const listTraining = asyncHandler(async (req, res) => {
  const settings = await loadSettings();
  const [{ byProfile }, sessions, ratings] = await Promise.all([peopleIndex(settings), HrTraining.find({}).sort({ date: -1, createdAt: -1 }).limit(500).lean(), HrSkillRating.find({}).lean()]);
  const year = today().slice(0, 4);
  const scored = sessions.filter((s) => s.avgScore !== null && s.avgScore !== undefined);
  const gaps = ratings.filter((r) => byProfile.get(String(r.employee))?.status !== 'exited').reduce((a, r) => a + r.ratings.filter((x) => x.rating <= 2).length, 0);
  res.json({
    success: true,
    sessions: sessions.map((s) => viewSession(s, byProfile)),
    tiles: {
      planned: sessions.filter((s) => s.status === 'Planned').length,
      doneThisYear: sessions.filter((s) => s.status === 'Done' && String(s.date).startsWith(year)).length,
      avgScore: scored.length ? Math.round(scored.reduce((a, s) => a + s.avgScore, 0) / scored.length) : null,
      skillGaps: gaps,
    },
    families: ROLE_FAMILIES.map(({ key, name }) => ({ key, name })),
    learningPaths: ROLE_FAMILIES.filter((f) => f.key !== 'other').map((f) => ({ key: f.key, name: f.name, steps: D.learningPath(f.key) })),
    frequencies: FREQUENCIES, statuses: STATUSES,
  });
});

// @route POST /api/hr/joining/training
const createTraining = asyncHandler(async (req, res) => {
  const { value, error } = await readSession(req.body, req);
  if (error) return fail(res, 400, error);
  const session = await HrTraining.create({ ...value, createdByName: req.user.name || '', updatedByName: req.user.name || '' });
  logActivity(req, { area: 'training', action: 'Training added', text: `${session.topic}${session.date ? ` on ${session.date}` : ''}`, refType: 'training', refId: session._id });
  res.status(201).json({ success: true, id: String(session._id) });
});

// @route PATCH /api/hr/joining/training/:id
const updateTraining = asyncHandler(async (req, res) => {
  if (!validId(req.params.id)) return fail(res, 404, 'Training not found');
  const session = await HrTraining.findById(req.params.id);
  if (!session) return fail(res, 404, 'Training not found');
  const { value, error } = await readSession(req.body, req, true);
  if (error) return fail(res, 400, error);
  if (!Object.keys(value).length) return fail(res, 400, 'Nothing to save');
  const merged = { status: session.status, date: session.date, ...value };
  if (merged.status === 'Done' && merged.date && merged.date > today()) return fail(res, 400, 'A training in the future cannot be marked Done');
  session.set({ ...value, updatedByName: req.user.name || '' });
  await session.save();
  logActivity(req, { area: 'training', action: 'Training updated', text: `${session.topic}: ${session.status}`, refType: 'training', refId: session._id });
  res.json({ success: true });
});

// @route POST /api/hr/joining/training/standard   Adds the standard refreshers that are not on the calendar yet.
const addStandardTrainings = asyncHandler(async (req, res) => {
  const existing = new Set((await HrTraining.find({ status: { $ne: 'Cancelled' } }).select('topic').lean()).map((s) => s.topic.toLowerCase()));
  const toAdd = D.STANDARD_TRAININGS.filter(([topic]) => !existing.has(topic.toLowerCase()));
  if (!toAdd.length) return fail(res, 400, 'The standard refreshers are already on the calendar');
  await HrTraining.insertMany(toAdd.map(([topic, family, frequency]) => ({ topic, family, frequency, status: 'Planned', createdByName: req.user.name || '', updatedByName: req.user.name || '' })));
  logActivity(req, { area: 'training', action: 'Training added', text: `${toAdd.length} standard refresher${toAdd.length === 1 ? '' : 's'} added` });
  res.status(201).json({ success: true, message: `${toAdd.length} refresher${toAdd.length === 1 ? '' : 's'} added. Set their dates and trainers.` });
});

// ---------- Skills matrix ----------

// @route GET /api/hr/joining/skills
const listSkills = asyncHandler(async (req, res) => {
  const settings = await loadSettings();
  const [lib, people, ratings, planned] = await Promise.all([
    loadLibrary(), workingPeople(settings), HrSkillRating.find({}).lean(),
    HrTraining.find({ forEmployee: { $ne: null }, status: 'Planned' }).select('forEmployee forSkill').lean(),
  ]);
  const byEmployee = new Map(ratings.map((r) => [String(r.employee), Object.fromEntries(r.ratings.map((x) => [x.skill, x.rating]))]));
  const plannedSet = new Set(planned.map((p) => `${p.forEmployee}|${p.forSkill}`));
  const rows = people.map((p) => ({ ...brief(p), ratings: (p.profileId && byEmployee.get(p.profileId)) || {} }));
  const gaps = [];
  rows.forEach((row) => lib.skills.forEach((skill) => {
    const rating = row.ratings[skill];
    if (rating && rating <= 2) gaps.push({ person: { id: row.id, profileId: row.profileId, name: row.name, designation: row.designation, department: row.department }, skill, rating, planned: plannedSet.has(`${row.profileId}|${skill}`) });
  }));
  res.json({ success: true, skills: lib.skills, rows, gaps });
});

// @route PUT /api/hr/joining/skills/:id   { skill, rating: 1..5 | null }
const rateSkill = asyncHandler(async (req, res) => {
  const lib = await loadLibrary();
  const skill = String(req.body?.skill || '');
  if (!lib.skills.includes(skill)) return fail(res, 400, 'This skill is no longer in the list. Reload the page.');
  const rating = req.body?.rating === null || req.body?.rating === '' ? null : input.wholeNumber(req.body?.rating, 1, 5);
  if (rating === undefined) return fail(res, 400, 'Ratings are 1 (new) to 5 (expert)');
  const profile = await profileOf(req.params.id, req);
  if (!profile) return fail(res, 404, 'This person was not found');
  await HrSkillRating.updateOne({ employee: profile._id }, { $pull: { ratings: { skill } }, $set: { updatedByName: req.user.name || '' } }, { upsert: true });
  if (rating) await HrSkillRating.updateOne({ employee: profile._id }, { $push: { ratings: { skill, rating } } });
  logActivity(req, { area: 'training', action: 'Skill rated', text: `${profile.name}: ${skill} ${rating ?? 'cleared'}`, refType: 'employee', refId: profile._id });
  res.json({ success: true, profileId: String(profile._id) });
});

// @route POST /api/hr/joining/skills/:id/plan   { skill }   A training for a skill gap.
const planForGap = asyncHandler(async (req, res) => {
  const skill = input.text(req.body?.skill, 120);
  if (!skill) return fail(res, 400, 'Choose the skill');
  const profile = await profileOf(req.params.id, req);
  if (!profile) return fail(res, 404, 'This person was not found');
  if (await HrTraining.exists({ forEmployee: profile._id, forSkill: skill, status: 'Planned' })) return fail(res, 400, `A training for ${skill} is already planned for ${profile.name}`);
  const session = await HrTraining.create({
    topic: `${skill} for ${profile.name}`, family: 'ALL', frequency: 'One time', status: 'Planned', attendees: [profile._id], attendedCount: 0,
    forEmployee: profile._id, forSkill: skill, createdByName: req.user.name || '', updatedByName: req.user.name || '',
  });
  logActivity(req, { area: 'training', action: 'Training planned', text: `${skill} for ${profile.name}`, refType: 'training', refId: session._id });
  res.status(201).json({ success: true, message: 'Added to the training calendar. Set the date and trainer there.' });
});

module.exports = { listTraining, createTraining, updateTraining, addStandardTrainings, listSkills, rateSkill, planForGap, FREQUENCIES, STATUSES };
