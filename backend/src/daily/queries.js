// Queries, from the moment one is raised until it is closed. Two kinds are kept in the CRM:
//   doctor query  (AdviceRequest)  the PCC asks the doctor, the doctor answers, the PCC passes it to the parent and closes it
//   enquiry       (Enquiry)        anyone raises it and gives it to a person, who solves it (or gives it on); then it is closed
// `stepsOf...` gives the whole way of one query: who raised it, who it went to, whether it was answered and closed.
const AdviceRequest = require('../models/AdviceRequest');
const Enquiry = require('../models/Enquiry');
const { asPatient } = require('./names');

const words = (value) => String(value || '').replace(/_/g, ' ');
const open = (what) => ({ what, at: null, by: '', open: true });

// ---- Doctor queries ----
// A query can go to the doctor more than once: every question with its own answer and sending, the oldest first.
const questionsOf = (q) => [
  ...(q.rounds || []).map((r) => ({ ...r, past: true })),
  { query: q.query, askedAt: q.askedAt || q.createdAt, askedByName: q.requestedByName, isUrgent: q.isUrgent, adviceGivenAt: q.adviceGivenAt, adviceGivenByName: q.adviceGivenByName, sentToPatientAt: q.sentToPatientAt, sentToPatientBy: q.sentToPatientBy, sentToPatientByName: q.sentToPatientByName, sentVia: q.sentVia, sentNote: q.sentNote, followUps: q.followUps || [], past: false },
];
const doctorSteps = (q, x) => {
  const steps = [{ what: 'Raised', at: x.askedAt, by: x.askedByName }];
  if (x.adviceGivenAt) steps.push({ what: 'Doctor answered', at: x.adviceGivenAt, by: x.adviceGivenByName });
  if (x.sentToPatientAt) steps.push({ what: 'Answer given to the parent', at: x.sentToPatientAt, by: x.sentToPatientByName });
  if (x.past) return [...steps, { what: 'Asked the doctor again', at: null, by: '' }];
  if (q.resolvedAt) return [...steps, { what: 'Closed', at: q.resolvedAt, by: q.resolvedByName }];
  return [...steps, open(!x.adviceGivenAt ? 'Doctor has not answered yet' : !x.sentToPatientAt ? 'Answer not given to the parent yet' : 'Not closed yet')];
};
const doctorState = (q) => (q.resolvedAt ? 'closed' : !q.adviceGivenAt ? 'doctor has not answered' : !q.sentToPatientAt ? 'answer not given to the parent' : 'answered, not closed');
const QUERY_FIELDS = 'patient query askedAt createdAt isUrgent requestedBy requestedByName adviceGivenAt adviceGivenByName sentToPatientAt sentToPatientBy sentToPatientByName sentVia sentNote followUps resolvedAt resolvedBy resolvedByName resolvedNote rounds';
const readQueries = (filter) => AdviceRequest.find(filter).select(QUERY_FIELDS).populate('patient', 'patientName patientCode').lean();
const patientPage = (q) => (q.patient?._id ? `/admin/patients/${q.patient._id}` : '');

const doctorQueries = ({ item, within, inside, sameId, sameName }) => [
  { key: 'pcc.queries', label: 'Queries raised to the doctor', what: 'Query raised to the doctor', run: async (c) => (await readQueries({ requestedBy: c.user._id, $or: [{ createdAt: within(c) }, { askedAt: within(c) }, { 'rounds.askedAt': within(c) }] }))
    .flatMap((q) => questionsOf(q).filter((x) => inside(c, x.askedAt)).map((x) => item(x.askedAt, asPatient(q.patient), x.query, x.isUrgent ? 'emergency' : '', { steps: doctorSteps(q, x), href: patientPage(q) }))) },
  { key: 'pcc.answers', label: 'Doctor answers given to parents', what: 'Doctor answer given to the parent', run: async (c) => (await readQueries({ $or: [{ sentToPatientAt: within(c) }, { 'rounds.sentToPatientAt': within(c) }] }))
    .flatMap((q) => questionsOf(q).filter((x) => inside(c, x.sentToPatientAt) && (x.sentToPatientBy ? sameId(c, x.sentToPatientBy) : sameName(c, x.sentToPatientByName)))
      .map((x) => item(x.sentToPatientAt, asPatient(q.patient), [x.query, x.sentNote].filter(Boolean).join(' · '), words(x.sentVia), { came: x.adviceGivenAt, cameWhat: x.adviceGivenByName ? `Doctor answered: ${x.adviceGivenByName}` : 'Doctor answered', steps: doctorSteps(q, x), href: patientPage(q) }))) },
  { key: 'pcc.queryFollowUps', label: 'Query follow-ups', what: 'Query follow-up', run: async (c) => (await readQueries({ $or: [{ 'followUps.at': within(c) }, { 'rounds.followUps.at': within(c) }] }))
    .flatMap((q) => questionsOf(q).flatMap((x) => (x.followUps || []).filter((f) => inside(c, f.at) && sameName(c, f.byName))
      .map((f) => item(f.at, asPatient(q.patient), [x.query, f.note].filter(Boolean).join(' · '), words(f.outcome), { came: x.sentToPatientAt, cameWhat: 'Answer given to the parent', steps: doctorSteps(q, x), href: patientPage(q) })))) },
  { key: 'pcc.queryClosed', label: 'Queries closed', what: 'Query closed', run: async (c) => (await readQueries({ resolvedBy: c.user._id, resolvedAt: within(c) }))
    .map((q) => { const all = questionsOf(q); return item(q.resolvedAt, asPatient(q.patient), [q.query, q.resolvedNote].filter(Boolean).join(' · '), '', { came: q.createdAt, cameWhat: `Query raised by ${q.requestedByName || 'the PCC'}`, steps: doctorSteps(q, all[all.length - 1]), href: patientPage(q) }); }) },
  { key: 'pcc.openQueries', label: 'My queries to the doctor, not closed yet', group: 'due', live: true, run: async (c) => (await readQueries({ requestedBy: c.user._id, resolvedAt: null, createdAt: { $lt: c.to } }))
    .map((q) => { const all = questionsOf(q); return item(q.createdAt, asPatient(q.patient), q.query, doctorState(q), { steps: doctorSteps(q, all[all.length - 1]), href: patientPage(q) }); }) },
];

// ---- Enquiries ----
const GIVES = ['Created and assigned', 'Forwarded / escalated', 'Reopened'];
const ENQUIRY_WHAT = { Resolved: 'Enquiry solved', Closed: 'Enquiry closed', 'Forwarded / escalated': 'Enquiry given to another person', 'Work started': 'Enquiry work started', 'Update added': 'Enquiry update written', Reopened: 'Enquiry reopened' };
const isOpen = (e) => ['open', 'in_progress'].includes(e.status);
const enquirySteps = (e) => {
  const steps = [];
  for (const h of e.history || []) {
    if (h.action === 'Created and assigned') steps.push({ what: 'Raised', at: h.createdAt, by: h.actorName }, { what: `Given to ${h.assigneeName}`, at: h.createdAt, by: h.actorName });
    else if (h.action === 'Forwarded / escalated') steps.push({ what: `Given to ${h.assigneeName}`, at: h.createdAt, by: h.actorName });
    else if (h.action === 'Reopened') steps.push({ what: `Opened again, given to ${h.assigneeName}`, at: h.createdAt, by: h.actorName });
    else if (h.action === 'Resolved') steps.push({ what: 'Solved', at: h.createdAt, by: h.actorName });
    else if (h.action === 'Closed') steps.push({ what: 'Closed', at: h.createdAt, by: h.actorName });
  }
  if (!steps.length) steps.push({ what: 'Raised', at: e.createdAt, by: e.createdByName }, { what: `Given to ${e.assignedToName}`, at: e.createdAt, by: e.createdByName });
  if (e.status === 'resolved') steps.push(open('Solved, not closed yet'));
  else if (isOpen(e)) steps.push(open(`${e.assignedToName || 'The person'} has not solved it yet`));
  return steps;
};
const enquiryState = (e) => ({ open: 'not started', in_progress: 'being worked on', resolved: 'solved, not closed', closed: 'closed' }[e.status] || words(e.status));
// When it reached a person: the last time it was given to them before `at`.
const givenTo = (e, name, at = new Date()) => {
  const last = (e.history || []).filter((h) => GIVES.includes(h.action) && h.assigneeName === name && new Date(h.createdAt) <= new Date(at)).pop();
  return last ? { came: last.createdAt, cameWhat: `Given by ${last.actorName}` } : { came: e.createdAt, cameWhat: `Raised by ${e.createdByName}` };
};
const ENQUIRY_FIELDS = 'patientName patientReference subject status createdAt createdBy createdByName assignedTo assignedToName resolution history';
const enquiryFor = (e) => `${e.patientName}${e.patientReference ? ` (${e.patientReference})` : ''}`;
const enquiryPage = (e) => `/admin/enquiries?id=${e._id}`;
const enquiries = ({ item, within, inside, sameId }) => [
  { key: 'enq.raised', label: 'Enquiries raised', what: 'Enquiry raised', run: async (c) => (await Enquiry.find({ createdBy: c.user._id, createdAt: within(c), deletedAt: null }).select(ENQUIRY_FIELDS).lean())
    .map((e) => item(e.createdAt, enquiryFor(e), e.subject, '', { steps: enquirySteps(e), href: enquiryPage(e) })) },
  { key: 'enq.work', label: 'Enquiries answered', what: 'Enquiry answered', run: async (c) => (await Enquiry.find({ deletedAt: null, history: { $elemMatch: { actor: c.user._id, createdAt: within(c), action: { $in: Object.keys(ENQUIRY_WHAT) } } } }).select(ENQUIRY_FIELDS).lean())
    .flatMap((e) => (e.history || []).filter((h) => ENQUIRY_WHAT[h.action] && sameId(c, h.actor) && inside(c, h.createdAt))
      .map((h) => item(h.createdAt, enquiryFor(e), [e.subject, h.note].filter(Boolean).join(' · '), '', { what: ENQUIRY_WHAT[h.action], ...givenTo(e, c.user.name, h.createdAt), steps: enquirySteps(e), href: enquiryPage(e) }))) },
  { key: 'enq.mine', label: 'Enquiries given to me, not solved yet', group: 'due', live: true, run: async (c) => (await Enquiry.find({ assignedTo: c.user._id, status: { $in: ['open', 'in_progress'] }, deletedAt: null, createdAt: { $lt: c.to } }).select(ENQUIRY_FIELDS).lean())
    .map((e) => { const { came } = givenTo(e, c.user.name); return item(came, enquiryFor(e), e.subject, enquiryState(e), { steps: enquirySteps(e), href: enquiryPage(e) }); }) },
];

// ---- The seniors' list: every query that was raised or closed in a period, and every one still open ----
const all = async (from, to) => {
  const range = { $gte: from, $lt: to };
  const [asked, raised] = await Promise.all([
    readQueries({ $or: [{ createdAt: range }, { resolvedAt: range }, { resolvedAt: null, createdAt: { $lt: to } }] }),
    Enquiry.find({ deletedAt: null, createdAt: { $lt: to }, $or: [{ createdAt: range }, { updatedAt: range }, { status: { $ne: 'closed' } }] }).select(`${ENQUIRY_FIELDS} updatedAt`).lean(),
  ]);
  const last = (list, what) => [...list].reverse().find((s) => s.what === what) || null;
  const rows = [
    ...asked.map((q) => {
      const x = questionsOf(q).pop(); const steps = doctorSteps(q, x);
      return { id: String(q._id), kind: 'To the doctor', title: asPatient(q.patient), text: q.query, raisedAt: q.createdAt, raisedBy: q.requestedByName, givenTo: q.adviceGivenByName || 'Doctor', answeredAt: q.adviceGivenAt || null, closedAt: q.resolvedAt || null, state: doctorState(q), steps, urgent: Boolean(q.isUrgent), href: patientPage(q) };
    }),
    ...raised.map((e) => {
      const steps = enquirySteps(e); const solved = ['resolved', 'closed'].includes(e.status);
      return { id: String(e._id), kind: 'Enquiry', title: enquiryFor(e), text: e.subject, raisedAt: e.createdAt, raisedBy: e.createdByName, givenTo: e.assignedToName, answeredAt: solved ? (last(steps, 'Solved') || last(steps, 'Closed'))?.at || null : null, closedAt: e.status === 'closed' ? last(steps, 'Closed')?.at || e.updatedAt : null, state: enquiryState(e), steps, urgent: false, href: enquiryPage(e) };
    }),
  ];
  const inRange = (at) => Boolean(at) && new Date(at) >= from && new Date(at) < to;
  const shown = rows.filter((r) => !r.closedAt || inRange(r.closedAt) || inRange(r.raisedAt));
  const stillOpen = shown.filter((r) => !r.closedAt);
  // Open ones first, the oldest on top; then the closed ones, the newest on top.
  const order = [...stillOpen.sort((a, b) => new Date(a.raisedAt) - new Date(b.raisedAt)), ...shown.filter((r) => r.closedAt).sort((a, b) => new Date(b.closedAt) - new Date(a.closedAt))];
  return { raised: rows.filter((r) => inRange(r.raisedAt)).length, closed: rows.filter((r) => inRange(r.closedAt)).length, open: stillOpen.length, unanswered: stillOpen.filter((r) => !r.answeredAt).length, total: order.length, list: order.slice(0, 100) };
};

module.exports = { doctorQueries, enquiries, all, doctorSteps, enquirySteps, questionsOf };
