// The count sheet of a day or a report: every kind of work on its own row, with how much there was to do today, how
// much of it is done, what is left and the percent ("Follow-ups 5 of 10, 50%"), and the same for work left over from
// earlier days. It is made from what the report already holds (the lines of done work, the open work), so the sheet and
// the detailed report always agree. Pure rules (no database) so they are tested (sheet.test.js).
//
//   row = { key, label, page, order, tracked, todo, done, left, pct, oldDone, oldLeft }
//     tracked   the CRM knows how much of this work is still open, so "done of how many" can be said
//     todo      today's work: done + left (null when it is not tracked, or the open work was not kept)
//     done      done of today's work (for work that is not tracked: everything done)
//     left      still open: planned for today, or open with no date
//     oldDone   work of an earlier day that was done today        oldLeft   work of an earlier day still open
const { ROLES } = require('../constants/roles');
const { STAGES } = require('../utils/medicineJobFlow');
const { partsOf, routineDone } = require('./rules');
const { dayOf } = require('./time');

const PO = '/admin/purchase-orders';
const CARE = '/admin/care-schedule';
const EXPLAIN = '/admin/medicine-explanations';
const JOBS = '/admin/medicine-jobs';
const REQUESTS = '/admin/medicine-requests';
const MADE = '/admin/medicine-made';
const STEP_PAGES = [JOBS, REQUESTS, MADE];

// done: lines of metrics.js, whole ('pcc.history') or only some of their records ({ key, tag | notTag | what }).
// open: pages of the open work, whole ('/admin/payments') or only some items ({ page, step | code | detail | notDetail }).
const row = (key, label, done = [], open = []) => ({ key, label, done, open });
const session = (tag) => ({ key: 'pcc.sessions', tag });
const anyStep = (step) => STEP_PAGES.map((page) => ({ page, step }));

// Each team's work that has both sides: what was done and what is still open. Work that is only counted when done
// (calls, bookings ...) needs no row here: every line that is left gets its own row, in the order of the report.
const TEAM_ROWS = {
  [ROLES.ASSISTANT_DOCTOR]: [
    row('fu', 'Follow-ups', [session('follow-up')], [{ page: CARE, code: 'FU' }, '/admin/followups']),
    row('fs', 'Family sessions', [session('family session')], [{ page: CARE, code: 'FS' }, '/admin/family-sessions']),
    row('fcf', 'Foundation sessions', [session('foundation session')], [{ page: CARE, code: 'FCF' }]),
    row('dt', 'Progress trackers', [session('progress tracker')], [{ page: CARE, code: 'DT' }]),
    row('qf', 'Query follow-up sessions', [session('query follow-up')], [{ page: CARE, code: 'QF' }]),
    row('care', 'Other care sessions', ['pcc.sessions'], [CARE]),
    row('explain', 'Medicine explanations', ['pcc.explanations'], [{ page: EXPLAIN, notDetail: /start date/i }]),
    row('start', 'Treatment start dates', ['pcc.started'], [{ page: EXPLAIN, detail: /start date/i }]),
    row('queries', 'Patient queries', ['pcc.answers', 'pcc.queryFollowUps', 'pcc.queryClosed'], ['/admin/patient-queries']),
  ],
  [ROLES.POST_COUNSELOR]: [
    row('decisions', 'Decisions (bought / not bought)', ['pc.outcomes'], ['/admin/post-counseling-patients']),
    row('po', 'Purchase orders', ['pc.pos'], [PO]),
    row('notBought', 'Not-bought follow-ups', ['pc.followUps'], ['/admin/package-not-bought']),
  ],
  [ROLES.IN_TRANSIT]: [
    row('po', 'Purchase order steps', ['it.poDetails', 'it.poPayment', 'it.poRejected', 'it.medicineRequested'], [PO]),
    row('payments', 'Payments to verify', ['it.payVerified'], ['/admin/payments', '/admin/patient-approvals']),
    row('calls', 'Follow-up calls to patients', ['it.calls'], ['/admin/transit-follow-ups']),
    row('release', 'Medicine release requests', ['it.releaseAsked'], anyStep(['release-transit'])),
    row('courier', 'Courier / porter dispatch', [{ key: 'it.dispatched', notTag: 'pickup' }], ['/admin/courier']),
    row('pickup', 'Self pickups handed over', [{ key: 'it.dispatched', tag: 'pickup' }], ['/admin/self-pickup-schedule']),
  ],
};
// The fulfilment steps, for whoever works them: a row shows only where there is something on it.
const RELEASE_STEPS = ['release-requested', 'release-accepted'];
const stageStepKeys = (stage, index) => [`stage-${index}`, ...(stage.key === 'accept' ? ['requested'] : stage.key === 'prepare' ? ['in_process'] : stage.key === 'release' ? RELEASE_STEPS : [])];
const JOB_ROWS = [
  ...STAGES.map((stage, index) => row(`job.${stage.key}`, stage.label, [{ key: 'md.steps', tag: stage.label }, ...(stage.key === 'final' ? ['pcc.finalCheck'] : [])], anyStep(stageStepKeys(stage, index)))),
  row('job.hold', 'Medicines on hold to answer', [], anyStep(['hold'])),
  row('job.returned', 'Requests sent back to correct', [], anyStep(['returned'])),
  row('job.box', 'Medicine boxes to receive', [], anyStep(['box'])),
];
const COMMON_ROWS = [row('enquiries', 'Enquiries', [{ key: 'enq.work', what: ['Enquiry solved', 'Enquiry given to another person'] }], ['/admin/enquiries'])];
// What is left of a line after its rows took their records.
const REST_LABEL = { 'enq.work': 'Other enquiry updates', 'md.steps': 'Other medicine steps' };

// The step an open item waits on. Reports kept before the step's own key was stored have only its title.
const STEP_TITLES = {
  'On hold — question to answer': 'hold', 'Sent back — correct the request': 'returned', 'Receive the medicine box': 'box', 'Request medicine release': 'release-transit',
  'Medicine release overdue — cancel or extend': 'release-transit', 'Release requested — check payment and accept': 'release-requested', 'Release the medicine': 'release-accepted',
  'Accept the medicine request': 'requested', 'Prepare the medicine (being made)': 'in_process',
};
const stepOf = (i) => {
  if (i.stepKey) return i.stepKey;
  if (!i.step) return '';
  if (STEP_TITLES[i.step]) return STEP_TITLES[i.step];
  const index = STAGES.findIndex((s) => i.step === `${s.n}. ${s.label}`);
  return index >= 0 ? `stage-${index}` : i.step;
};
// The kind of a Care Schedule session, from its code in the item's text ("... · FU-02 (day 20) · ...").
const codeOf = (i) => (/\b(FCF|FU|FS|DT|QF)-\d+/.exec(i.detail || '') || [])[1] || '';
const fits = (match, i) => {
  const m = typeof match === 'string' ? { page: match } : match;
  return i.page === m.page && (m.title === undefined || (i.step || '') === m.title) && (!m.step || m.step.includes(stepOf(i))) && (!m.code || codeOf(i) === m.code) && (!m.detail || m.detail.test(i.detail || '')) && (!m.notDetail || !m.notDetail.test(i.detail || ''));
};

// The kinds of a line's records. A line kept before the kinds were stored is counted from its listed records.
const kindsOf = (line, day) => {
  if (Array.isArray(line.parts)) return line.parts;
  const listed = partsOf(line.items || [], day);
  const rest = (line.count || 0) - listed.reduce((sum, p) => sum + p.n, 0);
  return rest > 0 ? [...listed, { tag: '', what: '', n: rest, old: 0 }] : listed;
};
const has = (list, value) => [].concat(list).includes(value);
const wants = (source, part) => (!source.tag || has(source.tag, part.tag)) && (!source.notTag || !has(source.notTag, part.tag)) && (!source.what || has(source.what, part.what));

const percent = (done, todo) => (todo > 0 ? Math.round((done / todo) * 100) : null);
// Is this done record work that the CRM also lists while it is open (so it was "to do" until it was done)?
const isPairedWork = (role, r) => [...(TEAM_ROWS[role] || []), ...JOB_ROWS, ...COMMON_ROWS].some((spec) => spec.open.length > 0
  && spec.done.map((s) => (typeof s === 'string' ? { key: s } : s)).some((source) => source.key === r.key && wants(source, { tag: r.tag || '', what: r.what || '' })));
// The day in one line: today's work done of how many, what is left over from before, and the work that is only
// counted (`other`: every row without a "to do", also the paired work of a report that does not hold its open work).
const totalOf = (rows) => {
  const counted = rows.filter((r) => r.todo !== null);
  const sum = (list, key) => list.reduce((n, r) => n + (r[key] || 0), 0);
  const todo = sum(counted, 'todo'); const done = sum(counted, 'done');
  return { todo, done, left: sum(counted, 'left'), pct: percent(done, todo), oldDone: sum(rows, 'oldDone'), oldLeft: sum(counted, 'oldLeft'), other: sum(rows.filter((r) => r.todo === null && r.key !== 'line.phone.calls'), 'done') };
};
const dayOfDue = (due) => (/^\d{4}-\d{2}-\d{2}$/.test(String(due || '')) ? due : dayOf(due));

// The rules of this file, counted up when they change: a sheet kept under older rules is made again where it can be.
const SHEET_RULES = 2;

// body: { role, day, numbers, pending, routine, work, tasks }. `pending` is the open work with its whole list
// ({ list: [{ group, page, step, stepKey, detail }], more: [{ page, step, stepKey, n }] }), or null when it was not kept.
const sheetOf = ({ role, day, numbers = [], pending = null, routine = [], work = [], tasks = null }) => {
  const lines = numbers.filter((n) => n.group !== 'due' && !n.noLog);
  const kinds = new Map(lines.filter((n) => !n.unavailable).map((n) => [n.key, kindsOf(n, day).map((p) => ({ ...p, free: true }))]));
  const open = pending?.list ? [...pending.list.map((i) => ({ ...i, n: 1, free: true })), ...(pending.more || []).map((m) => ({ ...m, group: 'nodate', free: true }))] : null;
  const rows = [];
  const add = (spec, order, extra = {}) => {
    const tracked = spec.open.length > 0;
    let all = 0; let old = 0;
    for (const source of spec.done.map((s) => (typeof s === 'string' ? { key: s } : s))) {
      for (const part of kinds.get(source.key) || []) if (part.free && wants(source, part)) { part.free = false; all += part.n; old += part.old; }
    }
    const count = { today: 0, before: 0 };
    if (open && tracked) for (const i of open) if (i.free && spec.open.some((m) => fits(m, i))) { i.free = false; count[i.group === 'before' ? 'before' : 'today'] += i.n; }
    const known = tracked && Boolean(open);
    const done = tracked ? all - old : all;
    if (!all && !count.today && !count.before) return;
    rows.push({
      key: spec.key, label: spec.label, page: extra.page || '', order, tracked,
      todo: known ? done + count.today : null, done, left: known ? count.today : null, pct: known ? percent(done, done + count.today) : null,
      oldDone: tracked ? old : 0, oldLeft: known ? count.before : null,
    });
  };
  [...(TEAM_ROWS[role] || []), ...JOB_ROWS, ...COMMON_ROWS].forEach((spec, index) => add(spec, index));
  // Every other line of done work: its own row, in the order of the report.
  lines.forEach((line, index) => {
    const left = (kinds.get(line.key) || []).filter((p) => p.free);
    const partly = left.length && (kinds.get(line.key) || []).some((p) => !p.free);
    if (left.length) add(row(`line.${line.key}`, partly ? REST_LABEL[line.key] || `${line.label} (other)` : line.label, [line.key]), 300 + index);
  });
  // Every other page of open work: its own row, named by the page (and its step).
  if (open) {
    const pages = new Map(open.filter((i) => i.free).map((i) => [`${i.page}|${i.step || ''}`, { page: i.page, title: i.step || '' }]));
    [...pages].forEach(([id, { page, title }], index) => add(row(`open.${id}`, title, [], [{ page, title }]), 600 + index, { page }));
  }

  // The work this system keeps itself: the checklist, the given tasks, the extra work written down by hand.
  if (routine.length) { const done = routine.filter(routineDone).length; rows.push({ key: 'routine', label: 'Daily checklist', page: '', order: 900, tracked: true, todo: routine.length, done, left: routine.length - done, pct: percent(done, routine.length), oldDone: 0, oldLeft: 0 }); }
  if (tasks) {
    const finished = tasks.done || []; const waiting = tasks.openList || [];
    const lateDone = finished.filter((t) => t.dueAt && dayOfDue(t.dueAt) < day).length; const done = finished.length - lateDone;
    const left = waiting.filter((t) => t.dueAt && dayOfDue(t.dueAt) === day).length; const oldLeft = waiting.filter((t) => t.dueAt && dayOfDue(t.dueAt) < day).length;
    if (finished.length || left || oldLeft) rows.push({ key: 'tasks', label: 'Given tasks', page: '', order: 910, tracked: true, todo: done + left, done, left, pct: percent(done, done + left), oldDone: lateDone, oldLeft });
  }
  if (work.length) rows.push({ key: 'extra', label: 'Extra work, outside the CRM', page: '', order: 920, tracked: false, todo: null, done: work.length, left: null, pct: null, oldDone: 0, oldLeft: null });

  rows.sort((a, b) => a.order - b.order);
  return {
    rows,
    total: totalOf(rows),
    rules: SHEET_RULES,
    pendingKnown: Boolean(open),
    unread: pending?.unread || [],
    unavailable: numbers.filter((n) => n.unavailable && n.group !== 'due').map((n) => n.label),
  };
};

// The open work a report keeps is all of it, unless its list was cut (a very long list) or a page gave only a count.
// The open work of a report taken late (late.js) also names work that was done since: its sheet is never made again.
const wholeOpen = (p) => Boolean(p?.list) && !p.late && !p.unlisted && p.list.length === (p.today || 0) + (p.before || 0) + (p.nodate || 0);
// The sheet of a kept report (r: role, day, numbers, routine, work, tasks, pending, sheet). The one kept with it while
// the rules are the same; else it is made again from what the report holds.
const keptSheet = (r) => {
  if (r.sheet?.rules === SHEET_RULES) return r.sheet;
  const whole = wholeOpen(r.pending);
  // Made from more open work than the report still lists: it cannot be made again, so it stays as it is.
  if (r.sheet?.pendingKnown && !whole) return { ...r.sheet, rules: SHEET_RULES };
  return sheetOf({ role: r.role, day: r.day, numbers: r.numbers || [], routine: r.routine || [], work: r.work || [], tasks: r.tasks || null, pending: whole ? r.pending : null });
};

module.exports = { sheetOf, keptSheet, wholeOpen, SHEET_RULES, TEAM_ROWS, JOB_ROWS, stepOf, codeOf, isPairedWork, totalOf, percent };
