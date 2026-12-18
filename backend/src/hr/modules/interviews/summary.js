// What the Interviews module tells the shared HR pages (see ../../services/journey.js).
const HrInterview = require('./models/HrInterview');
const HrScorecard = require('./models/HrScorecard');
const HrOffer = require('../../models/HrOffer');
const HrEmployee = require('../../models/HrEmployee');
const { today: todayOf } = require('../../utils/dates');

const OPEN_OFFER = ['Draft', 'Sent', 'Negotiating'];
const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;

const journey = async ({ today = todayOf() } = {}) => {
  const [interviewsScheduled, interviewsNotMarked, openOffers, offersToConvert] = await Promise.all([
    HrInterview.countDocuments({ status: 'Scheduled', date: { $gte: today } }),
    HrInterview.countDocuments({ status: 'Scheduled', date: { $lt: today } }),
    HrOffer.countDocuments({ status: { $in: OPEN_OFFER } }),
    HrOffer.countDocuments({ status: 'Accepted', employee: null }),
  ]);
  return { interviewsScheduled, interviewsNotMarked, openOffers, offersToConvert };
};

// Nothing in this module waits for the owner's approval.
const approvals = async () => [];

const inbox = async ({ today = todayOf() } = {}) => {
  const [todays, late, toConvert] = await Promise.all([
    HrInterview.countDocuments({ status: 'Scheduled', date: today }),
    HrInterview.countDocuments({ status: 'Scheduled', date: { $lt: today } }),
    HrOffer.countDocuments({ status: 'Accepted', employee: null }),
  ]);
  const items = [];
  if (late) items.push({ tone: 'bad', text: `${late} interview${late === 1 ? '' : 's'} not marked (date passed): conduct or update`, link: '/admin/hr/interviews?tab=schedule' });
  if (todays) items.push({ tone: 'info', text: `${todays} interview${todays === 1 ? '' : 's'} today`, link: '/admin/hr/interviews?tab=schedule' });
  if (toConvert) items.push({ tone: 'warn', text: `${toConvert} accepted offer${toConvert === 1 ? '' : 's'} to convert into employee${toConvert === 1 ? '' : 's'}`, link: '/admin/hr/offers?tab=joining' });
  return items;
};

// The person's interview scores and offer (when they were hired through HR).
const forEmployee = async (profileId) => {
  const profile = await HrEmployee.findById(profileId).select('candidate offer').lean();
  if (!profile?.candidate) return { sections: [] };
  const [cards, offer] = await Promise.all([
    HrScorecard.find({ candidate: profile.candidate }).sort({ createdAt: 1 }).lean(),
    profile.offer ? HrOffer.findById(profile.offer).lean() : HrOffer.findOne({ candidate: profile.candidate }).sort({ createdAt: -1 }).lean(),
  ]);
  const link = `/admin/hr/candidates/${profile.candidate}`;
  const sections = [];
  if (cards.length) {
    sections.push({
      key: 'interviews', title: 'Interviews', link,
      rows: cards.map((card) => ({ label: card.round, value: card.pct === null || card.pct === undefined ? '-' : `${card.pct}%`, sub: `${card.decision?.label || ''} · ${card.date || ''}${card.interviewerName ? ` · ${card.interviewerName}` : ''}`, tone: card.decision?.tone || '' })),
    });
  }
  if (offer) {
    sections.push({
      key: 'offer', title: 'Offer', link: '/admin/hr/offers?tab=offers',
      rows: [
        { label: 'Role', value: offer.role || '-' },
        { label: 'CTC a month', value: money(offer.ctc) },
        { label: 'Offer date', value: offer.offerDate || '-' },
        { label: 'Joining date', value: offer.joiningDate || '-' },
        { label: 'References checked', value: offer.referencesChecked || 'No' },
      ],
    });
  }
  return { sections };
};

// For the HR Dashboard's "today" tiles.
const today = async ({ today: day = todayOf() } = {}) => ({ interviewsToday: await HrInterview.countDocuments({ status: { $in: ['Scheduled', 'Done'] }, date: day }) });

// Offer and interview numbers for HR Analytics: the last 90 days.
const analytics = async ({ today: day = todayOf() } = {}) => {
  const { addDays } = require('../../utils/dates');
  const from = addDays(day, -90);
  const [offers, interviewsDone, noShows] = await Promise.all([
    HrOffer.find({ offerDate: { $gte: from } }).select('status ctc').lean(),
    HrInterview.countDocuments({ status: 'Done', date: { $gte: from } }),
    HrInterview.countDocuments({ status: 'No-show', date: { $gte: from } }),
  ]);
  const decided = offers.filter((o) => ['Accepted', 'Declined'].includes(o.status));
  const accepted = offers.filter((o) => o.status === 'Accepted');
  return {
    offersMade: offers.length,
    offersAccepted: accepted.length,
    offersDeclined: offers.filter((o) => o.status === 'Declined').length,
    offerAcceptRate: decided.length ? Math.round((accepted.length / decided.length) * 100) : null,
    averageAcceptedCtc: accepted.length ? Math.round(accepted.reduce((sum, o) => sum + (o.ctc || 0), 0) / accepted.length) : null,
    interviewsDone, interviewNoShows: noShows,
  };
};

// Sidebar count of the HR login on Final Round & Offers: candidates in the final round, and candidates at the offer
// (offer being written, sent, or accepted with the joining still to happen).
const navCounts = async () => {
  const HrCandidate = require('../../models/HrCandidate');
  const [finalRound, atOffer, toJoin] = await Promise.all([
    HrCandidate.countDocuments({ stage: 'Final round' }),
    HrCandidate.countDocuments({ stage: 'Offer' }),
    HrOffer.countDocuments({ status: 'Accepted', employee: null }),
  ]);
  const parts = [finalRound && `${finalRound} in the final round`, atOffer - toJoin > 0 && `${atOffer - toJoin} at the offer`, toJoin && `${toJoin} accepted, joining still to happen`].filter(Boolean);
  return { offers: { n: finalRound + Math.max(atOffer, toJoin), hint: parts.join(' · ') } };
};

module.exports = { navCounts, journey, approvals, inbox, forEmployee, today, analytics };
