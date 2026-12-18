// Loading the intake records (shared by the controllers and summary.js).
const mongoose = require('mongoose');
const HrRequest = require('../../models/HrRequest');
const HrCandidate = require('../../models/HrCandidate');
const HrJd = require('./models/HrJd');
const HrJobPost = require('./models/HrJobPost');
const { DEFAULT_JDS } = require('./rules');

const CANDIDATE_LIST_FIELDS = 'name phone email request role roleFamily source post experienceYears currentSalary expectedSalary noticeDays location stage stageAt recruiterName nextFollowUp employee createdAt addedByName resume resumeName';

const loadAll = async () => {
  const [requests, posts, candidates] = await Promise.all([
    HrRequest.find({}).sort({ createdAt: -1 }).lean(),
    HrJobPost.find({}).sort({ postedOn: -1, createdAt: -1 }).lean(),
    HrCandidate.find({}).select(CANDIDATE_LIST_FIELDS).sort({ createdAt: -1 }).lean(),
  ]);
  return { requests, posts, candidates };
};

// The sample's eight JDs, copied in once (the first time the JD list is opened while it is empty).
let seeding = null;
const ensureJds = async () => {
  if (!seeding) {
    seeding = (async () => {
      if (await HrJd.exists({})) return;
      await HrJd.insertMany(DEFAULT_JDS.map((jd) => ({ ...jd, seeded: true, createdByName: 'Starting library' })));
    })().finally(() => { seeding = null; });
  }
  return seeding;
};

// Exits in progress (Exit Management keeps them in 'hr_exits'). Read without assuming more than a status and the
// HR record of the person; nothing is made when the collection does not exist yet.
const openExits = async (people = []) => {
  const db = mongoose.connection?.db;
  if (!db) return [];
  const found = await db.listCollections({ name: 'hr_exits' }, { nameOnly: true }).toArray();
  if (!found.length) return [];
  const docs = await db.collection('hr_exits').find({ status: { $nin: ['Closed', 'closed', 'Cancelled', 'Withdrawn'] } }).limit(200).toArray();
  return docs.map((doc) => {
    const person = people.find((p) => p.profileId && p.profileId === String(doc.employee || ''));
    return {
      name: person?.name || doc.employeeName || doc.name || 'An employee',
      role: person?.designation || doc.designation || doc.role || '',
      roleFamily: person?.roleFamily || doc.roleFamily || 'other',
      department: person?.department || doc.department || '',
    };
  });
};

module.exports = { loadAll, ensureJds, openExits, CANDIDATE_LIST_FIELDS };
