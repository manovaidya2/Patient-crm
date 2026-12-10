// The interview kits in the database: the sample's questions are copied in the first time they are needed; after that
// HR edits them. A candidate's kit = the common questions (r1 + fin) + the position questions of their role family.
const HrQuestion = require('./models/HrQuestion');
const LIBRARY = require('./kitLibrary');
const { ROLE_FAMILY_KEYS } = require('../../constants');

const COMMON_BANKS = ['r1', 'fin'];
const BANKS = [...COMMON_BANKS, ...ROLE_FAMILY_KEYS];
const BANK_TITLES = { r1: 'Common: background, intent and attitude', fin: 'Common: commitment and terms' };

let seeding = null;
// Copies the library in when the collection is empty (once; a second caller waits for the first).
const ensureKits = async () => {
  if (!seeding) {
    seeding = (async () => {
      if (await HrQuestion.estimatedDocumentCount()) return;
      const docs = Object.entries(LIBRARY).flatMap(([bank, list]) => list.map((q, index) => ({
        qid: q.id, bank, order: index, competency: q.c, text: q.q, good: q.good, flag: q.flag, probeLow: q.pl, probeHigh: q.ph, mustAsk: q.crit, weight: 1,
      })));
      try { await HrQuestion.insertMany(docs, { ordered: false }); } catch (error) { if (error?.code !== 11000 && !error?.writeErrors) throw error; }
    })().catch((error) => { seeding = null; throw error; });
  }
  return seeding;
};

// The shape the pages and the scoring use.
const viewQuestion = (doc) => ({
  id: doc.qid, dbId: String(doc._id), bank: doc.bank, order: doc.order, competency: doc.competency, text: doc.text,
  good: doc.good, flag: doc.flag, probeLow: doc.probeLow, probeHigh: doc.probeHigh, mustAsk: Boolean(doc.mustAsk), weight: doc.weight || 1, active: doc.active !== false,
});

// Every active question, by bank.
const loadBanks = async ({ includeRemoved = false } = {}) => {
  await ensureKits();
  const docs = await HrQuestion.find(includeRemoved ? {} : { active: true }).sort({ bank: 1, order: 1, createdAt: 1 }).lean();
  const banks = Object.fromEntries(BANKS.map((bank) => [bank, []]));
  docs.forEach((doc) => { (banks[doc.bank] = banks[doc.bank] || []).push(viewQuestion(doc)); });
  return banks;
};

const kitFrom = (banks, roleFamily) => {
  const family = ROLE_FAMILY_KEYS.includes(roleFamily) ? roleFamily : 'other';
  return { roleFamily: family, common: [...(banks.r1 || []), ...(banks.fin || [])], role: banks[family] || [] };
};
const kitFor = async (roleFamily) => kitFrom(await loadBanks(), roleFamily);

// Every question ever used (removed ones too), by id: for reading old scorecards.
const questionIndex = async () => {
  const banks = await loadBanks({ includeRemoved: true });
  return new Map(Object.values(banks).flat().map((q) => [q.id, q]));
};

module.exports = { COMMON_BANKS, BANKS, BANK_TITLES, ensureKits, loadBanks, kitFrom, kitFor, questionIndex, viewQuestion };
