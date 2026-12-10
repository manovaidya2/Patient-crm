const { asyncHandler } = require('../../../../middleware/errorHandler');
const input = require('../../../utils/input');
const { today, addDays } = require('../../../utils/dates');
const { logActivity } = require('../../../services/activity');
const { workingPeople, loadSettings } = require('../../../services/people');
const { HrKudos, HrPulse, HrEvent } = require('../models');
const { getLibrary } = require('../utils/library');
const { lists } = require('../utils/defaults');
const { celebrations, pulseScores } = require('../utils/rules');
const { fail, isId, personOfAnyId, ensureProfile } = require('./common');

// Culture & Engagement: values, rituals and office rules; recognition (kudos); the weekly pulse and eNPS;
// birthdays, work anniversaries and team events.
const quarterStart = (day) => { const [y, m] = day.split('-').map(Number); return `${y}-${String(Math.floor((m - 1) / 3) * 3 + 1).padStart(2, '0')}-01`; };

// @route GET /api/hr/policy/culture
const getCulture = asyncHandler(async (req, res) => {
  const day = today();
  const [library, kudos, pulse, events, people] = await Promise.all([
    getLibrary(), HrKudos.find({}).sort({ date: -1, createdAt: -1 }).limit(300).lean(), HrPulse.find({}).sort({ date: -1, createdAt: -1 }).limit(500).lean(),
    HrEvent.find({}).sort({ date: 1 }).limit(300).lean(), workingPeople(await loadSettings()),
  ]);
  const from = quarterStart(day);
  const top = new Map();
  kudos.filter((k) => k.date >= from).forEach((k) => top.set(k.toName, (top.get(k.toName) || 0) + 1));
  // Pulse scores over the last 8 weeks (so the numbers move with the team).
  const recent = pulse.filter((p) => p.date >= addDays(day, -56));
  res.json({
    success: true,
    culture: library.culture,
    kudos: kudos.map((k) => ({ id: String(k._id), date: k.date, toName: k.toName, fromName: k.fromName, what: k.what, value: k.value, byName: k.byName })),
    topRecognised: [...top.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count).slice(0, 6),
    quarterFrom: from,
    pulse: pulse.map((p) => ({ id: String(p._id), date: p.date, department: p.department, week: p.week, clarity: p.clarity, support: p.support, recommend: p.recommend, comment: p.comment })),
    pulseScores: pulseScores(recent), pulseAll: pulseScores(pulse),
    events: events.map((e) => ({ id: String(e._id), date: e.date, title: e.title, type: e.type, note: e.note, byName: e.byName })),
    celebrations: celebrations(people, day, 30),
    lists: { values: lists.kudosValues, eventTypes: lists.eventTypes },
    today: day,
  });
});

// @route PUT /api/hr/policy/culture/lists   { values?, rituals?, rules? }
const saveLists = asyncHandler(async (req, res) => {
  const library = await getLibrary();
  const body = req.body || {};
  const next = { ...(library.culture?.toObject ? library.culture.toObject() : library.culture) };
  for (const key of ['values', 'rituals', 'rules']) {
    if (body[key] === undefined) continue;
    if (!Array.isArray(body[key])) return fail(res, 400, 'Send one line per item');
    next[key] = body[key].map((x) => input.text(x, 200)).filter(Boolean).slice(0, 30);
    if (!next[key].length) return fail(res, 400, 'Keep at least one line in each list');
  }
  library.culture = next;
  library.updatedByName = req.user.name || '';
  await library.save();
  logActivity(req, { area: 'culture', action: 'Culture lists edited', text: 'Edited the values, rituals or office rules' });
  res.json({ success: true, culture: library.culture });
});

// @route POST /api/hr/policy/culture/kudos   { date, toId, fromId?, fromName?, what, value }
const giveKudos = asyncHandler(async (req, res) => {
  const body = req.body || {};
  const date = input.day(body.date || today());
  if (!date || date > today()) return fail(res, 400, 'Enter the date (today or earlier)');
  const to = await personOfAnyId(body.toId);
  if (!to) return fail(res, 400, 'Choose who is recognised');
  const what = input.text(body.what, 500);
  if (what.length < 5) return fail(res, 400, 'Write what they did');
  if (body.value && !lists.kudosValues.includes(body.value)) return fail(res, 400, 'Choose the value shown');
  let from = null; let fromName = input.text(body.fromName, 100);
  if (body.fromId) {
    const person = await personOfAnyId(body.fromId);
    if (!person) return fail(res, 400, 'The person giving it was not found');
    if (person.id === to.id) return fail(res, 400, 'Recognition is given to someone else');
    from = (await ensureProfile(body.fromId, req))._id; fromName = person.name;
  }
  const toProfile = await ensureProfile(body.toId, req);
  const doc = await HrKudos.create({ date, to: toProfile._id, toName: to.name, from, fromName: fromName || req.user.name || '', what, value: body.value || '', byName: req.user.name || '' });
  logActivity(req, { area: 'culture', action: 'Kudos', text: `Kudos to ${to.name}${body.value ? ` (${body.value})` : ''}`, refType: 'employee', refId: toProfile._id });
  res.status(201).json({ success: true, id: String(doc._id) });
});

const score = (value, min, max) => { if (value === '' || value === null || value === undefined) return null; const n = Number(value); return Number.isInteger(n) && n >= min && n <= max ? n : undefined; };

// @route POST /api/hr/policy/culture/pulse   { date, department, week, clarity, support, recommend, comment }  (anonymous)
const addPulse = asyncHandler(async (req, res) => {
  const body = req.body || {};
  const date = input.day(body.date || today());
  if (!date || date > today()) return fail(res, 400, 'Enter the date (today or earlier)');
  const values = { week: score(body.week, 1, 5), clarity: score(body.clarity, 1, 5), support: score(body.support, 1, 5), recommend: score(body.recommend, 0, 10) };
  if (['week', 'clarity', 'support'].some((k) => values[k] === undefined)) return fail(res, 400, 'Ratings are 1 to 5');
  if (values.recommend === undefined) return fail(res, 400, 'Recommend is 0 to 10');
  if (Object.values(values).every((v) => v === null)) return fail(res, 400, 'Fill at least one answer');
  const doc = await HrPulse.create({ date, department: input.text(body.department, 60), ...values, comment: input.text(body.comment, 1000), byName: req.user.name || '' });
  logActivity(req, { area: 'culture', action: 'Pulse response', text: 'Added a pulse survey response', refType: 'pulse', refId: doc._id });
  res.status(201).json({ success: true, id: String(doc._id) });
});

const readEvent = (body = {}) => {
  const value = {};
  if (body.date !== undefined) { const d = input.day(body.date); if (!d) return { error: 'Enter the date of the event' }; value.date = d; }
  if (body.title !== undefined) { value.title = input.text(body.title, 120); if (value.title.length < 2) return { error: 'Name the event' }; }
  if (body.type !== undefined) { if (!lists.eventTypes.includes(body.type)) return { error: 'Choose the type' }; value.type = body.type; }
  if (body.note !== undefined) value.note = input.text(body.note, 500);
  return { value };
};

// @route POST /api/hr/policy/culture/events
const addEvent = asyncHandler(async (req, res) => {
  const { value, error } = readEvent({ date: addDays(today(), 14), type: 'Other', ...req.body });
  if (error) return fail(res, 400, error);
  if (!value.title) return fail(res, 400, 'Name the event');
  const doc = await HrEvent.create({ ...value, byName: req.user.name || '' });
  logActivity(req, { area: 'culture', action: 'Event added', text: `Added the event "${doc.title}" on ${doc.date}`, refType: 'event', refId: doc._id });
  res.status(201).json({ success: true, id: String(doc._id) });
});

// @route PATCH /api/hr/policy/culture/events/:id
const updateEvent = asyncHandler(async (req, res) => {
  const doc = isId(req.params.id) ? await HrEvent.findById(req.params.id) : null;
  if (!doc) return fail(res, 404, 'Event not found');
  const { value, error } = readEvent(req.body);
  if (error) return fail(res, 400, error);
  doc.set(value);
  await doc.save();
  logActivity(req, { area: 'culture', action: 'Event edited', text: `Edited the event "${doc.title}"`, refType: 'event', refId: doc._id });
  res.json({ success: true });
});

module.exports = { getCulture, saveLists, giveKudos, addPulse, addEvent, updateEvent };
