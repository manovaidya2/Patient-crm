// The hiring intake rules (Manpower & JDs, Job Posts, Candidates), kept free of the database so they can be tested.
const input = require('../../utils/input');
const { addDays } = require('../../utils/dates');
const {
  ROLE_FAMILY_KEYS, CANDIDATE_STAGES, PIPELINE_STAGES, CLOSED_STAGES, CHANNELS, REQUEST_STATUSES, WEEKDAYS, roleFamilyOf,
} = require('../../constants');

const INTERVIEW_STAGES = ['Round 1 (HR)', 'Round 2 (Role)', 'Final round'];
// Candidates still moving through hiring (the journey's "active").
const ACTIVE_STAGES = ['New', 'Contacted', 'Interested', 'Pre-form done', ...INTERVIEW_STAGES, 'Offer'];
// Stages that count as "interviewed" (Channel performance).
const INTERVIEWED_STAGES = [...INTERVIEW_STAGES, 'Offer', 'Joined (TRP)'];
// A follow-up is due for anyone not closed and not on hold.
const FOLLOW_UP_STAGES = CANDIDATE_STAGES.filter((stage) => ![...CLOSED_STAGES, 'Hold'].includes(stage));
const POST_STATUSES = ['Draft', 'Live', 'Paused', 'Closed'];
const AD_STATUSES = ['Planned', 'Live', 'Paused', 'Done'];
const PRIORITIES = ['High', 'Medium', 'Low'];
const CALL_OUTCOMES = ['Connected: interested', 'Connected: needs time', 'Not interested', 'No answer', 'Switched off', 'Call back requested', 'Wrong number'];

// The 15 questions asked on the first call (the interviewer reads them before Round 1).
const PRE_FIELDS = [
  { key: 'cur', label: 'Current or last employer' },
  { key: 'des', label: 'Designation there' },
  { key: 'yrs', label: 'Total experience (years)', type: 'number' },
  { key: 'cc', label: 'Current salary ₹', type: 'number' },
  { key: 'ec', label: 'Expected salary ₹', type: 'number' },
  { key: 'np', label: 'Notice period (days)', type: 'number' },
  { key: 'why', label: 'Reason for leaving', type: 'area' },
  { key: 'off', label: 'Other offers or interviews', type: 'area' },
  { key: 'shift', label: 'Can work office hours, 6 days a week?', type: 'select', options: ['Yes', 'No', 'Needs discussion'] },
  { key: 'comm', label: 'Distance and travel time to the clinic' },
  { key: 'lang', label: 'Languages' },
  { key: 'pc', label: 'Computer and typing skills' },
  { key: 'wu', label: 'Why Manovaidya?', type: 'area' },
  { key: 'r1', label: 'Reference 1 (name and phone)' },
  { key: 'r2', label: 'Reference 2 (name and phone)' },
];

// The sample's eight job descriptions.
const jd = (title, roleFamily, purpose, responsibilities, skills, kras) => ({ title, roleFamily, purpose, responsibilities: responsibilities.join('\n'), skills, kras, notes: '' });
const DEFAULT_JDS = [
  jd('Sales Counsellor', 'counsellor', 'Turn enquiries from parents into booked consultations, with empathy and honesty.',
    ['Call new leads within 5 minutes', 'Qualify the lead and tag it in the CRM', 'Book consultations and send reminders', 'Follow up every lead on schedule', 'Share accurate information; never promise a cure', 'Fill the daily report and attend the huddle'],
    'Hindi and English; calm voice; listening; CRM discipline; resilience', 'Calls and connects; appointments booked; follow-ups on time; conversion; call quality'),
  jd('Post Counsellor', 'postcounsellor', 'Keep patients on track after consultation: follow-ups, packages, payments and satisfaction.',
    ['Follow up patients on schedule', 'Explain packages and next steps', 'Coordinate with doctor and medicine team', 'Handle concerns and escalate', 'Record every interaction'],
    'Empathy; clarity; documentation; organisation; confidentiality', 'Follow-ups on time; renewals; satisfaction; complaints'),
  jd('Receptionist', 'reception', 'Welcome families, manage appointments and the patient register accurately.',
    ['Greet and register patients', 'Manage appointments and the phone', 'Handle payments and receipts', 'Keep the waiting area calm', 'Keep records accurate and confidential'],
    'Warm manner; phone etiquette; accuracy; multitasking', 'Calls answered; register accuracy; waiting time; reconciliation'),
  jd('Assistant Doctor / Psychologist', 'clinical', 'Support consultations, parent counselling and documentation under the doctor.',
    ['Prepare patient files', 'Assist consultations and sessions', 'Counsel parents within scope', 'Write notes the same day', 'Coordinate with the care team'],
    'Child handling; counselling; documentation; ethics', 'Notes on time; parent feedback; accuracy'),
  jd('Medicine Department Executive', 'medicine', 'Prepare and pack medicines accurately and hygienically.',
    ['Verify orders against prescriptions', 'Prepare and pack per SOP', 'Maintain batch and stock records', 'Coordinate dispatch', 'Report issues at once'],
    'Attention to detail; hygiene; numeracy; honesty', 'Orders on time; errors; stock accuracy'),
  jd('Accountant', 'accounts', 'Verify payments, control expenses and run payroll inputs accurately.',
    ['Verify and record payments', 'Daily and monthly reconciliation', 'Expense approvals and bills', 'Payroll inputs and payslips', 'Reports to the owner'],
    'Excel or Tally; accuracy; confidentiality; compliance basics', 'Verification within 24 hours; reconciliation; payroll on time'),
  jd('Marketing Executive', 'marketing', 'Create and publish content and run channels to a plan, with compliance.',
    ['Follow the content calendar', 'Publish and reply on platforms', 'Track numbers and report', 'Use checklists and SOPs', 'Keep claims compliant'],
    'Writing or design or video; analytics; discipline', 'Posts on time; engagement; leads; checklist'),
  jd('HR Executive / Recruiter', 'hr', 'Run hiring, onboarding, attendance and records smoothly.',
    ['Source and screen candidates', 'Schedule and track interviews', 'Run onboarding and TRP', 'Maintain attendance and leave', 'Prepare payroll inputs'],
    'Communication; follow-up; confidentiality; organisation', 'Time to hire; offer acceptance; TRP selection; attendance marked'),
];

// '10:00' -> '10 AM', '19:30' -> '7:30 PM'
const clockText = (clock) => {
  const [h, m] = String(clock || '').split(':').map(Number);
  if (!Number.isFinite(h)) return '';
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`;
};
const hoursText = (settings = {}) => `${clockText(settings.shiftStart || '10:00')} to ${clockText(settings.shiftEnd || '19:00')}, six days a week (${WEEKDAYS[Number.isInteger(settings.weeklyOff) ? settings.weeklyOff : 3]} off)`;

// The job post copied from a JD (the sample's text; hours and the TRP length come from HR Settings).
const jobPostText = (jdDoc, settings = {}, title = '') => {
  const lines = String(jdDoc.responsibilities || '').split('\n').map((line) => line.trim()).filter(Boolean);
  return [
    `We are hiring: ${title || jdDoc.title}`,
    'Manovaidya, Noida (VS Plaza, Sector 27)',
    '',
    'About the role',
    jdDoc.purpose || '',
    '',
    'What you will do',
    ...lines.map((line) => `- ${line}`),
    '',
    'What we look for',
    jdDoc.skills || '',
    '',
    `Working hours: ${hoursText(settings)}`,
    `Selection: interview rounds and a ${settings.trpDays ?? 2}-day Training and Review Period`,
    '',
    'How to apply: send your resume and a short note about why you want to work with children and families.',
  ].join('\n');
};
const adCopyText = (settings = {}) => [
  'Hiring in Noida: Sales Counsellor at Manovaidya',
  '',
  `Work with families and children at a Neuro-Ayurveda clinic. Full training in your first ${settings.trpDays ?? 2} days, clear targets and growth.`,
  `Hours: ${hoursText(settings)}. Sector 27, Noida.`,
  'Tap to message us on WhatsApp and apply.',
].join('\n');

// ---------- reading forms ----------
const money = (value) => { if (value === '' || value === null || value === undefined) return 0; const n = Number(value); return Number.isFinite(n) && n >= 0 && n <= 100000000 ? Math.round(n) : undefined; };
const count = (value, max = 100000) => { if (value === '' || value === null || value === undefined) return 0; const n = Number(value); return Number.isInteger(n) && n >= 0 && n <= max ? n : undefined; };
const idOrNull = (value) => { const raw = String(value ?? '').trim(); if (!raw) return null; return /^[a-f\d]{24}$/i.test(raw) ? raw : undefined; };
const url = (value) => { const raw = String(value ?? '').trim().slice(0, 500); if (!raw) return ''; return /^https?:\/\/\S+$/i.test(raw) ? raw : undefined; };

// A generic reader: fields = { key: [cleaner, message] }. Only the keys sent are read. Returns { value } or { error }.
const readFields = (body = {}, fields, { required = [] } = {}) => {
  const value = {};
  for (const [key, [clean, message]] of Object.entries(fields)) {
    if (body[key] === undefined) continue;
    const cleaned = clean(body[key]);
    if (cleaned === undefined) return { error: message };
    value[key] = cleaned;
  }
  for (const [key, message] of required) if (value[key] === undefined || value[key] === '' || value[key] === null) return { error: message };
  return { value };
};

const REQUEST_FIELDS = {
  role: [(v) => input.text(v, 80), 'Enter the role'],
  roleFamily: [(v) => input.oneOf(ROLE_FAMILY_KEYS, v) || 'other', 'Choose the role family'],
  department: [(v) => input.text(v, 60), 'Enter the department'],
  positions: [(v) => { const n = Number(v); return Number.isInteger(n) && n >= 1 && n <= 200 ? n : undefined; }, 'Positions is a whole number from 1 to 200'],
  reason: [(v) => input.longText(v, 500), 'Enter why the position is needed'],
  priority: [(v) => input.oneOf(PRIORITIES, v) || 'Medium', 'Choose the priority'],
  status: [(v) => input.oneOf(REQUEST_STATUSES, v) || undefined, 'Choose the status'],
  jd: [idOrNull, 'Choose the job description'],
  salaryMin: [money, 'Salary is an amount in rupees'],
  salaryMax: [money, 'Salary is an amount in rupees'],
  raisedOn: [input.day, 'Enter a valid date (raised on)'],
  neededBy: [input.day, 'Enter a valid date (needed by)'],
  notes: [(v) => input.longText(v, 1000), 'Enter the notes'],
};
// Status moves a request may make by an ordinary edit. Approving (Planned -> Approved) and cancelling have their own
// actions for the HR Admin / Super Admin.
const REQUEST_EDIT_MOVES = { Planned: ['Planned'], Approved: ['Approved', 'Open', 'Filled'], Open: ['Open', 'Filled'], Filled: ['Filled', 'Open'], Cancelled: ['Cancelled'] };
const readRequest = (body, { creating = false, current = null } = {}) => {
  const { value, error } = readFields(body, REQUEST_FIELDS, { required: creating ? [['role', 'Enter the role']] : [] });
  if (error) return { error };
  if (!creating && value.role !== undefined && !value.role) return { error: 'Enter the role' };
  if (creating) {
    if (value.status && value.status !== 'Planned') return { error: 'A new request starts as Planned; it is opened after the HR Admin approves it' };
    value.status = 'Planned';
  } else if (value.status && current && value.status !== current.status && !(REQUEST_EDIT_MOVES[current.status] || []).includes(value.status)) {
    if (value.status === 'Approved') return { error: 'Use Approve: only the HR Admin or the Super Admin approves a request' };
    if (value.status === 'Cancelled') return { error: 'Use Reject / Cancel: only the HR Admin or the Super Admin cancels a request' };
    return { error: `A ${current.status} request cannot be moved to ${value.status}` };
  }
  const min = value.salaryMin ?? current?.salaryMin ?? 0;
  const max = value.salaryMax ?? current?.salaryMax ?? 0;
  if (min && max && max < min) return { error: 'The highest salary cannot be below the lowest' };
  const raised = value.raisedOn ?? current?.raisedOn ?? '';
  const needed = value.neededBy ?? current?.neededBy ?? '';
  if (raised && needed && needed < raised) return { error: '"Needed by" cannot be before the day it was raised' };
  return { value };
};

const JD_FIELDS = {
  title: [(v) => input.text(v, 80), 'Enter the job title'],
  roleFamily: [(v) => input.oneOf(ROLE_FAMILY_KEYS, v) || 'other', 'Choose the role family'],
  purpose: [(v) => input.longText(v, 500), 'Enter the purpose'],
  responsibilities: [(v) => input.longText(v, 3000), 'Enter the responsibilities'],
  skills: [(v) => input.longText(v, 1000), 'Enter the skills'],
  kras: [(v) => input.longText(v, 1000), 'Enter the KRAs and KPIs'],
  notes: [(v) => input.longText(v, 1000), 'Enter the notes'],
  archived: [(v) => v === true || v === 'true', 'Archived is yes or no'],
};
const readJd = (body, { creating = false } = {}) => {
  const result = readFields(body, JD_FIELDS, { required: creating ? [['title', 'Enter the job title']] : [] });
  if (!result.error && !creating && result.value.title !== undefined && !result.value.title) return { error: 'Enter the job title' };
  return result;
};

// The name a JD's PDF is downloaded with: the uploaded file's own name, made safe for every computer, ending in .pdf.
// A file that came without a usable name is called after the job.
const safeName = (text) => String(text || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').split(/\s+/).filter((word) => word && !/^\.+$/.test(word)).join(' ');
const pdfFileName = (original, jobTitle = '') => {
  const base = safeName(String(original || '').replace(/\.pdf$/i, '')).slice(0, 110).trim();
  return `${base || safeName(jobTitle).slice(0, 80) || 'Job description'}.pdf`;
};

const POST_FIELDS = {
  request: [idOrNull, 'Choose the manpower request'],
  role: [(v) => input.text(v, 80), 'Enter the role'],
  channel: [(v) => input.oneOf(CHANNELS, v) || undefined, 'Choose the channel'],
  postedOn: [input.day, 'Enter a valid posted date'],
  cost: [money, 'Cost is an amount in rupees'],
  applicants: [(v) => count(v), 'Applicants is a whole number'],
  shortlisted: [(v) => count(v), 'Shortlisted is a whole number'],
  hired: [(v) => count(v), 'Hired is a whole number'],
  status: [(v) => input.oneOf(POST_STATUSES, v) || undefined, 'Choose the status'],
  link: [url, 'The link must start with http:// or https://'],
};
const readPost = (body, { creating = false, current = null } = {}) => {
  const { value, error } = readFields(body, POST_FIELDS, { required: creating ? [['role', 'Enter the role'], ['channel', 'Choose the channel']] : [] });
  if (error) return { error };
  if (!creating && value.role !== undefined && !value.role) return { error: 'Enter the role' };
  const merged = { ...(current || {}), ...value };
  if (Number(merged.shortlisted || 0) > Number(merged.applicants || 0)) return { error: 'Shortlisted cannot be more than applicants' };
  if (Number(merged.hired || 0) > Number(merged.shortlisted || 0) && Number(merged.shortlisted || 0) > 0) return { error: 'Hired cannot be more than shortlisted' };
  return { value };
};

const AD_FIELDS = {
  role: [(v) => input.text(v, 80), 'Enter the role'],
  location: [(v) => input.text(v, 120), 'Enter the location'],
  dailyBudget: [money, 'Daily budget is an amount in rupees'],
  start: [input.day, 'Enter a valid start date'],
  applicants: [(v) => count(v), 'Applicants is a whole number'],
  spend: [money, 'Spend is an amount in rupees'],
  status: [(v) => input.oneOf(AD_STATUSES, v) || undefined, 'Choose the status'],
  notes: [(v) => input.longText(v, 1000), 'Enter the notes'],
};
const readAd = (body, { creating = false } = {}) => {
  const result = readFields(body, AD_FIELDS, { required: creating ? [['role', 'Enter the role']] : [] });
  if (!result.error && !creating && result.value.role !== undefined && !result.value.role) return { error: 'Enter the role' };
  return result;
};

const CANDIDATE_FIELDS = {
  name: [(v) => input.text(v, 100), 'Enter the name'],
  phone: [input.phone, 'Enter a valid phone number'],
  email: [input.email, 'Enter a valid email'],
  request: [idOrNull, 'Choose the manpower request'],
  post: [idOrNull, 'Choose the job post'],
  role: [(v) => input.text(v, 80), 'Enter the position applied for'],
  roleFamily: [(v) => input.oneOf(ROLE_FAMILY_KEYS, v) || 'other', 'Choose the role family'],
  source: [(v) => input.oneOf(CHANNELS, v) || undefined, 'Choose the source'],
  experienceYears: [(v) => { if (v === '' || v === null) return 0; const n = Number(v); return Number.isFinite(n) && n >= 0 && n <= 60 ? Math.round(n * 10) / 10 : undefined; }, 'Experience is years, 0 to 60'],
  currentSalary: [money, 'Current salary is an amount in rupees'],
  expectedSalary: [money, 'Expected salary is an amount in rupees'],
  noticeDays: [(v) => count(v, 365), 'Notice period is days, 0 to 365'],
  location: [(v) => input.text(v, 120), 'Enter the location'],
  stage: [(v) => input.oneOf(CANDIDATE_STAGES, v) || undefined, 'Choose the stage'],
  recruiterName: [(v) => input.text(v, 100), 'Enter the recruiter'],
  nextFollowUp: [input.day, 'Enter a valid follow-up date'],
  notes: [(v) => input.longText(v, 2000), 'Enter the notes'],
};
// Joined (TRP) is set only when the employee is made from an accepted offer (Final Round & Offers).
const stageProblem = (from, to) => {
  if (!to || to === from) return '';
  if (to === 'Joined (TRP)') return 'A candidate joins from Final Round & Offers ("Create employee and start TRP")';
  if (from === 'Joined (TRP)') return 'This candidate has joined; their stage cannot change';
  return '';
};
const readCandidate = (body, { creating = false, current = null } = {}) => {
  const { value, error } = readFields(body, CANDIDATE_FIELDS, { required: creating ? [['name', 'Enter the name'], ['phone', 'Enter the phone number']] : [] });
  if (error) return { error };
  if (!creating && value.name !== undefined && !value.name) return { error: 'Enter the name' };
  if (!creating && value.phone !== undefined && !value.phone) return { error: 'Enter the phone number' };
  const problem = stageProblem(current?.stage || 'New', value.stage);
  if (problem) return { error: problem };
  return { value };
};

// One step along the pipeline (← / →): through the nine main stages only.
const movedStage = (stage, step) => {
  const at = PIPELINE_STAGES.indexOf(stage);
  if (at === -1) return { error: `${stage} is not on the pipeline. Choose the stage on the candidate's page.` };
  const next = PIPELINE_STAGES[at + (step > 0 ? 1 : -1)];
  if (!next) return { error: step > 0 ? 'This is the last stage' : 'This is the first stage' };
  const problem = stageProblem(stage, next);
  return problem ? { error: problem } : { stage: next };
};

// A call: what it changes on the candidate (the sample's rules).
const readCall = (body = {}, today) => {
  const outcome = input.oneOf(CALL_OUTCOMES, body.outcome);
  if (!outcome) return { error: 'Choose the outcome of the call' };
  const date = input.day(body.date) ?? undefined;
  if (date === undefined) return { error: 'Enter a valid call date' };
  if (date && date > today) return { error: 'The call date cannot be in the future' };
  const next = input.day(body.nextFollowUp);
  if (next === undefined) return { error: 'Enter a valid next follow-up date' };
  if (next && next < (date || today)) return { error: 'The next follow-up cannot be before the call' };
  return { value: { date: date || today, outcome, note: input.longText(body.note, 1000), nextFollowUp: outcome === 'Not interested' ? '' : next } };
};
const stageAfterCall = (stage, outcome) => {
  if (stage === 'Joined (TRP)') return stage;
  if (outcome === 'Connected: interested' && ['New', 'Contacted'].includes(stage)) return 'Interested';
  if (outcome === 'Not interested') return 'Dropped';
  if (stage === 'New') return 'Contacted';
  return stage;
};

// The pre-interview form: answers by key, numbers checked. Also the candidate fields it fills.
const readPreForm = (body = {}) => {
  const answers = [];
  const fill = {};
  for (const field of PRE_FIELDS) {
    const raw = body[field.key];
    if (raw === undefined || raw === null || String(raw).trim() === '') continue;
    let value = field.type === 'area' ? input.longText(raw, 1000) : input.text(raw, 300);
    if (field.type === 'number') {
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 0) return { error: `${field.label}: enter a number` };
      value = String(n);
    }
    if (field.type === 'select' && !field.options.includes(value)) return { error: `${field.label}: choose one of the options` };
    answers.push({ key: field.key, label: field.label, value });
  }
  const num = (key) => { const a = answers.find((x) => x.key === key); return a ? Number(a.value) : undefined; };
  if (num('yrs') !== undefined) { if (num('yrs') > 60) return { error: 'Total experience: 60 years at most' }; fill.experienceYears = Math.round(num('yrs') * 10) / 10; }
  if (num('cc') !== undefined) fill.currentSalary = Math.round(num('cc'));
  if (num('ec') !== undefined) fill.expectedSalary = Math.round(num('ec'));
  if (num('np') !== undefined) { if (num('np') > 365) return { error: 'Notice period: 365 days at most' }; fill.noticeDays = Math.round(num('np')); }
  return { answers, fill };
};
const stageAfterPreForm = (stage) => (['New', 'Contacted', 'Interested'].includes(stage) ? 'Pre-form done' : stage);

// ---------- counts ----------
const isFollowUpDue = (candidate, today) => Boolean(candidate.nextFollowUp && candidate.nextFollowUp <= today && FOLLOW_UP_STAGES.includes(candidate.stage));
const idOf = (value) => (value ? String(value._id || value) : '');

// The counts on each request card.
const requestPipeline = (request, posts, candidates) => {
  const id = idOf(request);
  const mine = candidates.filter((c) => idOf(c.request) === id);
  return {
    posts: posts.filter((p) => idOf(p.request) === id).length,
    livePosts: posts.filter((p) => idOf(p.request) === id && p.status === 'Live').length,
    applicants: mine.length,
    interviewing: mine.filter((c) => INTERVIEW_STAGES.includes(c.stage)).length,
    offers: mine.filter((c) => c.stage === 'Offer').length,
    joined: mine.filter((c) => c.stage === 'Joined (TRP)').length,
  };
};
const openPositionsOf = (requests) => requests.filter((r) => ['Approved', 'Open'].includes(r.status)).reduce((sum, r) => sum + Math.max(Number(r.positions || 0) - Number(r.filled || 0), 0), 0);

// Which channel works: posts and their cost, candidates by source, how far they got.
const channelPerformance = (posts, candidates) => {
  const channels = [...new Set([...CHANNELS, ...posts.map((p) => p.channel), ...candidates.map((c) => c.source)].filter(Boolean))];
  return channels.map((channel) => {
    const ps = posts.filter((p) => p.channel === channel);
    const cs = candidates.filter((c) => c.source === channel);
    const cost = ps.reduce((sum, p) => sum + Number(p.cost || 0), 0);
    const joined = cs.filter((c) => c.stage === 'Joined (TRP)').length;
    return {
      channel, posts: ps.length, cost, candidates: cs.length, interviewed: cs.filter((c) => INTERVIEWED_STAGES.includes(c.stage)).length, joined,
      costPerCandidate: cs.length && cost ? Math.round(cost / cs.length) : null,
      costPerHire: joined && cost ? Math.round(cost / joined) : null,
    };
  }).filter((row) => row.posts || row.candidates);
};

// The journey counts this module gives (services/journey.js).
const journeyOf = ({ requests, posts, candidates, today }) => {
  const live = posts.filter((p) => p.status === 'Live');
  return {
    openPositions: openPositionsOf(requests),
    toApprove: requests.filter((r) => r.status === 'Planned').length,
    livePosts: live.length,
    notPosted: requests.filter((r) => ['Approved', 'Open'].includes(r.status) && !live.some((p) => idOf(p.request) === idOf(r))).length,
    activeCandidates: candidates.filter((c) => ACTIVE_STAGES.includes(c.stage)).length,
    followUpsDue: candidates.filter((c) => isFollowUpDue(c, today)).length,
  };
};

// Replacements suggested for people whose exit is in progress (no open request for the same role yet).
const replacementSuggestions = (exits, requests) => {
  const live = new Set(requests.filter((r) => ['Planned', 'Approved', 'Open'].includes(r.status)).map((r) => String(r.role).toLowerCase()));
  return exits.filter((x) => x.role && !live.has(String(x.role).toLowerCase())).map((x) => ({
    role: x.role, roleFamily: x.roleFamily || 'other', department: x.department || roleFamilyOf(x.roleFamily).department || '', positions: 1,
    reason: `Replacement for ${x.name} (exit in progress)`,
  }));
};

const defaultFollowUp = (today) => addDays(today, 1);

module.exports = {
  INTERVIEW_STAGES, ACTIVE_STAGES, INTERVIEWED_STAGES, FOLLOW_UP_STAGES, POST_STATUSES, AD_STATUSES, PRIORITIES, CALL_OUTCOMES, PRE_FIELDS, DEFAULT_JDS,
  clockText, hoursText, jobPostText, adCopyText,
  readRequest, readJd, pdfFileName, readPost, readAd, readCandidate, stageProblem, movedStage, readCall, stageAfterCall, readPreForm, stageAfterPreForm,
  isFollowUpDue, requestPipeline, openPositionsOf, channelPerformance, journeyOf, replacementSuggestions, defaultFollowUp, idOf,
};
