// What the CRM fills in a follow-up / family session form (the `from` keys of careTemplates/blocks.js): the patient,
// the medicine record, the open issues and the other sessions of the schedule. Built when the form is opened.
const mongoose = require('mongoose');
const C = require('./careSchedule');

const dbUp = () => mongoose.connection.readyState === 1;
const fmt = (day) => (day ? new Date(`${day}T00:00:00Z`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');
const fmtAt = (value) => (value ? new Date(value).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '');
const NONE = 'CRM में दर्ज नहीं';
const STATUS_TEXT = { pending: 'Pending (time not set)', scheduled: 'Scheduled', completed: 'Completed', missed: 'Missed by parents', cancelled: 'Cancelled' };
const componentDetailsOf = (stage) => {
  const selected = new Set(stage?.delivery?.components || []);
  const { COMPONENTS } = require('./postCounselingRecord');
  const rows = COMPONENTS.filter((component) => selected.has(component.key));
  return {
    labels: rows.map((component) => component.label).join(', '),
    details: rows.map((component) => `${component.label} — ${component.scope}`).join('\n'),
    therapy: rows.filter((component) => /sensory|therapy/i.test(component.label)).map((component) => component.label).join(', '),
  };
};

// The prescription slots of the forms (M1 ... M6) from the formulation sheet lines of the medicine job.
const slotOf = (line) => {
  const key = String(line.key || '');
  if (key === 'shivaLeh') return 'M2';
  if (key === 'mix') return 'M3';
  if (key === 'sirup') return 'M4';
  if (key === 'nasya') return 'M5';
  if (key === 'oil' || key === 'abhyang') return 'M6';
  if (/खाली पेट|empty/i.test(String(line.when || '')) || /ghrit/i.test(key)) return 'M1';
  return '';
};
const prescriptionOf = (formulation) => {
  const lines = (formulation?.lines || []).filter((line) => line && line.packed !== false);
  const med = {};
  lines.forEach((line) => {
    const slot = slotOf(line);
    if (slot) med[slot] = [med[slot], line.label].filter(Boolean).join(' + ');
  });
  const text = lines.map((line) => [line.label, line.when ? `(${line.when})` : '', line.dose ? `— ${String(line.dose).slice(0, 140)}` : ''].filter(Boolean).join(' ')).join('\n');
  return { med, text };
};

// The open issues of the patient: the unresolved rows of every earlier task register, the open doctor requests.
const openIssuesOf = (sessions, advice, current) => {
  const rows = [];
  sessions.filter((s) => String(s._id) !== String(current._id) && s.form?.answers).forEach((s) => {
    (Array.isArray(s.form.answers.tasks) ? s.form.answers.tasks : []).forEach((task, i) => {
      if (task && task.issue && task.status !== 'Resolved') rows.push(`${s.code}-T${i + 1}: ${task.issue}${task.owner ? ` → ${task.owner}` : ''}${task.due ? ` (due ${task.due})` : ''} [${task.status || 'Open'}]`);
    });
  });
  advice.filter((a) => !a.resolvedAt).forEach((a) => rows.push(`Doctor advice ${a.status === 'requested' ? 'awaited' : 'given, not closed'}: ${String(a.query || '').slice(0, 120)}`));
  return rows.join('\n');
};

// Agreed home actions of a family session (its 'homeActions' table: rows a1, a2 in FS-01 / 02 / 03).
const actionsOf = (session) => {
  const table = session?.form?.answers?.homeActions;
  if (!table || typeof table !== 'object') return '';
  return Object.values(table).map((cells, i) => {
    const c = cells && typeof cells === 'object' ? cells : {};
    if (!String(c.activity || '').trim()) return '';
    const who = c.person || c.caregiver || '';
    return `Action ${String(i + 1).padStart(2, '0')}: ${c.activity}${c.frequency ? ` · ${c.frequency}` : ''}${who ? ` (${who})` : ''}`;
  }).filter(Boolean).join('\n');
};

// An answer of an earlier form as text (the "ans:" keys): choices joined, a table one row per line ("row: a · b").
const answerText = (value, labels = {}) => {
  if (value == null || value === false) return '';
  if (value === true) return 'Yes';
  if (typeof value === 'string' || typeof value === 'number') return String(value).trim();
  if (Array.isArray(value)) {
    if (value.every((v) => v == null || typeof v !== 'object')) return value.filter((v) => v != null && String(v).trim()).join(', ');
    return value.map((v) => answerText(v)).filter(Boolean).join('\n');
  }
  if (typeof value === 'object') {
    return Object.entries(value).map(([key, cell]) => {
      const text = cell && typeof cell === 'object' && !Array.isArray(cell)
        ? Object.values(cell).map((v) => answerText(v)).filter(Boolean).join(' · ')
        : answerText(cell);
      return text ? `${labels[key] ? `${labels[key]}: ` : ''}${text}` : '';
    }).filter(Boolean).join('\n');
  }
  return '';
};
// The value of an "ans:CODE:blockId" / "ans:CODE:blockId.rowId" key (CODE may be "A|B": the first one answered) from
// the phase's sessions (their saved forms; row labels from the form each was filled on).
const answerOf = (from, byCode) => {
  const [, codes = '', path = ''] = String(from).split(':');
  const [blockId, rowId] = path.split('.');
  for (const code of codes.split('|')) {
    const session = byCode.get(code);
    const value = session?.form?.answers?.[blockId];
    if (value == null) continue;
    let template = null;
    try { template = require('../careTemplates').templateForSession(session); } catch (error) { template = null; }
    const block = (template?.sections || []).flatMap((section) => section.blocks || []).find((b) => b.id === blockId);
    const labels = Object.fromEntries((Array.isArray(block?.rows) ? block.rows : []).map((r) => [r.id, r.label]));
    const text = rowId ? answerText(value?.[rowId]) : answerText(value, labels);
    if (text) return text;
  }
  return '';
};
const priorAnswerOf = (from, byCode, current) => {
  const code = String(from).split(':')[1];
  const previous = byCode.get(code);
  if (!previous || String(previous._id) === String(current._id) || !previous.form?.answers) return '';
  if (previous.completedAt && current.callAt && new Date(previous.completedAt) > new Date(current.callAt)) return '';
  return answerOf(from, byCode);
};
// The "from" keys a template uses.
const fromKeysOf = (template) => (template?.sections || []).flatMap((section) => (section.blocks || []).flatMap((b) => [b.from, ...(Array.isArray(b.rows) ? b.rows : []).map((r) => r.from)])).filter(Boolean);

const buildContext = async (session, user, template = null) => {
  const Patient = require('../models/Patient');
  const CareSession = require('../models/CareSession');
  const patient = dbUp() ? await Patient.findById(session.patient)
    .select('patientName patientCode age guardianName relativeName number category stages.number stages.age stages.purchaseOrder stages.transit.medicineStartDate stages.transit.explanationCompletedAt stages.transit.explanationCompletedByName stages.carePlan stages.poPaper stages.notes stages.delivery.components')
    .lean() : null;
  const stage = (patient?.stages || []).find((s) => s.number === session.phase) || {};
  const [sessions, job, advice] = dbUp() ? await Promise.all([
    CareSession.find({ patient: session.patient, phase: session.phase }).select('code kind day title status targetDate callAt completedAt closed form').sort({ completedAt: 1, day: 1, _id: 1 }).lean(),
    require('../models/MedicineJob').findOne({ patient: session.patient, phase: session.phase, formulation: { $ne: null } }).sort({ createdAt: -1 }).select('formulation').lean(),
    require('../models/AdviceRequest').find({ patient: session.patient, resolvedAt: null }).select('query status resolvedAt').lean(),
  ]) : [[], null, []];
  const byCode = new Map(sessions.map((s) => [s.code, s]));
  const { med, text } = prescriptionOf(job?.formulation);
  const components = componentDetailsOf(stage);
  const start = stage.transit?.medicineStartDate ? C.dayOf(stage.transit.medicineStartDate) : '';
  const plan = stage.carePlan || {};
  const covered = C.coveredDays(plan.parts || []);
  const last = (plan.parts || [])[(plan.parts || []).length - 1];
  const supplyEnd = last ? C.addDays(last.startDate, Number(last.days || 0)) : '';
  const parentName = patient?.guardianName || patient?.relativeName || '';
  const age = stage.age || patient?.age || '';
  const due = C.dueDayOf(session);
  const values = {
    sessionRef: `${session.code} · ${String(session._id).slice(-6).toUpperCase()}`,
    patientCode: patient?.patientCode || session.patientCode || '',
    today: fmt(C.dayOf(new Date())),
    counsellor: user?.name || '',
    patientName: patient?.patientName || session.patientName || '',
    childAge: age,
    parentName,
    patientNameAge: [patient?.patientName, age].filter(Boolean).join(' / '),
    patientNameStart: [patient?.patientName, start ? fmt(start) : ''].filter(Boolean).join(' / '),
    treatmentStart: start ? fmt(start) : '',
    dueDate: fmt(due),
    prescription: text,
    medicineSchedule: text,
    explanation: stage.transit?.explanationCompletedAt ? `Completed${stage.transit.explanationCompletedByName ? ` (${stage.transit.explanationCompletedByName})` : ''}` : 'Pending',
    pendingComplaint: advice.length ? `Yes — ${advice.length} open doctor quer${advice.length === 1 ? 'y' : 'ies'}` : 'No',
    openIssues: openIssuesOf(sessions, advice, session),
    nextDispatch: supplyEnd ? `Medicine in hand till ${fmt(supplyEnd)}${covered < C.PHASE_DAYS ? ` (next supply needed for the remaining ${C.PHASE_DAYS - covered} days)` : ''}` : '',
    journeyGoal: '', journeyPurpose: '', goals: '', trackerSummary: '',
    homeTherapy: actionsOf([...sessions].filter((s) => s.code.startsWith('FS') && s.status === 'completed').pop()),
    issuedPapers: (job?.formulation?.papers || []).map((p) => (typeof p === 'string' ? p : p?.label || p?.name || '')).filter(Boolean).join(', '),
    selectedComponents: components.labels,
    componentDetails: components.details,
    selectedTherapy: components.therapy,
    selectedDietPlan: '',
    selectedMarma: '',
    doctorInterimActivity: '',
    medicineDeliveryStatus: stage.transit?.explanationCompletedAt ? 'Medicine explanation completed' : 'Medicine explanation pending',
    clinicalConcerns: stage.poPaper?.values?.problem || stage.poPaper?.values?.complaint || stage.notes || '',
    initialConcerns: stage.poPaper?.values?.problem || '',
    doctorAssessment: stage.poPaper?.values?.diagnosis || '',
    sessionStaff: [fmt(due), session.assigneeName || session.ownerName].filter(Boolean).join(' · '),
  };
  // The doctor's additional component (post-counselling record): row 08 of the FCF-01 table and the FCF-08 page.
  values.doctorComponent = session.kind === 'foundation' && patient ? await require('./careService').doctorComponentOf({ stage }) : '';
  Object.entries(med).forEach(([slot, name]) => { values[`med:${slot}`] = name; });
  ['M1', 'M2', 'M3', 'M4', 'M5', 'M6'].forEach((slot) => { if (!values[`med:${slot}`] && job?.formulation) values[`med:${slot}`] = 'Not Prescribed'; });
  // The foundation sessions' status, one per line (FCF-07 / FS-01 staff preparation); FCF-08 only when the phase has it.
  const foundation = [...C.PLAN.filter((item) => item.kind === 'foundation'), ...(byCode.has(C.DOCTOR_DAY.code) ? [C.DOCTOR_DAY] : [])].map((item) => {
    const s = byCode.get(item.code);
    const state = !s ? 'Not scheduled' : C.notApplicable(s) ? 'Not applicable' : STATUS_TEXT[s.status] || s.status;
    const day = s ? C.dueDayOf(s) : '';
    return `${item.code} ${item.title.replace(/^Foundation \d+ · /, '')}: ${state}${day ? ` (${fmt(day)})` : ''}`;
  });
  values.foundationStatus = sessions.some((s) => s.kind === 'foundation') ? foundation.join('\n') : '';
  fromKeysOf(template).filter((from) => String(from).startsWith('ans:')).forEach((from) => { values[from] = priorAnswerOf(from, byCode, session); });
  // Every code of the plan, and the phase's sessions made on the earlier plan (FU-07, DT-03 ...).
  const codes = [...new Set([...C.PLAN.map((item) => item.code), ...sessions.map((s) => s.code)])];
  const sessionsInfo = Object.fromEntries(codes.map((code) => {
    const s = byCode.get(code);
    const day = s ? C.dueDayOf(s) : '';
    return [code, {
      status: s ? STATUS_TEXT[s.status] || s.status : 'Not scheduled (no medicine for this day yet)',
      date: day ? fmt(day) : '', at: s?.callAt ? fmtAt(s.callAt) : '',
      final: s?.form?.answers?.final || '', actions: s ? actionsOf(s) : '', scheduled: Boolean(s), done: s?.status === 'completed',
    }];
  }));
  return { values, sessions: sessionsInfo, none: NONE };
};

// The value of one `from` key ('status:FS-01', 'date:DT-01', 'med:M1', 'patientName' ...).
const valueOf = (context, from) => {
  const [kind, code] = String(from || '').split(':');
  if (code && context.sessions[code] && kind !== 'med') {
    const s = context.sessions[code];
    if (kind === 'status') return s.status;
    if (kind === 'date') return s.at || s.date;
    if (kind === 'statusDate') return [s.status, s.at || s.date].filter(Boolean).join(' — ');
    if (kind === 'finalOf') return s.final;
    if (kind === 'actions') return s.actions;
  }
  return context.values[from] ?? '';
};

module.exports = { buildContext, valueOf, prescriptionOf, slotOf, openIssuesOf, answerText, answerOf, priorAnswerOf, componentDetailsOf };
