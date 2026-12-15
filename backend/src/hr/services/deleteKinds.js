// What the HR Admin can delete, and the rule of each kind. A kind says: its model, how the record is named, what
// stops the delete (`blockers`: lines the admin reads; the record is then left alone) and what goes with it
// (`children`: deleted together and kept in the same "deleted record", so a restore brings everything back).
// A new kind is one entry here; the delete button, the copy that is kept and the restore come by themselves.
const HrRequest = require('../models/HrRequest');
const HrCandidate = require('../models/HrCandidate');
const HrOffer = require('../models/HrOffer');
const HrJd = require('../modules/intake/models/HrJd');
const HrJobPost = require('../modules/intake/models/HrJobPost');
const HrHiringAd = require('../modules/intake/models/HrHiringAd');
const HrInterview = require('../modules/interviews/models/HrInterview');
const HrScorecard = require('../modules/interviews/models/HrScorecard');

const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

const KINDS = {
  request: {
    label: 'Hiring request', model: HrRequest, area: 'manpower', title: (d) => `${d.role}${d.positions > 1 ? ` × ${d.positions}` : ''}`,
    blockers: async (d) => {
      const [posts, candidates] = await Promise.all([HrJobPost.countDocuments({ request: d._id }), HrCandidate.countDocuments({ request: d._id })]);
      return [
        Number(d.filled) > 0 && `${many(d.filled, 'person')} joined on this request`,
        posts > 0 && `${many(posts, 'job post')} belong to it: delete them first`,
        candidates > 0 && `${many(candidates, 'candidate')} applied on it: delete them first`,
      ];
    },
  },
  jd: {
    label: 'Job description', model: HrJd, area: 'manpower', title: (d) => d.title,
    blockers: async (d) => { const n = await HrRequest.countDocuments({ jd: d._id, status: { $in: ['Planned', 'Approved', 'Open'] } }); return [n > 0 && `${many(n, 'running hiring request')} use this JD`]; },
  },
  post: {
    label: 'Job post', model: HrJobPost, area: 'posts', title: (d) => `${d.role} on ${d.channel}`,
    blockers: async (d) => { const n = await HrCandidate.countDocuments({ post: d._id }); return [n > 0 && `${many(n, 'applicant')} came from this post: close the post instead, or delete them first`]; },
  },
  ad: { label: 'Hiring ad', model: HrHiringAd, area: 'posts', title: (d) => `Meta hiring ad: ${d.role}` },
  candidate: {
    label: 'Candidate', model: HrCandidate, area: 'candidates', title: (d) => `${d.name}${d.role ? ` (${d.role})` : ''}`,
    blockers: async (d) => [Boolean(d.employee) && 'This candidate joined and is an employee now'],
    children: (d) => [
      { model: HrInterview, label: 'interview', filter: { candidate: d._id } },
      { model: HrScorecard, label: 'scorecard', filter: { candidate: d._id } },
      { model: HrOffer, label: 'offer', filter: { candidate: d._id } },
    ],
  },
};

const kindList = () => Object.entries(KINDS).map(([key, k]) => ({ key, label: k.label }));
module.exports = { KINDS, kindList, many };
