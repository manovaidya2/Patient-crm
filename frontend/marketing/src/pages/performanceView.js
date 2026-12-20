// Performance OS from the supplied Business OS design. All view state and handlers
// are scoped to this mount. No prototype database, global events or login overrides.
import { performanceData } from './performanceData.js'
import { api } from '../api/client.js'
import { go } from '../components/ui.jsx'

export function mountPerformance(root, styles, data, userId, permissions, tab, personId, reload) {
  const user = data.people.find((p) => p._id === userId)
  if (!user) {
    root.textContent = 'This account is not in the active directory.'
    return
  }
  const store = performanceData(data, user)
  let active = true,
    preview = false,
    baseline
  const listen = (type, fn) => root.addEventListener(type, fn, { signal: controller.signal })
  const controller = new AbortController()
  const $ = (s, el) => (el || root).querySelector(s)
  const esc = (s) =>
    String(s == null ? '' : s).replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    )
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
  const MIN = 6e4,
    HOUR = 36e5,
    DAY = 864e5
  const inr = (v) => '₹' + Math.round(v).toLocaleString('en-IN')
  const fmtDT = (ms) =>
    new Date(ms).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
  const fmtD = (ms) => new Date(ms).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
  const pad = (n) => String(n).padStart(2, '0')
  const dkey = (ms) => {
    const d = new Date(ms)
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
  }
  const toLocalInput = (ms) => {
    const d = new Date(ms)
    return (
      d.getFullYear() +
      '-' +
      pad(d.getMonth() + 1) +
      '-' +
      pad(d.getDate()) +
      'T' +
      pad(d.getHours()) +
      ':' +
      pad(d.getMinutes())
    )
  }
  const toDateInput = (ms) => toLocalInput(ms).slice(0, 10)
  function dur(ms) {
    ms = Math.abs(ms)
    const m = Math.round(ms / MIN)
    if (m < 60) return m + 'm'
    const h = Math.floor(m / 60)
    if (h < 24) return h + 'h ' + (m % 60) + 'm'
    return Math.floor(h / 24) + 'd ' + (h % 24) + 'h'
  }
  function rng(seed) {
    return function () {
      seed |= 0
      seed = (seed + 0x6d2b79f5) | 0
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
  }
  const FL = { g: 'Green', a: 'Amber', r: 'Red', p: 'Pending' }
  const pill = (f, t) => '<span class="pill ' + f + '"><i></i>' + esc(t || FL[f]) + '</span>'
  const bar = (p, c) =>
    '<div class="bar" role="img" aria-label="' +
    Math.round(clamp(p, 0, 100)) +
    ' percent"><i class="' +
    (c || '') +
    '" style="width:' +
    clamp(p, 0, 100) +
    '%"></i></div>'
  const DIMS = [
    ['skill', 'New skill'],
    ['idea', 'Idea'],
    ['improvement', 'Strategy or improvement'],
    ['teaching', 'Teaching'],
    ['initiative', 'Beyond-role initiative'],
  ]
  const DIMN = Object.fromEntries(DIMS)
  const LEVELS = ['Auto nudge', 'Verbal coaching', 'Written notice', 'Final warning and 30-day plan', 'Exit review']
  const SYS = [
    ['employee', 'Employee'],
    ['manager', 'Manager'],
    ['hr', 'HR'],
    ['owner', 'Owner'],
  ]
  const DOC_URL = 'https://claude.ai/artifact/Xh5Lj2EUE4Tttsr4FEVjfH'

  /* ===== defaults ===== */
  const DEFAULT_SET = () => ({
    w: { K: 50, T: 15, O: 15, G: 10, B: 10 },
    workDays: [1, 2, 3, 4, 5, 6],
    graceMin: 60,
    amberBand: 10,
    gCap: 25,
    hikeMinPI: 60,
    minTenure: 6,
    deadline: '19:30',
    bands: [
      { min: 90, name: 'Outstanding', lo: 12, hi: 15 },
      { min: 75, name: 'Strong', lo: 8, hi: 11 },
      { min: 60, name: 'Meets expectations', lo: 3, hi: 5 },
      { min: 40, name: 'Needs improvement', lo: 0, hi: 0 },
      { min: 0, name: 'Critical', lo: 0, hi: 0 },
    ],
    slabs: [
      { min: 100, pct: 120 },
      { min: 85, pct: 100 },
      { min: 70, pct: 50 },
      { min: 0, pct: 0 },
    ],
    reviewDate: '',
  })
  const SRC = {
    task: 'Task completion on time',
    ratio: 'Daily numbers',
    sum: 'Daily numbers',
    avg: 'Daily numbers',
    rate: 'Daily numbers',
    team: 'Team task completion',
    manual: 'Entered by manager',
  }
  function KP(id, name, unit, dir, target, floor, w, mode, a, b) {
    return { id, name, unit, dir, target, floor, w, mode, a: a || null, b: b || null, src: SRC[mode] }
  }
  const TP = (title, freq, time, day, kpi) => ({ title, freq, time, day: day == null ? null : day, kpi: kpi || null })
  function mkRole(id, name, kras, metrics, tpls, kpis) {
    tpls.forEach((t, i) => {
      t.id = id + '_t' + (i + 1)
    })
    return { id, name, kras, metrics, tpls, kpis }
  }
  function mgrRole(id, name, kras, extra) {
    return mkRole(
      id,
      name,
      kras,
      [],
      [
        TP("Review yesterday's red flags and team reports", 'daily', '10:00', null, id + '4'),
        TP("Run the daily huddle and enter today's targets", 'daily', '10:15', null, id + '2'),
        TP('Weekly department review with the team', 'weekly', '16:00', 1, id + '2'),
        TP('Log feedback for at least two team members', 'weekly', '17:00', 5, id + '3'),
        TP('Hold 1:1s with every team member', 'weekly', '17:30', 6, id + '3'),
        TP('Review the monthly department scorecard and growth plans', 'monthly', '18:00', 28, id + '3'),
      ].concat(extra),
      [
        KP(id + '1', 'Team tasks completed on time', '%', 'higher', 90, 0, 30, 'team'),
        KP(id + '2', 'Huddles and reviews held on time', '%', 'higher', 100, 0, 25, 'task'),
        KP(id + '3', 'Feedback, 1:1s and growth reviews on time', '%', 'higher', 100, 0, 25, 'task'),
        KP(id + '4', 'Red flags reviewed the same morning', '%', 'higher', 95, 0, 20, 'task'),
      ],
    )
  }
  function mkRoles() {
    return [
      mkRole(
        'owner',
        'Owner',
        ['Company direction and OKRs', 'Final decisions on hikes, warnings and exits', 'Review of company numbers'],
        [],
        [
          TP('Weekly management review with all managers', 'weekly', '11:00', 1),
          TP('Monthly business review: scorecards, OKRs and incentives', 'monthly', '18:00', 28),
        ],
        [],
      ),
      mkRole(
        'hr',
        'HR',
        ['Review cycle', 'Hiring', 'Compliance', 'Retention'],
        [],
        [
          TP('Update the hiring tracker and attendance sheet', 'daily', '18:00', null, 'hr3'),
          TP('Check the review calendar and schedule 1:1s that are due', 'weekly', '11:00', 1, 'hr1'),
          TP('Verify the evidence on every warning issued this week', 'weekly', '17:00', 5, 'hr2'),
          TP('Lock monthly scorecards and prepare the incentive sheet', 'monthly', '18:00', 28, 'hr1'),
          TP('Check readiness for the quarterly review', 'monthly', '18:00', 25, 'hr1'),
        ],
        [
          KP('hr1', 'Review-cycle tasks done on time', '%', 'higher', 100, 0, 30, 'task'),
          KP('hr2', 'Warnings backed by complete evidence', '%', 'higher', 100, 0, 25, 'task'),
          KP('hr3', 'Hiring tracker and attendance updated daily', '%', 'higher', 95, 0, 20, 'task'),
          KP('hr4', 'Regretted attrition (annual)', '%', 'lower', 5, 15, 25, 'manual'),
        ],
      ),
      mgrRole(
        'opsmgr',
        'Operations manager',
        [
          'Team delivery across reception, care, medicine, courier and accounts',
          'Operating rhythm',
          'People development',
          'Escalations and process quality',
        ],
        [TP('Check the pending medicine and courier queue before closing', 'daily', '18:30')],
      ),
      mgrRole(
        'salesmgr',
        'Sales manager',
        ['Lead response and follow-up discipline', 'Conversion', 'Operating rhythm', 'People development'],
        [
          TP('Reassign stuck or unattended leads', 'daily', '12:00'),
          TP('Review lead response and follow-up discipline for the day', 'daily', '18:30'),
        ],
      ),
      mgrRole(
        'mktlead',
        'Marketing lead',
        ['Lead volume and cost', 'Campaign quality', 'Operating rhythm', 'People development'],
        [TP("Review spend against cost per lead and approve the next day's budget", 'daily', '18:00')],
      ),
      mkRole(
        'counselor',
        'Counselor (sales)',
        ['Lead response', 'Lead quality', 'Conversion', 'Follow-up discipline', 'CRM hygiene'],
        [
          ['new_leads', 'Leads assigned today', 14],
          ['called_30', 'Leads called within 30 minutes'],
          ['connected', 'Qualified conversations (connected call over 1 minute)'],
          ['tagged', 'Leads fully tagged (decision maker, intent, paying capacity)'],
          ['fu_due', 'Follow-ups due today', 12],
          ['fu_done', 'Follow-ups actioned on the scheduled day'],
          ['appts', 'Appointments booked'],
          ['redflags', 'Red flags raised today'],
        ],
        [
          TP('Call back all new leads from last evening and overnight', 'daily', '10:30', null, 'c7'),
          TP('Complete the morning follow-up call list', 'daily', '13:00', null, 'c7'),
          TP('Tag every lead you spoke to (decision maker, intent, paying capacity)', 'daily', '17:00', null, 'c7'),
          TP('Book appointments from warm leads and send payment links', 'daily', '18:00', null, 'c7'),
          TP('Update the follow-up outcome for every call made today', 'daily', '18:45', null, 'c7'),
          TP('Review your own conversion numbers and pick one thing to fix', 'weekly', '18:00', 6, 'c7'),
        ],
        [
          KP('c1', 'First call within 30 minutes', '%', 'higher', 95, 0, 15, 'ratio', 'called_30', 'new_leads'),
          KP(
            'c2',
            'Qualified conversations (connected over 1 minute)',
            '%',
            'higher',
            70,
            0,
            15,
            'ratio',
            'connected',
            'new_leads',
          ),
          KP('c3', 'Leads fully tagged', '%', 'higher', 100, 0, 10, 'ratio', 'tagged', 'new_leads'),
          KP(
            'c4',
            'Lead to appointment (baseline to be confirmed)',
            '%',
            'higher',
            22,
            0,
            20,
            'ratio',
            'appts',
            'new_leads',
          ),
          KP('c5', 'Follow-ups actioned on the scheduled day', '%', 'higher', 95, 0, 15, 'ratio', 'fu_done', 'fu_due'),
          KP('c6', 'Red flags per month', 'count', 'lower', 2, 8, 10, 'sum', 'redflags'),
          KP('c7', 'Daily CRM tasks done on time', '%', 'higher', 95, 0, 15, 'task'),
        ],
      ),
      mkRole(
        'postcounselor',
        'Post counselor',
        [
          'Post-counselling after the appointment',
          'Conversion to package',
          'Plan and record quality',
          'Handoff to accounts and patient handler',
        ],
        [
          ['attended', 'Patients attended today', 8],
          ['pc_done', 'Post-counselling sessions completed'],
          ['converted', 'Patients converted to a package'],
          ['plan_filed', 'Treatment plan details filled the same day'],
          ['handed', 'Converted patients handed to accounts and patient handler the same day'],
        ],
        [
          TP("Review today's attended patients list", 'daily', '11:00', null, 'pco5'),
          TP('Complete the post-counselling record for every attended patient', 'daily', '18:00', null, 'pco5'),
          TP('Send converted patients to accounts and the patient handler', 'daily', '18:30', null, 'pco5'),
          TP('Review conversion numbers and objections heard this week', 'weekly', '17:00', 6, 'pco5'),
        ],
        [
          KP('pco1', 'Attended patients post-counselled', '%', 'higher', 100, 0, 20, 'ratio', 'pc_done', 'attended'),
          KP(
            'pco2',
            'Post-counselling to package conversion (baseline to be confirmed)',
            '%',
            'higher',
            60,
            0,
            30,
            'ratio',
            'converted',
            'pc_done',
          ),
          KP(
            'pco3',
            'Treatment plan details filled the same day',
            '%',
            'higher',
            100,
            0,
            15,
            'ratio',
            'plan_filed',
            'pc_done',
          ),
          KP(
            'pco4',
            'Converted patients handed off the same day',
            '%',
            'higher',
            100,
            0,
            15,
            'ratio',
            'handed',
            'converted',
          ),
          KP('pco5', 'Daily post-counselling tasks done on time', '%', 'higher', 95, 0, 20, 'task'),
        ],
      ),
      mkRole(
        'receptionist',
        'Receptionist and in-transit',
        ['Appointment handling', 'Patient flow', 'Data completeness', 'In-transit handoff'],
        [
          ['appts', 'Appointments scheduled today', 16],
          ['arrived', 'Patients arrived', 13],
          ['checkin5', 'Check-ins logged within 5 minutes'],
          ['marked', 'Appointments marked attended or not attended'],
          ['complete', 'Patient records fully complete'],
          ['handoff', 'Gap-free handoffs to the care coordinator'],
        ],
        [
          TP("Open the desk and check today's appointment list", 'daily', '09:45', null, 'r5'),
          TP('Complete records for walk-in patients', 'daily', '17:30', null, 'r5'),
          TP('Mark attended or not attended for every appointment today', 'daily', '19:00', null, 'r5'),
          TP("Confirm tomorrow's appointments by call", 'daily', '19:15', null, 'r5'),
          TP('Check the in-transit handoff log for gaps', 'weekly', '18:00', 6, 'r5'),
        ],
        [
          KP('r1', 'Appointments marked the same day', '%', 'higher', 100, 0, 25, 'ratio', 'marked', 'appts'),
          KP('r2', 'Check-in logged within 5 minutes', '%', 'higher', 95, 0, 20, 'ratio', 'checkin5', 'arrived'),
          KP('r3', 'Patient records fully complete', '%', 'higher', 100, 0, 20, 'ratio', 'complete', 'arrived'),
          KP(
            'r4',
            'Gap-free handoffs to the care coordinator',
            '%',
            'higher',
            95,
            0,
            15,
            'ratio',
            'handoff',
            'arrived',
          ),
          KP('r5', 'Daily desk tasks done on time', '%', 'higher', 95, 0, 20, 'task'),
        ],
      ),
      mkRole(
        'pcc',
        'Patient care coordinator',
        ['Sessions', 'Medicine approval', 'Treatment papers', 'Follow-up forms', 'Patient compliance'],
        [
          ['sess_sched', 'Sessions scheduled today', 6],
          ['sess_ontime', 'Sessions started on schedule'],
          ['med_req', 'Medicine requests received', 8],
          ['med_appr', 'Medicine requests approved within 4 working hours'],
          ['pap_req', 'Treatment papers requested', 5],
          ['pap_ok', 'Treatment papers ready within 1 working day'],
          ['calls', 'Follow-up and family-session calls done', 8],
          ['forms', 'Forms completed for those calls'],
          ['fu_due', 'Follow-ups due today', 10],
          ['fu_done', 'Follow-ups done per the phase cadence'],
        ],
        [
          TP("Check today's sessions and prepare", 'daily', '10:15', null, 'p6'),
          TP('Review and approve pending medicine requests (morning)', 'daily', '12:00', null, 'p6'),
          TP('Review and approve pending medicine requests (afternoon)', 'daily', '16:00', null, 'p6'),
          TP('Prepare the treatment papers requested today', 'daily', '17:30', null, 'p6'),
          TP('Complete follow-up and family session forms for every call', 'daily', '18:45', null, 'p6'),
          TP('List patients who missed the follow-up cadence', 'weekly', '17:00', 5, 'p6'),
        ],
        [
          KP('p1', 'Sessions started on schedule', '%', 'higher', 95, 0, 20, 'ratio', 'sess_ontime', 'sess_sched'),
          KP(
            'p2',
            'Medicine requests approved within 4 working hours',
            '%',
            'higher',
            95,
            0,
            20,
            'ratio',
            'med_appr',
            'med_req',
          ),
          KP(
            'p3',
            'Treatment papers ready within 1 working day',
            '%',
            'higher',
            95,
            0,
            15,
            'ratio',
            'pap_ok',
            'pap_req',
          ),
          KP('p4', 'Forms completed after each call', '%', 'higher', 100, 0, 20, 'ratio', 'forms', 'calls'),
          KP('p5', 'Follow-ups done per the phase cadence', '%', 'higher', 95, 0, 10, 'ratio', 'fu_done', 'fu_due'),
          KP('p6', 'Daily care tasks done on time', '%', 'higher', 95, 0, 15, 'task'),
        ],
      ),
      mkRole(
        'handler',
        'Patient handler (follow-up calling)',
        ['Follow-up calls after medicine delivery', 'Call notes and patient questions', 'Next-phase readiness'],
        [
          ['delivered', 'Medicines delivered since the last check', 6],
          ['start24', 'Follow-ups started within 24 hours of delivery'],
          ['fu_due', 'Follow-up calls due today', 14],
          ['fu_done', 'Follow-up calls completed'],
          ['notes', 'Calls with patient questions and answers logged'],
          ['ready', 'Patients marked ready for the next phase'],
        ],
        [
          TP("Start today's follow-up list (week-1 patients first)", 'daily', '10:30', null, 'ph4'),
          TP('Start follow-ups for medicines delivered since yesterday', 'daily', '14:00', null, 'ph4'),
          TP('Log patient questions and our answers for every call', 'daily', '18:30', null, 'ph4'),
          TP('Flag patients who are ready for the next phase', 'weekly', '17:30', 5, 'ph4'),
        ],
        [
          KP('ph1', 'Follow-up calls completed as scheduled', '%', 'higher', 95, 0, 30, 'ratio', 'fu_done', 'fu_due'),
          KP('ph2', 'Calls with questions and answers logged', '%', 'higher', 100, 0, 25, 'ratio', 'notes', 'fu_done'),
          KP(
            'ph3',
            'Follow-ups started within 24 hours of delivery',
            '%',
            'higher',
            95,
            0,
            25,
            'ratio',
            'start24',
            'delivered',
          ),
          KP('ph4', 'Daily follow-up tasks done on time', '%', 'higher', 95, 0, 20, 'task'),
        ],
      ),
      mkRole(
        'medicine',
        'Medicine executive',
        ['Preparation', 'Accuracy', 'Dispatch readiness', 'Pending queue'],
        [
          ['req', 'Medicine requests received', 10],
          ['prep_sla', 'Prepared within SLA'],
          ['packed', 'Orders packed and labelled', 9],
          ['pack_err', 'Packing or labelling errors'],
          ['packed_same', 'Packed the same day as ready'],
          ['past_sla', 'Requests past SLA at day end'],
        ],
        [
          TP('Check new prescriptions and start preparing', 'daily', '10:30', null, 'd5'),
          TP('Mark every prepared medicine as Ready', 'daily', '13:30', null, 'd5'),
          TP('Label and pack all ready orders', 'daily', '17:00', null, 'd5'),
          TP('Clear or escalate every request past SLA', 'daily', '18:30', null, 'd5'),
          TP('Check ingredient stock and list shortages', 'weekly', '17:30', 6, 'd5'),
        ],
        [
          KP('d1', 'Prepared within SLA', '%', 'higher', 95, 0, 25, 'ratio', 'prep_sla', 'req'),
          KP('d2', 'Packing or labelling errors', '%', 'lower', 1, 5, 20, 'ratio', 'pack_err', 'packed'),
          KP('d3', 'Packed the same day as ready', '%', 'higher', 100, 0, 20, 'ratio', 'packed_same', 'packed'),
          KP('d4', 'Requests past SLA at day end', 'count', 'lower', 0, 5, 15, 'avg', 'past_sla'),
          KP('d5', 'Daily medicine tasks done on time', '%', 'higher', 95, 0, 20, 'task'),
        ],
      ),
      mkRole(
        'courier',
        'Courier executive',
        ['Dispatch', 'Delivery', 'Pending queue'],
        [
          ['ready', 'Packed orders ready to dispatch', 9],
          ['disp', 'Dispatched with AWB the same day'],
          ['deliv', 'Orders delivered', 7],
          ['deliv_ok', 'Delivered within the courier promise'],
          ['past_sla', 'Orders past SLA at day end'],
        ],
        [
          TP('Check tracking and chase delayed deliveries', 'daily', '11:00', null, 'o4'),
          TP('Book courier pickup for packed orders', 'daily', '12:30', null, 'o4'),
          TP('Dispatch every packed order and enter the AWB', 'daily', '17:30', null, 'o4'),
          TP('Mark Courier Received for every delivered order', 'daily', '18:30', null, 'o4'),
          TP('Review courier performance and delayed orders', 'weekly', '17:00', 5, 'o4'),
        ],
        [
          KP('o1', 'Dispatched with AWB the same day', '%', 'higher', 100, 0, 30, 'ratio', 'disp', 'ready'),
          KP('o2', 'Delivered within the courier promise', '%', 'higher', 95, 0, 30, 'ratio', 'deliv_ok', 'deliv'),
          KP('o3', 'Orders past SLA at day end', 'count', 'lower', 0, 5, 20, 'avg', 'past_sla'),
          KP('o4', 'Daily courier tasks done on time', '%', 'higher', 95, 0, 20, 'task'),
        ],
      ),
      mkRole(
        'accountant',
        'Accountant',
        ['Collections', 'Receivables', 'Accuracy'],
        [
          ['due', 'Payments to reconcile today', 12],
          ['recon', 'Payments reconciled the same day'],
          ['pend7', 'Payments pending over 7 days (count)'],
          ['entries', 'Entries made today', 15],
          ['corr', 'Entry corrections'],
        ],
        [
          TP('Record the appointment and medicine fee payments received', 'daily', '11:00', null, 'a4'),
          TP("Reconcile all of today's payments", 'daily', '18:00', null, 'a4'),
          TP('Chase payments pending over 7 days', 'daily', '18:30', null, 'a4'),
          TP('Prepare the weekly receivables aging report', 'weekly', '17:00', 5, 'a4'),
          TP('Month-end close and payment summary', 'monthly', '11:00', 1, 'a4'),
        ],
        [
          KP('a1', 'Payments reconciled the same day', '%', 'higher', 100, 0, 30, 'ratio', 'recon', 'due'),
          KP('a2', 'Payments pending over 7 days', 'count', 'lower', 5, 25, 20, 'avg', 'pend7'),
          KP('a3', 'Entry corrections', '%', 'lower', 2, 8, 20, 'ratio', 'corr', 'entries'),
          KP('a4', 'Daily accounts tasks done on time', '%', 'higher', 95, 0, 30, 'task'),
        ],
      ),
      mkRole(
        'marketing',
        'Marketing executive',
        ['Lead volume', 'Efficiency', 'Lead quality', 'Reporting'],
        [
          ['leads', 'Leads received today'],
          ['qleads', 'Qualified leads (connected call over 1 minute)'],
          ['spend', 'Ad spend today (₹)'],
          ['patients', 'New paying patients from ads'],
        ],
        [
          TP("Check yesterday's Meta results and pause weak ads", 'daily', '10:30', null, 'k5'),
          TP("Enter today's leads, qualified leads, spend and new patients", 'daily', '18:00', null, 'k5'),
          TP('Publish the daily marketing report', 'daily', '19:00', null, 'k5'),
          TP('Weekly campaign review and experiments list', 'weekly', '11:30', 1, 'k5'),
          TP('Review landing page and creative performance', 'weekly', '17:00', 5, 'k5'),
        ],
        [
          KP('k1', 'Leads per day', 'count', 'higher', 60, 0, 25, 'avg', 'leads'),
          KP('k2', 'Cost per lead (₹)', '₹', 'lower', 200, 400, 25, 'rate', 'spend', 'leads'),
          KP('k3', 'Cost per new patient (₹)', '₹', 'lower', 3000, 5000, 15, 'rate', 'spend', 'patients'),
          KP('k4', 'Qualified lead share', '%', 'higher', 40, 0, 15, 'ratio', 'qleads', 'leads'),
          KP('k5', 'Daily marketing tasks done on time', '%', 'higher', 95, 0, 20, 'task'),
        ],
      ),
      mkRole(
        'assistantdoctor',
        'Assistant doctor (duties to confirm)',
        [
          'Prescriptions',
          'Review of delivered patients',
          'Case notes',
          'Draft: confirm non-clinical duties with the doctor',
        ],
        [
          ['rx_due', 'Prescriptions needed today', 8],
          ['rx_ok', 'Prescriptions written within SLA'],
          ['rev_due', 'Delivered patients to review', 6],
          ['rev_ok', 'Reviews completed on time'],
        ],
        [
          TP('Check the patients who need a prescription today', 'daily', '10:00', null, 'ad3'),
          TP('Write prescriptions for patients seen this morning', 'daily', '14:00', null, 'ad3'),
          TP('Review patients whose medicine was delivered', 'daily', '18:00', null, 'ad3'),
          TP('Complete case notes', 'daily', '19:00', null, 'ad3'),
        ],
        [
          KP('ad1', 'Prescriptions written within SLA', '%', 'higher', 95, 0, 40, 'ratio', 'rx_ok', 'rx_due'),
          KP('ad2', 'Delivered patients reviewed on time', '%', 'higher', 95, 0, 35, 'ratio', 'rev_ok', 'rev_due'),
          KP('ad3', 'Daily doctor-desk tasks done on time', '%', 'higher', 95, 0, 25, 'task'),
        ],
      ),
      mkRole(
        'psychologist',
        'Psychologist (duties to confirm)',
        ['Sessions', 'Assessment reports', 'Session records', 'Draft: confirm duties with the doctor'],
        [
          ['sess_sched', 'Sessions scheduled today', 5],
          ['sess_done', 'Sessions completed on time'],
          ['rep_due', 'Assessment reports due', 3],
          ['rep_ok', 'Reports submitted within SLA'],
          ['forms', 'Session records completed'],
        ],
        [
          TP("Prepare for today's sessions", 'daily', '10:00', null, 'ps4'),
          TP('Complete session records for every session today', 'daily', '18:30', null, 'ps4'),
          TP('Submit pending assessment reports', 'weekly', '17:00', 5, 'ps4'),
        ],
        [
          KP('ps1', 'Sessions completed on time', '%', 'higher', 95, 0, 30, 'ratio', 'sess_done', 'sess_sched'),
          KP('ps2', 'Assessment reports within SLA', '%', 'higher', 95, 0, 25, 'ratio', 'rep_ok', 'rep_due'),
          KP('ps3', 'Session records completed', '%', 'higher', 100, 0, 25, 'ratio', 'forms', 'sess_done'),
          KP('ps4', 'Daily psychology tasks done on time', '%', 'higher', 95, 0, 20, 'task'),
        ],
      ),
    ]
  }

  /* ===== sample data ===== */
  const startOfDay = (ms) => {
    const d = new Date(ms)
    d.setHours(0, 0, 0, 0)
    return d.getTime()
  }
  const daysInMonth = (d) => new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
  function mkTask(St, e, tp, day) {
    const hm = tp.time.split(':').map(Number)
    const d = new Date(day)
    d.setHours(hm[0], hm[1], 0, 0)
    return {
      id: 't' + St.nid++,
      key: e.id + '|' + tp.id + '|' + dkey(day),
      tpl: tp.id,
      kpi: tp.kpi,
      assignee: e.id,
      by: e.mgr || 'e1',
      title: tp.title,
      due: d.getTime(),
      closedAt: null,
      note: '',
      ext: null,
      blockedBy: null,
    }
  }
  /* Creates the recurring tasks defined in each role charter. skipPast leaves out tasks whose due time has already gone. Safe to run repeatedly. */
  function genTasks(St, from, to, skipPast) {
    const have = new Set(St.tasks.map((t) => t.key).filter(Boolean))
    if (!St.sample)
      for (const field of data.fields || [])
        if (field.kind === 'charterTask' && field.value.deleted) have.add(field.key)
    const roles = Object.create(null)
    St.roles.forEach((r) => {
      roles[r.id] = r
    })
    const now = Date.now()
    let made = 0
    for (let day = startOfDay(from); day <= to; day += DAY) {
      const dt = new Date(day),
        wd = dt.getDay()
      if (!St.set.workDays.includes(wd)) continue
      St.emps.forEach((e) => {
        const r = roles[e.roleId]
        if (!r || !r.tpls || e.exited || (!St.sample && day < startOfDay(e.joined))) return
        r.tpls.forEach((tp) => {
          const hit =
            tp.freq === 'daily' ||
            (tp.freq === 'weekly' && tp.day === wd) ||
            (tp.freq === 'monthly' && dt.getDate() === Math.min(tp.day, daysInMonth(dt)))
          if (!hit) return
          const t = mkTask(St, e, tp, day)
          if (have.has(t.key) || t.due < (tp.createdAt || 0) || (skipPast && t.due < now)) return
          if (!St.sample) {
            t.id = t.key
            t.by = e.mgr || St.emps.find((p) => p.sys === 'owner')?.id || e.id
          }
          St.tasks.push(t)
          have.add(t.key)
          made++
        })
      })
    }
    return made
  }
  function genLog(role, e, R) {
    const v = {}
    role.metrics.forEach((m) => {
      if (m[2]) v[m[0]] = Math.round(m[2] * (0.85 + R() * 0.3))
    })
    role.kpis.forEach((k) => {
      const noise = 0.95 + R() * 0.1
      if (k.mode === 'ratio') {
        const den = v[k.b] || 0
        let p
        if (k.dir === 'higher') p = Math.min(1.05, (k.target / 100) * e.perf * noise)
        else p = (k.target + (k.floor - k.target) * (1 - e.perf) * 1.6 * (0.7 + R() * 0.6)) / 100
        v[k.a] = Math.max(0, Math.round(den * p))
        if (k.dir === 'higher') v[k.a] = Math.min(v[k.a], den)
      } else if (k.mode === 'avg') {
        if (k.dir === 'higher') v[k.a] = Math.round(k.target * Math.min(1.08, e.perf * noise))
        else v[k.a] = Math.max(0, Math.round(k.target + (k.floor - k.target) * (1 - e.perf) * 1.6 * (0.6 + R() * 0.8)))
      } else if (k.mode === 'sum') {
        const total = k.target + (k.floor - k.target) * (1 - e.perf) * 1.6
        v[k.a] = R() < total / 22 ? 1 : 0
      } else if (k.mode === 'rate') {
        const rv = k.target + (k.floor - k.target) * (1 - e.perf) * 1.6 * (0.8 + R() * 0.4)
        if (v[k.b] != null && v[k.a] == null) v[k.a] = Math.round(v[k.b] * rv)
        else if (v[k.a] != null && v[k.b] == null) v[k.b] = Math.max(0, Math.floor(v[k.a] / rv + R()))
      }
    })
    return v
  }
  function mkSeed() {
    const R = rng(11),
      n = Date.now()
    const S = {
      v: 2,
      sample: true,
      set: DEFAULT_SET(),
      roles: mkRoles(),
      emps: [],
      tasks: [],
      reports: [],
      okrs: [],
      contribs: [],
      fb: [],
      warns: [],
      kv: {},
      beh: {},
      prev: {},
      hikes: {},
      locks: {},
      nid: 100,
    }
    const P = [
      ['e1', 'Founder', 'owner', 'owner', null, 'Leadership', 900, 0, 0, 0],
      ['e2', 'HR Lead', 'hr', 'hr', 'e1', 'People', 500, 0.95, 0.9, 0],
      ['e3', 'Ops Manager', 'opsmgr', 'manager', 'e1', 'Operations', 600, 0.97, 0.9, 8000],
      ['e4', 'Sales Manager', 'salesmgr', 'manager', 'e1', 'Sales', 520, 0.93, 0.85, 8000],
      ['e5', 'Marketing Lead', 'mktlead', 'manager', 'e1', 'Marketing', 410, 0.9, 0.8, 8000],
      ['e6', 'Counselor A', 'counselor', 'employee', 'e4', 'Sales', 400, 0.98, 0.92, 6000],
      ['e7', 'Counselor B', 'counselor', 'employee', 'e4', 'Sales', 300, 0.88, 0.75, 6000],
      ['e8', 'Counselor C', 'counselor', 'employee', 'e4', 'Sales', 90, 0.72, 0.55, 6000],
      ['e9', 'Receptionist', 'receptionist', 'employee', 'e3', 'Operations', 250, 0.94, 0.88, 3000],
      ['e10', 'PCC A', 'pcc', 'employee', 'e3', 'Operations', 520, 1, 0.95, 4000],
      ['e11', 'PCC B', 'pcc', 'employee', 'e3', 'Operations', 210, 0.9, 0.8, 4000],
      ['e12', 'Medicine Exec', 'medicine', 'employee', 'e3', 'Operations', 330, 0.91, 0.85, 3500],
      ['e13', 'Courier Exec', 'courier', 'employee', 'e3', 'Operations', 120, 0.8, 0.65, 3000],
      ['e14', 'Accountant', 'accountant', 'employee', 'e3', 'Operations', 450, 0.96, 0.9, 4000],
      ['e15', 'Marketing Exec', 'marketing', 'employee', 'e5', 'Marketing', 200, 0.85, 0.8, 5000],
    ]
    P.forEach((p) => {
      S.emps.push({
        id: p[0],
        name: p[1],
        roleId: p[2],
        sys: p[3],
        mgr: p[4],
        dept: p[5],
        joined: n - p[6] * DAY,
        variable: p[9],
        perf: p[7],
        disc: p[8],
      })
    })
    const roleById = (id) => S.roles.find((r) => r.id === id)
    S.emps.forEach((e) => {
      const role = roleById(e.roleId)
      S.kv[e.id] = {}
      S.beh[e.id] = Math.round(clamp(62 + e.perf * 28 + R() * 5, 0, 100))
      role.kpis
        .filter((k) => k.mode === 'manual')
        .forEach((k) => {
          let v = k.target + (k.floor - k.target) * (1 - e.perf) * 1.6
          v = Math.round(Math.max(0, v) * 10) / 10
          const t = []
          for (let i = 0; i < 6; i++) t.push(Math.round(Math.max(0, v * (0.92 + R() * 0.16)) * 10) / 10)
          t.push(v)
          S.kv[e.id][k.id] = { v, t }
        })
      if (e.roleId === 'owner') return
      for (let d = 10; d >= 1; d--) {
        const day = startOfDay(n - d * DAY),
          wd = new Date(day).getDay(),
          dt = new Date(day)
        if (!S.set.workDays.includes(wd)) continue
        role.tpls.forEach((tp) => {
          const hit =
            tp.freq === 'daily' ||
            (tp.freq === 'weekly' && tp.day === wd) ||
            (tp.freq === 'monthly' && dt.getDate() === tp.day)
          if (!hit) return
          const t = mkTask(S, e, tp, day)
          const late = R() > e.disc
          t.closedAt = !late
            ? t.due - R() * 2 * HOUR
            : R() < 0.5
              ? t.due + (10 + R() * 40) * MIN
              : t.due + (100 + R() * 300) * MIN
          t.note = 'Done'
          S.tasks.push(t)
        })
        if (R() < e.disc + 0.06)
          S.reports.push({
            emp: e.id,
            date: dkey(day),
            blockers: 'None today',
            idea: '',
            missed: '',
            tomorrow: 'Clear the pending queue first',
            at: new Date(day).setHours(19, 10, 0, 0),
            vals: role.metrics.length ? genLog(role, e, R) : {},
          })
      }
    })
    genTasks(S, n, n, false)
    const today = dkey(n)
    S.tasks.forEach((t) => {
      if (t.key && t.key.endsWith('|' + today) && t.due < n) {
        const e = S.emps.find((x) => x.id === t.assignee)
        if (R() < e.disc) {
          t.closedAt = t.due - R() * HOUR
          t.note = 'Done'
        }
      }
    })
    const xt = S.tasks.find((t) => t.assignee === 'e13' && !t.closedAt && t.due > n)
    if (xt)
      xt.ext = {
        reason: 'Courier pickup was delayed, packages were not collected until late',
        newDue: xt.due + 3 * HOUR,
        status: 'requested',
        blockedBy: 'e12',
      }
    const O = (level, owner, objective, krs, conf) =>
      S.okrs.push({
        id: 'o' + S.nid++,
        level,
        owner,
        objective,
        krs: krs.map((k) => ({ text: k[0], start: k[1], target: k[2], current: k[3] })),
        conf: conf || 'on',
        note: '',
      })
    O(
      'company',
      'company',
      'Build a predictable lead-to-patient engine',
      [
        ['Leads per day', 35, 60, 48],
        ['Weekly CAC in ₹ (lower is better)', 4200, 3000, 3400],
        ['Appointment show-up rate %', 55, 70, 61],
      ],
      'risk',
    )
    O(
      'dept',
      'Sales',
      'Convert more of the leads we already pay for',
      [
        ['Lead to appointment %', 15, 25, 19],
        ['Red flags from missed first connect', 10, 0, 4],
        ['Leads tagged for decision maker, intent, paying capacity %', 70, 100, 91],
      ],
      'on',
    )
    O(
      'dept',
      'Operations',
      'Zero delay from payment to delivered medicine',
      [
        ['Medicine ready within SLA %', 80, 95, 88],
        ['Same-day dispatch %', 85, 100, 93],
        ['Follow-ups started within 24 hours of delivery %', 70, 95, 82],
      ],
      'on',
    )
    O(
      'dept',
      'Marketing',
      'Lower the cost of every qualified lead',
      [
        ['Cost per lead in ₹ (lower is better)', 260, 200, 228],
        ['Qualified lead share %', 28, 40, 33],
      ],
      'risk',
    )
    S.emps.forEach((e) => {
      if (!roleById(e.roleId).kpis.length) return
      O(
        'individual',
        e.id,
        'Hit my role targets and add one improvement',
        [
          ['Role KPI score %', 80, 95, Math.round(clamp(80 + (e.perf - 0.7) * 50, 70, 96))],
          ['Verified improvements this quarter', 0, 2, e.perf > 0.95 ? 2 : e.perf > 0.85 ? 1 : 0],
        ],
        e.perf < 0.8 ? 'off' : e.perf < 0.9 ? 'risk' : 'on',
      )
    })
    const C = (emp, dim, title, problem, stage, extra, ago) =>
      S.contribs.push(
        Object.assign(
          { id: 'c' + S.nid++, emp, dim, title, problem, benefit: '', date: n - ago * DAY, stage, rej: false },
          extra || {},
        ),
      )
    C(
      'e6',
      'idea',
      'Objection-handling script for fee questions',
      'Counselors lose leads when parents ask about fees',
      3,
      { impact: 'Lead to appointment moved from 19% to 21% over 3 weeks', impactLevel: 'normal' },
      40,
    )
    C(
      'e6',
      'improvement',
      'WhatsApp follow-up templates',
      'Follow-up messages written from scratch each time',
      2,
      { rollout: n - 12 * DAY },
      20,
    )
    C('e6', 'skill', 'Advanced CRM tagging course', 'Needed for lead quality tagging', 3, {}, 30)
    C(
      'e10',
      'improvement',
      'Session checklist SOP',
      'Sessions started without a standard check',
      3,
      { impact: 'Form completion rose from 90% to 100%', impactLevel: 'large' },
      50,
    )
    C('e10', 'teaching', 'Trained a new joiner on follow-up forms', '', 3, {}, 25)
    C('e12', 'idea', 'Pre-labelled packing kits', 'Labelling takes time at day end', 1, {}, 9)
    C('e14', 'skill', 'GST reconciliation course', 'Reduce entry corrections', 0, {}, 4)
    C(
      'e15',
      'idea',
      'Parent seminar landing page test',
      'Seminar page converts low',
      3,
      { impact: 'Cost per lead down by ₹18', impactLevel: 'normal' },
      35,
    )
    C(
      'e3',
      'improvement',
      'Role-wise timetable for operations',
      'Team confused by workload',
      3,
      { impact: 'Overdue tasks down 30% in two weeks', impactLevel: 'large' },
      45,
    )
    C('e11', 'idea', 'Medicine approval queue view', 'Approvals wait in chat', 0, {}, 3)
    const F = (from, to, type, sit, beh, imp, ago, ack, result) =>
      S.fb.push({
        id: 'f' + S.nid++,
        from,
        to,
        type,
        sit,
        beh,
        imp,
        kpi: '',
        date: n - ago * DAY,
        ackAt: ack == null ? null : n - ack * DAY,
        resp: '',
        due: type === 'appreciation' ? null : n - ago * DAY + 14 * DAY,
        result: result || null,
      })
    F(
      'e4',
      'e8',
      'correction',
      'Follow-up calls on three leads were skipped on Tuesday',
      'The calls were not scheduled in the platform',
      'Leads went cold and two red flags were raised',
      12,
      10,
    )
    F(
      'e4',
      'e6',
      'appreciation',
      'Closed a difficult fee objection call',
      'Stayed calm and used the new script',
      'Parent booked the same day',
      5,
      4.5,
    )
    F(
      'e3',
      'e13',
      'coaching',
      'Dispatch entries were made after courier pickup',
      'AWB entered late on four orders',
      'Delivery tracking was delayed for parents',
      20,
      19,
    )
    F(
      'e3',
      'e10',
      'appreciation',
      'Ran the session checklist with the new joiner',
      'Shared the SOP and checked each step',
      'New joiner was independent in a week',
      8,
      7,
    )
    F(
      'e5',
      'e15',
      'coaching',
      'Daily report went out after 8 PM twice this week',
      'Report was started late in the day',
      'Marketing decisions waited',
      1,
      null,
    )
    S.warns.push({
      id: 'w' + S.nid++,
      emp: 'e8',
      level: 1,
      conduct: false,
      reason: 'Repeated missed follow-ups',
      evidence: '5 red flags in 30 days: follow-ups overdue past grace on four dates (system task log)',
      plan: '',
      by: 'e4',
      date: n - 18 * DAY,
      resp: 'Understood. I will block a fixed time for follow-ups each day.',
      exp: n + 72 * DAY,
      closed: false,
    })
    S.emps.forEach((e) => {
      if (!roleById(e.roleId).kpis.length) return
      S.prev[e.id] = Math.round(clamp(computePI(S, e) - 4 + R() * 8, 30, 98))
    })
    return S
  }
  let S = null,
    me = null,
    view = 'home',
    subj = null,
    dashMode = 'team',
    taskTab = 'open',
    taskEmp = 'all',
    fbTab = 'inbox',
    payMonth = null,
    charterRole = 'counselor',
    saving = false
  function setSaveLabel(t, ok) {
    const el = $('#pxo-save')
    if (!el) return
    el.textContent = t
    el.className = 'save' + (ok ? ' ok' : '')
  }
  function fixMe() {
    if (!S.emps.find((e) => me && e.id === me.id)) me = S.emps.find((e) => e.sys === 'owner') || S.emps[0]
    else me = S.emps.find((e) => e.id === me.id)
  }

  /* ===== lookups and compute ===== */
  const emp = (id) => S.emps.find((e) => e.id === id)
  const nm = (id) => {
    const e = emp(id)
    return e ? e.name : data.names?.[id] || 'Unknown'
  }
  const roleOf = (e) =>
    S.roles.find((r) => r.id === e.roleId) || { kpis: [], kras: [], tpls: [], metrics: [], name: 'No role' }
  const scored = (e) => roleOf(e).kpis.length > 0
  const uid = (p) => p + (crypto.randomUUID?.() || S.nid++)
  function visibleEmps() {
    if (me.sys === 'owner' || me.sys === 'hr') return S.emps
    if (me.sys === 'manager') return S.emps.filter((e) => e.id === me.id || e.mgr === me.id)
    return [me]
  }
  function teamScope() {
    if (me.sys === 'manager') return S.emps.filter((e) => e.mgr === me.id && scored(e))
    if (me.sys === 'employee') return []
    return S.emps.filter((e) => e.id !== me.id && scored(e))
  }
  function subjects() {
    return visibleEmps().filter(scored)
  }
  function curSubj() {
    const l = subjects()
    if (!l.length) return null
    if (!subj || !l.find((e) => e.id === subj)) subj = scored(me) ? me.id : l[0].id
    return emp(subj)
  }
  const isLead = () => me.sys !== 'employee'
  const isHR = () => me.sys === 'hr' || me.sys === 'owner'
  function kpiScore(k, v) {
    if (v == null) return null
    if (k.dir === 'higher') return clamp(v / k.target, 0, 1) * 100
    if (v <= k.target) return 100
    const span = k.floor - k.target
    return span <= 0 ? 0 : clamp(1 - (v - k.target) / span, 0, 1) * 100
  }
  function kpiFlag(score) {
    if (score == null) return 'p'
    const s = Math.round(score * 10) / 10
    return s >= 100 ? 'g' : s >= 100 - S.set.amberBand ? 'a' : 'r'
  }
  function taskFlag(t) {
    const g = S.set.graceMin * MIN
    if (t.closedAt) {
      const l = t.closedAt - t.due
      return l <= 0 ? 'g' : l <= g ? 'a' : 'r'
    }
    const n = Date.now()
    if (n <= t.due) return 'p'
    return n - t.due <= g ? 'a' : 'r'
  }
  const flagOwner = (t) => t.blockedBy || t.assignee
  function taskStats(e) {
    const n = Date.now(),
      from = n - 30 * DAY
    let tot = 0,
      ok = 0,
      red = 0,
      amber = 0
    S.tasks.forEach((t) => {
      if (t.due < from) return
      const f = taskFlag(t)
      if (flagOwner(t) === e.id && f === 'r') red++
      if (flagOwner(t) === e.id && f === 'a') amber++
      if (t.assignee !== e.id || (t.blockedBy && t.blockedBy !== e.id)) return
      if (f === 'p') return
      tot++
      if (f === 'g') ok++
    })
    return { tot, ok, red, amber, pct: tot ? (ok / tot) * 100 : 100 }
  }
  const progress = (kr) => {
    const d = kr.target - kr.start
    return d === 0 ? 1 : clamp((kr.current - kr.start) / d, 0, 1)
  }
  const okrPct = (o) => (o.krs.length ? (o.krs.reduce((a, k) => a + progress(k), 0) / o.krs.length) * 100 : 0)
  function oScore(e) {
    const mine = S.okrs.filter((o) => o.level === 'individual' && o.owner === e.id)
    if (mine.length) return mine.reduce((a, o) => a + okrPct(o), 0) / mine.length
    const d = S.okrs.filter((o) => o.level === 'dept' && o.owner === e.dept)
    return d.length ? d.reduce((a, o) => a + okrPct(o), 0) / d.length : 0
  }
  function pts(c) {
    if (c.rej) return 0
    if (c.stage === 3 && c.points != null) return c.points
    if (c.dim === 'idea' || c.dim === 'improvement')
      return [1, 3, 8, 18][c.stage] + (c.stage === 3 && c.impactLevel === 'large' ? 5 : 0)
    return c.stage >= 3 ? { skill: 3, teaching: 2, initiative: 4 }[c.dim] || 0 : 0
  }
  const qPoints = (e) =>
    S.contribs.filter((c) => c.emp === e.id && c.date > Date.now() - 90 * DAY).reduce((a, c) => a + pts(c), 0)
  const gScore = (e) => clamp((qPoints(e) / S.set.gCap) * 100, 0, 100)
  const bScore = (e) => (S.beh[e.id] != null ? S.beh[e.id] : 70)
  function computePI(St, e) {
    const keep = S
    S = St
    try {
      return comps(e).pi
    } finally {
      S = keep
    }
  }
  function comps(e) {
    const k = kScore(e),
      t = 0.7 * taskStats(e).pct + 0.3 * reportRate(e),
      o = oScore(e),
      g = gScore(e),
      b = bScore(e),
      w = S.set.w
    const sw = w.K + w.T + w.O + w.G + w.B
    const kk = k == null ? 0 : k
    return {
      K: kk,
      T: t,
      O: o,
      G: g,
      B: b,
      hasK: k != null,
      pi: sw ? (w.K * kk + w.T * t + w.O * o + w.G * g + w.B * b) / sw : 0,
    }
  }
  function band(v) {
    const b = S.set.bands.slice().sort((a, c) => c.min - a.min)
    const i = b.findIndex((x) => v >= x.min)
    const x = b[i < 0 ? b.length - 1 : i]
    const idx = S.set.bands
      .slice()
      .sort((a, c) => c.min - a.min)
      .indexOf(x)
    return Object.assign({ cls: idx <= 1 ? 'g' : idx === 2 ? 'a' : 'r' }, x)
  }
  function activeWarns(e) {
    return S.warns.filter((w) => w.emp === e.id && !w.closed && Date.now() < w.exp)
  }
  const topLevel = (e) => activeWarns(e).reduce((a, w) => Math.max(a, w.level), -1)
  function ackRate(e) {
    let ok = 0,
      fail = 0
    S.fb.forEach((f) => {
      if (f.to !== e.id) return
      if (f.ackAt) {
        if (f.ackAt - f.date <= 48 * HOUR) ok++
        else fail++
      } else if (Date.now() - f.date > 48 * HOUR) fail++
    })
    return ok + fail ? (ok / (ok + fail)) * 100 : 100
  }
  function univ(e) {
    const st = taskStats(e)
    const n = Date.now()
    const over = S.tasks.filter((t) => t.assignee === e.id && !t.closedAt && n - t.due > 24 * HOUR).length
    return [
      {
        name: 'Tasks completed on time (30 days)',
        target: '90%',
        val: Math.round(st.pct) + '%',
        f: st.pct >= 90 ? 'g' : st.pct >= 80 ? 'a' : 'r',
      },
      {
        name: 'Daily report submitted (last 5 working days)',
        target: '100%',
        val: Math.round(reportRate(e)) + '%',
        f: reportRate(e) >= 100 ? 'g' : reportRate(e) >= 90 ? 'a' : 'r',
      },
      {
        name: 'Open tasks overdue over 24 hours',
        target: '0',
        val: String(over),
        f: over === 0 ? 'g' : over === 1 ? 'a' : 'r',
      },
      {
        name: 'Feedback acknowledged within 48 hours',
        target: '100%',
        val: Math.round(ackRate(e)) + '%',
        f: ackRate(e) >= 100 ? 'g' : ackRate(e) >= 80 ? 'a' : 'r',
      },
    ]
  }
  function suggested(e) {
    const r = taskStats(e).red
    const lvl = r >= 6 ? 2 : r >= 3 ? 1 : -1
    return lvl > topLevel(e) ? lvl : -1
  }
  function tenureMonths(e) {
    return (Date.now() - e.joined) / (30.44 * DAY)
  }
  function payRow(e, _month) {
    const c = comps(e)
    const slab = S.set.slabs
      .slice()
      .sort((a, b) => b.min - a.min)
      .find((s) => c.K >= s.min) || { pct: 0 }
    const dept = S.okrs.filter((o) => o.level === 'dept' && o.owner === e.dept)
    const dp = dept.length ? dept.reduce((a, o) => a + okrPct(o), 0) / dept.length : 0
    const tf = clamp(dp / 70, 0, 1)
    let amt = e.variable * ((0.9 * slab.pct) / 100 + 0.1 * tf)
    const blocked = topLevel(e) >= 3
    const reds = taskStats(e).red
    let note = ''
    if (blocked) {
      amt = 0
      note = 'Final warning open'
    } else if (reds > 5) {
      amt *= 0.8
      note = 'Quality deduction (over 5 red flags)'
    }
    return { e, K: c.K, slab: slab.pct, tf, amt, note, variable: e.variable }
  }

  /* KPI engine: every KPI is calculated from task completion or from the numbers people enter in the daily report. */
  function repDay(r) {
    return new Date(r.date + 'T00:00:00').getTime()
  }
  function calc(e, k, from, to) {
    const m = k.mode || 'manual',
      now = Date.now()
    if (m === 'manual') {
      const d = S.kv[e.id] && S.kv[e.id][k.id]
      return d ? { v: d.v, n: 1 } : null
    }
    if (m === 'task' || m === 'team') {
      const ids = m === 'team' ? S.emps.filter((x) => x.mgr === e.id).map((x) => x.id) : [e.id]
      const ts = S.tasks.filter(
        (t) =>
          ids.indexOf(t.assignee) >= 0 &&
          (m === 'team' || t.kpi === k.id) &&
          t.due >= from &&
          t.due < to &&
          (t.closedAt || t.due < now),
      )
      return ts.length
        ? { v: (ts.filter((t) => t.closedAt && t.closedAt <= t.due).length / ts.length) * 100, n: ts.length }
        : null
    }
    const rs = S.reports.filter(
      (r) => r.emp === e.id && r.vals && repDay(r) >= from && repDay(r) < to && Object.keys(r.vals).length,
    )
    if (!rs.length) return null
    const sum = (id) => rs.reduce((a, r) => a + (Number(r.vals[id]) || 0), 0)
    if (m === 'ratio') {
      const d = sum(k.b)
      return d ? { v: (sum(k.a) / d) * 100, n: rs.length } : null
    }
    if (m === 'rate') {
      const d = sum(k.b)
      return d ? { v: sum(k.a) / d, n: rs.length } : null
    }
    if (m === 'sum') return { v: sum(k.a), n: rs.length }
    if (m === 'avg') return { v: sum(k.a) / rs.length, n: rs.length }
    return null
  }
  function kd(e, k, noTrend) {
    const m = k.mode || 'manual'
    if (m === 'manual') {
      const d = S.kv[e.id] && S.kv[e.id][k.id]
      return d ? { v: d.v, t: d.t || [], basis: 'Entered by manager' } : null
    }
    const n = Date.now(),
      r = calc(e, k, n - 30 * DAY, n + DAY)
    if (!r) return null
    const t = []
    if (!noTrend && m !== 'sum') {
      const ds = startOfDay(n)
      for (let i = 6; i >= 0; i--) {
        const x = calc(e, k, ds - i * DAY, ds - (i - 1) * DAY)
        if (x) t.push(Math.round(x.v * 10) / 10)
      }
    }
    return {
      v: Math.round(r.v * 10) / 10,
      t: t.length >= 2 ? t : [],
      basis: 'Last 30 days, ' + r.n + (m === 'task' || m === 'team' ? ' tasks' : ' logged days'),
    }
  }
  function kScore(e) {
    let sw = 0,
      sum = 0
    const n = Date.now()
    roleOf(e).kpis.forEach((k) => {
      const r = calc(e, k, n - 30 * DAY, n + DAY)
      if (r) {
        sw += k.w
        sum += k.w * kpiScore(k, r.v)
      }
    })
    return sw ? sum / sw : preview ? null : (data.people.find((p) => p._id === e.id)?.card?.score ?? null)
  }
  function lateReport(r) {
    const hm = S.set.deadline.split(':').map(Number)
    const d = new Date(r.date + 'T00:00:00')
    d.setHours(hm[0], hm[1], 0, 0)
    return r.at > d.getTime()
  }
  function reportRate(e) {
    const n = Date.now()
    const keys = new Set()
    S.reports.forEach((r) => {
      if (r.emp === e.id && repDay(r) > n - 8 * DAY && !lateReport(r)) keys.add(r.date)
    })
    return clamp(keys.size / 5, 0, 1) * 100
  }
  function missingDates(e) {
    const out = []
    for (let i = 0; i < 4; i++) {
      const day = startOfDay(Date.now() - i * DAY)
      if (!S.set.workDays.includes(new Date(day).getDay())) continue
      if (!S.reports.find((r) => r.emp === e.id && r.date === dkey(day))) out.push(dkey(day))
    }
    return out
  }
  const metLabel = (r, id) => {
    const m = r.metrics.find((x) => x[0] === id)
    return m ? m[1] : id
  }
  function kpiHow(r, k) {
    const m = k.mode || 'manual'
    if (m === 'task') return 'Share of the tasks linked to this KPI that were closed by their due time'
    if (m === 'team') return 'Share of tasks closed on time by everyone who reports to this person'
    if (m === 'ratio')
      return 'Total of “' + metLabel(r, k.a) + '” ÷ total of “' + metLabel(r, k.b) + '” × 100, from daily numbers'
    if (m === 'rate')
      return 'Total of “' + metLabel(r, k.a) + '” ÷ total of “' + metLabel(r, k.b) + '”, from daily numbers'
    if (m === 'sum') return 'Total of “' + metLabel(r, k.a) + '” over 30 days, from daily numbers'
    if (m === 'avg') return 'Average of “' + metLabel(r, k.a) + '” per day reported'
    return 'Entered by the manager'
  }
  const WD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
  const tplWhen = (t) =>
    t.freq === 'daily'
      ? 'Every working day'
      : t.freq === 'weekly'
        ? 'Every ' + WD[t.day]
        : 'Day ' + t.day + ' of each month'

  /* ===== UI parts ===== */
  function spark(vals, flag) {
    if (!vals || vals.length < 2) return ''
    const w = 88,
      h = 26,
      mn = Math.min(...vals),
      mx = Math.max(...vals),
      sp = mx - mn || 1
    const pts = vals.map((v, i) => [2 + (i * (w - 4)) / (vals.length - 1), h - 3 - ((v - mn) / sp) * (h - 6)])
    const last = pts[pts.length - 1]
    return (
      '<svg width="' +
      w +
      '" height="' +
      h +
      '" viewBox="0 0 ' +
      w +
      ' ' +
      h +
      '" aria-hidden="true" style="color:var(--' +
      (flag === 'p' ? 'p' : flag) +
      ')"><polyline fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" points="' +
      pts.map((p) => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ') +
      '"/><circle cx="' +
      last[0].toFixed(1) +
      '" cy="' +
      last[1].toFixed(1) +
      '" r="2.8" fill="currentColor"/></svg>'
    )
  }
  function ring(v, label) {
    const r = 52,
      c = 2 * Math.PI * r,
      p = clamp(v, 0, 100) / 100,
      b = band(v)
    return (
      '<div class="ring"><svg viewBox="0 0 128 128" aria-hidden="true"><circle cx="64" cy="64" r="' +
      r +
      '" class="rt"/><circle cx="64" cy="64" r="' +
      r +
      '" class="rv ' +
      b.cls +
      '" stroke-dasharray="' +
      (c * p).toFixed(1) +
      ' ' +
      c.toFixed(1) +
      '" transform="rotate(-90 64 64)"/></svg><div class="rn"><b>' +
      Math.round(v) +
      '</b><span>' +
      esc(label) +
      '</span></div></div>'
    )
  }
  const heatCls = (v) => (v == null ? 'n' : v >= 85 ? 'g' : v >= 65 ? 'a' : 'r')
  const heat = (v) => '<span class="heat ' + heatCls(v) + '">' + (v == null ? '—' : Math.round(v)) + '</span>'
  function subjectBar() {
    const l = subjects()
    if (l.length < 2) return ''
    const cur = curSubj()
    return (
      '<div class="row" style="margin-bottom:14px"><label for="subjSel" class="sm muted">Employee</label><select id="subjSel" data-change="subj">' +
      l
        .map(
          (e) =>
            '<option value="' +
            e.id +
            '"' +
            (cur && cur.id === e.id ? ' selected' : '') +
            '>' +
            esc(e.name) +
            ' · ' +
            esc(roleOf(e).name) +
            '</option>',
        )
        .join('') +
      '</select></div>'
    )
  }
  const empty = (t) => '<div class="empty">' + esc(t) + '</div>'
  function head(title, sub, actions) {
    return (
      '<div class="head"><div><h1>' +
      esc(title) +
      '</h1>' +
      (sub ? '<p>' + esc(sub) + '</p>' : '') +
      '</div><div class="actions">' +
      (actions || '') +
      '</div></div>'
    )
  }
  function toast(t) {
    if (!active) return
    const el = $('#pxo-toast')
    if (saving) {
      toast.pending = t
      return
    }
    el.textContent = t
    el.hidden = false
    clearTimeout(toast.t)
    toast.t = setTimeout(() => {
      el.hidden = true
    }, 2600)
  }
  function closeModal() {
    const m = $('#pxo-modal')
    m.hidden = true
    m.innerHTML = ''
  }
  function modal(title, body, onSubmit, label, opts) {
    opts = opts || {}
    const m = $('#pxo-modal')
    put(
      m,
      '<div class="mbox" role="dialog" aria-modal="true" aria-labelledby="mt"><h3 id="mt">' +
        esc(title) +
        '</h3><form id="mf"><div class="merr" id="merr" role="alert"></div>' +
        body +
        '<div class="mact"><button type="button" class="btn ghost" data-act="mclose">Close</button>' +
        (onSubmit
          ? '<button class="btn' +
            (opts.danger ? ' warn' : '') +
            '" type="submit">' +
            esc(label || 'Save') +
            '</button>'
          : '') +
        '</div></form></div>',
    )
    m.hidden = false
    $('#mf').onsubmit = (ev) => {
      ev.preventDefault()
      if (!onSubmit) return
      const fd = Object.fromEntries(new FormData(ev.target))
      const r = onSubmit(fd)
      if (typeof r === 'string') {
        $('#merr').textContent = r
        return
      }
      if (r === false) return
      closeModal()
    }
    const f = m.querySelector('input:not([type=hidden]),select,textarea')
    if (f && !opts.noFocus) f.focus()
  }
  const fld = (label, html, hint) =>
    '<label class="fld"><span>' + label + '</span>' + html + (hint ? '<small>' + hint + '</small>' : '') + '</label>'
  const inp = (n, v, a) =>
    '<input id="f_' + n + '" name="' + n + '" value="' + esc(v == null ? '' : v) + '" ' + (a || '') + '>'
  const txa = (n, v, a) =>
    '<textarea id="f_' + n + '" name="' + n + '" rows="3" ' + (a || '') + '>' + esc(v == null ? '' : v) + '</textarea>'
  const sel = (n, opts, v, a) =>
    '<select id="f_' +
    n +
    '" name="' +
    n +
    '" style="width:100%" ' +
    (a || '') +
    '>' +
    opts
      .map(
        (o) =>
          '<option value="' +
          esc(o[0]) +
          '"' +
          (String(o[0]) === String(v) ? ' selected' : '') +
          '>' +
          esc(o[1]) +
          '</option>',
      )
      .join('') +
    '</select>'
  const empOpts = (list, blank) =>
    (blank ? [['', blank]] : []).concat(list.map((e) => [e.id, e.name + ' (' + roleOf(e).name + ')']))

  /* ===== views ===== */
  function attention(scope) {
    const items = [],
      n = Date.now(),
      ids = new Set(scope.map((e) => e.id))
    S.tasks.forEach((t) => {
      if (!ids.has(t.assignee) || t.closedAt) return
      const f = taskFlag(t)
      if (f === 'r' || f === 'a')
        items.push({
          f,
          t: nm(t.assignee) + ': ' + t.title,
          s: 'Overdue by ' + dur(n - t.due) + (t.ext && t.ext.status === 'requested' ? ' · extension requested' : ''),
          v: 'tasks',
          who: t.assignee,
          w: f === 'r' ? 3 : 2,
        })
    })
    S.tasks.forEach((t) => {
      if (t.ext && t.ext.status === 'requested' && ids.has(t.assignee) && isLead())
        items.push({
          f: 'a',
          t: 'Extension request from ' + nm(t.assignee),
          s: t.ext.reason,
          v: 'tasks',
          who: t.assignee,
          w: 2,
        })
    })
    scope.forEach((e) => {
      const rep = S.reports.find((r) => r.emp === e.id && r.date === dkey(n))
      const [h, m] = S.set.deadline.split(':').map(Number)
      const d = new Date()
      d.setHours(h, m, 0, 0)
      if (!rep && n > d.getTime())
        items.push({
          f: 'r',
          t: e.name + " has not submitted today's report",
          s: 'Deadline was ' + S.set.deadline,
          v: 'report',
          who: e.id,
          w: 3,
        })
      const reds = roleOf(e).kpis.filter((k) => {
        const d = kd(e, k, true)
        return d && kpiFlag(kpiScore(k, d.v)) === 'r'
      }).length
      if (reds)
        items.push({
          f: 'r',
          t: e.name + ': ' + reds + ' KPI' + (reds > 1 ? 's' : '') + ' in red',
          s: 'Open the scorecard for details',
          v: 'scorecard',
          who: e.id,
          w: 2,
        })
      const sg = suggested(e)
      if (sg >= 0)
        items.push({
          f: 'r',
          t: e.name + ': system suggests ' + LEVELS[sg].toLowerCase(),
          s: taskStats(e).red + ' red flags in 30 days',
          v: 'warnings',
          who: e.id,
          w: 3,
        })
    })
    S.fb.forEach((f) => {
      if (!ids.has(f.to)) return
      if (!f.ackAt && n - f.date > 48 * HOUR)
        items.push({
          f: 'a',
          t: nm(f.to) + ' has not acknowledged feedback',
          s: 'From ' + nm(f.from) + ', ' + fmtD(f.date),
          v: 'feedback',
          who: f.to,
          w: 1,
        })
      if (f.due && !f.result && n > f.due && isLead())
        items.push({
          f: 'a',
          t: 'Improvement check due for ' + nm(f.to),
          s: '14 days passed since feedback',
          v: 'feedback',
          who: f.to,
          w: 2,
        })
    })
    S.contribs.forEach((c) => {
      if (ids.has(c.emp) && c.stage === 0 && !c.rej && isLead())
        items.push({
          f: 'p',
          t: nm(c.emp) + ': ' + c.title,
          s: DIMN[c.dim] + ' waiting for review',
          v: 'growth',
          who: c.emp,
          w: 1,
        })
    })
    return items.sort((a, b) => b.w - a.w)
  }
  function attnList(items, max) {
    if (!items.length) return empty('Nothing needs attention right now.')
    return (
      '<div class="list">' +
      items
        .slice(0, max || 8)
        .map(
          (i) =>
            '<div class="item ' +
            i.f +
            '"><div><div class="t">' +
            esc(i.t) +
            '</div><div class="s">' +
            esc(i.s) +
            '</div></div><button class="btn ghost xs" data-act="go" data-v="' +
            i.v +
            '" data-s="' +
            i.who +
            '">Open</button></div>',
        )
        .join('') +
      '</div>'
    )
  }
  function vHome() {
    const showMe = scored(me)
    if (!isLead()) dashMode = 'me'
    if (isLead() && !showMe) dashMode = 'team'
    const tabs =
      isLead() && showMe
        ? '<div class="tabs" role="tablist"><button class="tab" role="tab" aria-selected="' +
          (dashMode === 'team') +
          '" data-act="dash" data-m="team">' +
          (me.sys === 'manager' ? 'My team' : 'Company') +
          '</button><button class="tab" role="tab" aria-selected="' +
          (dashMode === 'me') +
          '" data-act="dash" data-m="me">My performance</button></div>'
        : ''
    return (
      head('Dashboard', 'Live numbers from the work event log. Red items come first.', '') +
      tabs +
      (dashMode === 'me' ? homeMe(me) : homeTeam())
    )
  }
  function homeMe(e) {
    const c = comps(e),
      b = band(c.pi),
      st = taskStats(e),
      n = Date.now()
    const mine = S.tasks
      .filter((t) => t.assignee === e.id && !t.closedAt)
      .sort((a, b) => a.due - b.due)
      .slice(0, 6)
    const kp = roleOf(e)
      .kpis.map((k) => {
        const d = kd(e, k, true)
        const s = d ? kpiScore(k, d.v) : null
        return { k, d, s, f: kpiFlag(s) }
      })
      .sort((a, b) => ({ r: 0, a: 1, p: 2, g: 3 })[a.f] - { r: 0, a: 1, p: 2, g: 3 }[b.f])
    const rep = S.reports.find((r) => r.emp === e.id && r.date === dkey(n))
    const unack = S.fb.filter((f) => f.to === e.id && !f.ackAt).length
    const W = S.set.w,
      tot = W.K + W.T + W.O + W.G + W.B
    const rows = [
      ['KPI achievement', c.K, W.K],
      ['Task discipline', c.T, W.T],
      ['OKR score', c.O, W.O],
      ['Growth and contribution', c.G, W.G],
      ['Behaviour and teamwork', c.B, W.B],
    ]
    return (
      '<div class="stack"><div class="grid g2"><div class="card"><div class="row" style="gap:18px;align-items:center">' +
      ring(c.pi, 'Index') +
      '<div><h2>' +
      esc(e.name) +
      '</h2><p class="muted">' +
      esc(roleOf(e).name) +
      '</p><p style="margin-top:8px">' +
      pill(b.cls, b.name) +
      '</p><p class="sm muted" style="margin-top:8px">Index this quarter, built from five parts</p></div></div><div style="margin-top:12px">' +
      rows
        .map(
          (r) =>
            '<div class="comp"><span>' +
            r[0] +
            ' <span class="muted">(' +
            Math.round((r[2] / tot) * 100) +
            '%)</span></span>' +
            bar(r[1], heatCls(r[1])) +
            '<b>' +
            Math.round(r[1]) +
            '</b></div>',
        )
        .join('') +
      '</div></div>' +
      '<div class="stack"><div class="grid g3"><div class="tile"><span>Green tasks (30 days)</span><b style="color:var(--g)">' +
      st.ok +
      '</b></div><div class="tile"><span>Amber flags</span><b style="color:var(--a)">' +
      st.amber +
      '</b></div><div class="tile"><span>Red flags</span><b style="color:var(--r)">' +
      st.red +
      '</b></div></div>' +
      '<div class="card"><h2>Today</h2><div class="list"><div class="item ' +
      (rep ? 'g' : 'a') +
      '"><div><div class="t">Daily report</div><div class="s">' +
      (rep ? 'Submitted at ' + fmtDT(rep.at) : 'Not submitted. Deadline ' + S.set.deadline) +
      '</div></div>' +
      (rep ? '' : '<button class="btn xs" data-act="go" data-v="report" data-s="' + e.id + '">Write</button>') +
      '</div><div class="item ' +
      (unack ? 'a' : 'g') +
      '"><div><div class="t">Feedback inbox</div><div class="s">' +
      (unack ? unack + ' waiting for your acknowledgment' : 'All acknowledged') +
      '</div></div>' +
      (unack ? '<button class="btn xs" data-act="go" data-v="feedback" data-s="' + e.id + '">Open</button>' : '') +
      '</div></div></div></div></div>' +
      '<div class="grid g2"><div class="card"><div class="ch"><h2>KPI snapshot</h2><button class="btn ghost xs" data-act="go" data-v="scorecard" data-s="' +
      e.id +
      '">Full scorecard</button></div>' +
      (kp.length
        ? '<div class="list">' +
          kp
            .map(
              (x) =>
                '<div class="item ' +
                x.f +
                '"><div><div class="t">' +
                esc(x.k.name) +
                '</div><div class="s">' +
                (x.d ? fmtV(x.k, x.d.v) + ' against ' + fmtV(x.k, x.k.target) : 'No data yet') +
                '</div></div>' +
                pill(x.f, x.d ? null : 'No data') +
                '</div>',
            )
            .join('') +
          '</div>'
        : empty('This role has no KPIs.')) +
      '</div>' +
      '<div class="card"><div class="ch"><h2>Open tasks</h2><button class="btn ghost xs" data-act="go" data-v="tasks" data-s="' +
      e.id +
      '">All tasks</button></div>' +
      (mine.length
        ? '<div class="list">' +
          mine
            .map((t) => {
              const f = taskFlag(t)
              return (
                '<div class="item ' +
                f +
                '"><div><div class="t">' +
                esc(t.title) +
                '</div><div class="s">Due ' +
                fmtDT(t.due) +
                '</div></div>' +
                pill(f, f === 'p' ? 'Due in ' + dur(t.due - n) : 'Late ' + dur(n - t.due)) +
                '</div>'
              )
            })
            .join('') +
          '</div>'
        : empty('No open tasks.')) +
      '</div></div></div>'
    )
  }
  function homeTeam() {
    const sc = teamScope(),
      n = Date.now()
    if (!sc.length)
      return '<div class="card">' + empty('No team members yet. Add people from the People module.') + '</div>'
    const cs = sc.map((e) => ({ e, c: comps(e), st: taskStats(e) }))
    const avg = cs.reduce((a, x) => a + x.c.pi, 0) / cs.length
    const reds = cs.reduce((a, x) => a + x.st.red, 0)
    const overdue = S.tasks.filter((t) => sc.find((e) => e.id === t.assignee) && !t.closedAt && n > t.due).length
    const reps = S.reports.filter((r) => r.date === dkey(n) && sc.find((e) => e.id === r.emp)).length
    const ext = S.tasks.filter(
      (t) => t.ext && t.ext.status === 'requested' && sc.find((e) => e.id === t.assignee),
    ).length
    const depts = Object.create(null)
    cs.forEach((x) => {
      ;(depts[x.e.dept] = depts[x.e.dept] || []).push(x.c.pi)
    })
    const comp = S.okrs.filter((o) => o.level === 'company')
    return (
      '<div class="stack"><div class="grid g4"><div class="tile"><span>Average index</span><b>' +
      Math.round(avg) +
      '</b><small>' +
      esc(band(avg).name) +
      '</small></div><div class="tile"><span>Red flags, 30 days</span><b style="color:var(--r)">' +
      reds +
      '</b><small>across ' +
      sc.length +
      ' people</small></div><div class="tile"><span>Open tasks overdue</span><b style="color:' +
      (overdue ? 'var(--a)' : 'var(--g)') +
      '">' +
      overdue +
      '</b><small>' +
      ext +
      ' extension request' +
      (ext === 1 ? '' : 's') +
      '</small></div><div class="tile"><span>Reports in today</span><b>' +
      reps +
      '/' +
      sc.length +
      '</b><small>deadline ' +
      S.set.deadline +
      '</small></div></div>' +
      '<div class="card"><div class="ch"><h2>Team heatmap</h2><span class="sm muted">Click a name for the scorecard</span></div><div class="tw"><table><thead><tr><th>Person</th><th>Role</th><th class="num">KPI</th><th class="num">Tasks</th><th class="num">OKR</th><th class="num">Growth</th><th class="num">Behaviour</th><th class="num">Index</th><th class="num">Red flags</th><th>Report today</th></tr></thead><tbody>' +
      cs
        .sort((a, b) => a.c.pi - b.c.pi)
        .map((x) => {
          const rep = S.reports.find((r) => r.emp === x.e.id && r.date === dkey(n))
          return (
            '<tr><td><button class="btn ghost xs" data-act="go" data-v="scorecard" data-s="' +
            x.e.id +
            '">' +
            esc(x.e.name) +
            '</button></td><td class="muted">' +
            esc(roleOf(x.e).name) +
            '</td><td class="num">' +
            heat(x.c.hasK ? x.c.K : null) +
            '</td><td class="num">' +
            heat(x.c.T) +
            '</td><td class="num">' +
            heat(x.c.O) +
            '</td><td class="num">' +
            heat(x.c.G) +
            '</td><td class="num">' +
            heat(x.c.B) +
            '</td><td class="num">' +
            heat(x.c.pi) +
            '</td><td class="num">' +
            (x.st.red ? pill('r', String(x.st.red)) : pill('g', '0')) +
            '</td><td>' +
            (rep ? pill('g', 'Submitted') : pill('p', 'Not yet')) +
            '</td></tr>'
          )
        })
        .join('') +
      '</tbody></table></div></div>' +
      '<div class="grid g2"><div class="card"><h2>Needs attention</h2>' +
      attnList(attention(sc), 8) +
      '</div><div class="stack">' +
      (isHR()
        ? '<div class="card"><h2>Department index</h2>' +
          Object.keys(depts)
            .map((d) => {
              const a = depts[d].reduce((x, y) => x + y, 0) / depts[d].length
              return (
                '<div class="comp"><span>' +
                esc(d) +
                '</span>' +
                bar(a, heatCls(a)) +
                '<b>' +
                Math.round(a) +
                '</b></div>'
              )
            })
            .join('') +
          '</div>'
        : '') +
      '<div class="card"><h2>Company OKR progress</h2>' +
      (comp.length
        ? comp
            .map(
              (o) =>
                '<div style="margin-bottom:10px"><div class="ch"><span class="t">' +
                esc(o.objective) +
                '</span>' +
                confPill(o.conf) +
                '</div>' +
                o.krs
                  .map(
                    (k) =>
                      '<div class="comp"><span class="sm">' +
                      esc(k.text) +
                      '</span>' +
                      bar(progress(k) * 100, heatCls(progress(k) * 100)) +
                      '<b>' +
                      Math.round(progress(k) * 100) +
                      '%</b></div>',
                  )
                  .join('') +
                '</div>',
            )
            .join('')
        : empty('No company OKR yet.')) +
      '</div></div></div></div>'
    )
  }
  const confPill = (c) =>
    c === 'on' ? pill('g', 'On track') : c === 'risk' ? pill('a', 'At risk') : pill('r', 'Off track')

  /* tasks */
  function vTasks() {
    const n = Date.now()
    const vis = visibleEmps()
    const ids = new Set(vis.map((e) => e.id))
    let list = S.tasks.filter((t) => ids.has(t.assignee))
    if (isLead() && taskEmp !== 'all') list = list.filter((t) => t.assignee === taskEmp)
    const open = list.filter((t) => !t.closedAt).sort((a, b) => a.due - b.due)
    const closed = list
      .filter((t) => t.closedAt)
      .sort((a, b) => b.closedAt - a.closedAt)
      .slice(0, 60)
    const ext = open.filter((t) => t.ext && t.ext.status === 'requested')
    const tabs =
      '<div class="tabs" role="tablist">' +
      [
        ['open', 'Open (' + open.length + ')'],
        ['closed', 'Closed'],
      ]
        .concat(isLead() ? [['ext', 'Extension requests (' + ext.length + ')']] : [])
        .map(
          (t) =>
            '<button class="tab" role="tab" aria-selected="' +
            (taskTab === t[0]) +
            '" data-act="ttab" data-t="' +
            t[0] +
            '">' +
            t[1] +
            '</button>',
        )
        .join('') +
      '</div>'
    const filter = isLead()
      ? '<div class="row" style="margin-bottom:12px"><label class="sm muted" for="tEmp">Person</label><select id="tEmp" data-change="taskEmp"><option value="all">Everyone in scope</option>' +
        vis
          .filter((e) => e.sys !== 'owner' || e.id === me.id)
          .map(
            (e) =>
              '<option value="' + e.id + '"' + (taskEmp === e.id ? ' selected' : '') + '>' + esc(e.name) + '</option>',
          )
          .join('') +
        '</select></div>'
      : ''
    const rows = (arr) =>
      arr.length
        ? '<div class="tw"><table><thead><tr><th>Task</th>' +
          (isLead() ? '<th>Person</th>' : '') +
          '<th>Assigned by</th><th>Due</th><th>Status</th><th></th></tr></thead><tbody>' +
          arr
            .map((t) => {
              const f = taskFlag(t)
              let st
              if (t.closedAt) {
                const l = t.closedAt - t.due
                st = pill(f, l <= 0 ? 'On time' : 'Late ' + dur(l))
              } else st = f === 'p' ? pill('p', 'Due in ' + dur(t.due - n)) : pill(f, 'Overdue ' + dur(n - t.due))
              let ex = ''
              if (t.ext) {
                ex =
                  '<div class="sm muted">Extension ' +
                  t.ext.status +
                  ': ' +
                  esc(t.ext.reason) +
                  (t.blockedBy ? ' · blocked by ' + esc(nm(t.blockedBy)) : '') +
                  '</div>'
              }
              let act = ''
              if (!t.closedAt) {
                if (t.assignee === me.id || isLead())
                  act += '<button class="btn xs" data-act="tdone" data-id="' + t.id + '">Complete</button> '
                if (t.assignee === me.id && !(t.ext && t.ext.status === 'requested'))
                  act +=
                    '<button class="btn ghost xs" data-act="text" data-id="' + t.id + '">Request extension</button> '
                if (isLead() && t.ext && t.ext.status === 'requested') {
                  act +=
                    '<button class="btn xs" data-act="tapp" data-id="' +
                    t.id +
                    '">Approve</button> <button class="btn ghost xs" data-act="tden" data-id="' +
                    t.id +
                    '">Deny</button> '
                }
                if ((isLead() && t.by === me.id) || isHR())
                  act += '<button class="btn ghost xs" data-act="tdel" data-id="' + t.id + '">Delete</button>'
              } else act = '<span class="sm muted">' + esc(t.note || '') + '</span>'
              return (
                '<tr><td><div class="t" style="font-weight:600">' +
                esc(t.title) +
                '</div>' +
                (t.kpi
                  ? '<div class="sm muted">Counts toward: ' +
                    esc(
                      (
                        roleOf(emp(t.assignee) || { roleId: '' }).kpis.find((x) => x.id === t.kpi) || {
                          name: 'task discipline',
                        }
                      ).name,
                    ) +
                    '</div>'
                  : '') +
                ex +
                '</td>' +
                (isLead() ? '<td>' + esc(nm(t.assignee)) + '</td>' : '') +
                '<td>' +
                esc(nm(t.by)) +
                '</td><td>' +
                fmtDT(t.due) +
                '</td><td>' +
                st +
                '</td><td>' +
                act +
                '</td></tr>'
              )
            })
            .join('') +
          '</tbody></table></div>'
        : empty('Nothing here.')
    const body = taskTab === 'open' ? rows(open) : taskTab === 'closed' ? rows(closed) : rows(ext)
    return (
      head(
        'Tasks',
        'Every task is assigned and closed inside the platform. A task closes only with a completion note.',
        '<button class="btn" data-act="tnew">New task</button>' +
          (isLead() ? ' <button class="btn ghost" data-act="tgen">Create recurring tasks for 7 days</button>' : ''),
      ) +
      tabs +
      filter +
      '<div class="card">' +
      body +
      '</div>'
    )
  }
  const fmtV = (k, v) => (k.unit === '₹' ? inr(v) : k.unit === '%' ? v + '%' : String(v))
  /* daily report */
  function vReport() {
    const e = curSubj()
    if (!e) return head('Daily report') + '<div class="card">' + empty('No scored employees in your view.') + '</div>'
    const n = Date.now(),
      today = dkey(n),
      ds = startOfDay(n),
      role = roleOf(e)
    const due = S.tasks.filter((t) => t.assignee === e.id && t.due >= ds && t.due < ds + DAY)
    const ontime = due.filter((t) => t.closedAt && t.closedAt <= t.due).length,
      late = due.filter((t) => t.closedAt && t.closedAt > t.due).length,
      open = due.filter((t) => !t.closedAt).length
    const rep = S.reports.find((r) => r.emp === e.id && r.date === today)
    const kp = role.kpis.map((k) => {
      const d = kd(e, k)
      const s = d ? kpiScore(k, d.v) : null
      return { k, d, f: kpiFlag(s) }
    })
    const st = taskStats(e)
    const todays = S.contribs.filter((c) => c.emp === e.id && dkey(c.date) === today)
    const mine = e.id === me.id,
      missing = missingDates(e)
    const readOnly = (r) =>
      '<div class="list"><div class="item ' +
      (lateReport(r) ? 'a' : 'g') +
      '"><div><div class="t">Report for ' +
      esc(r.date) +
      '</div><div class="s">Submitted ' +
      fmtDT(r.at) +
      '</div></div>' +
      pill(lateReport(r) ? 'a' : 'g', lateReport(r) ? 'Late' : 'On time') +
      '</div></div>' +
      (role.metrics.length && r.vals && Object.keys(r.vals).length
        ? '<h3 style="margin:12px 0 6px">Numbers entered</h3><div class="grid g2" style="gap:4px 14px">' +
          role.metrics
            .map(
              (m) =>
                '<div class="sm"><span class="muted">' +
                esc(m[1]) +
                ':</span> <b>' +
                (r.vals[m[0]] != null ? r.vals[m[0]] : '—') +
                '</b></div>',
            )
            .join('') +
          '</div>'
        : '') +
      '<dl style="margin:12px 0 0"><dt class="sm muted">Blockers</dt><dd style="margin:0 0 8px">' +
      esc(r.blockers || 'None') +
      '</dd><dt class="sm muted">Idea or learning</dt><dd style="margin:0 0 8px">' +
      esc(r.idea || 'None logged') +
      '</dd><dt class="sm muted">What the system missed</dt><dd style="margin:0 0 8px">' +
      esc(r.missed || 'Nothing') +
      '</dd><dt class="sm muted">Next day\'s top priority</dt><dd style="margin:0">' +
      esc(r.tomorrow || '') +
      '</dd></dl>'
    const form =
      '<form id="repForm" class="stack" style="gap:0">' +
      fld(
        'Report for',
        sel(
          'date',
          missing.map((d) => [d, (d === today ? 'Today' : 'Back-fill') + ' · ' + d]),
          missing[0],
        ),
      ) +
      (role.metrics.length
        ? '<h3 style="margin:2px 0 8px">Numbers for the day</h3><div class="two">' +
          role.metrics
            .map((m) =>
              fld(esc(m[1]), inp('m_' + m[0], prefill(m[0], missing[0]), 'type="number" min="0" step="any" required')),
            )
            .join('') +
          '</div><p class="sm muted" style="margin:-4px 0 12px">Pre-filled from the platform where it already has the number; check and correct. These feed your KPIs. Enter 0 where nothing happened.</p>'
        : '<p class="sm muted" style="margin-bottom:10px">This role reports through its tasks.</p>') +
      fld('Blockers', txa('blockers', '', 'placeholder="What is stopping you, and who can unblock it?"')) +
      fld(
        'One idea or learning from the day',
        txa('idea', '', 'placeholder="Optional. It goes to your growth ledger for review."'),
      ) +
      fld('Anything the system missed', txa('missed', '')) +
      fld("Next working day's top priority", inp('tomorrow', '', 'required')) +
      '<div class="row"><button class="btn" type="submit">Submit report</button><span class="sm muted">Deadline ' +
      S.set.deadline +
      ' on the day. A late report does not count toward the discipline score.</span></div></form>'
    let human = ''
    if (rep) human += readOnly(rep)
    if (mine && missing.length) human += (rep ? '<h3 style="margin:16px 0 8px">Back-fill a missed day</h3>' : '') + form
    if (!human)
      human = empty(mine ? 'Nothing to submit.' : 'No report submitted yet. Only ' + e.name + ' can submit it.')
    const recent = S.reports
      .filter((r) => r.emp === e.id)
      .sort((a, b) => b.at - a.at)
      .slice(0, 7)
    let teamBlock = ''
    if (isLead()) {
      const sc = teamScope()
      teamBlock =
        '<div class="card"><h2>Team reports today</h2><div class="tw"><table><thead><tr><th>Person</th><th>Status</th><th>Blockers</th><th>Red items</th></tr></thead><tbody>' +
        sc
          .map((x) => {
            const r = S.reports.find((q) => q.emp === x.id && q.date === today)
            const rs = taskStats(x).red
            return (
              '<tr><td><button class="btn ghost xs" data-act="go" data-v="report" data-s="' +
              x.id +
              '">' +
              esc(x.name) +
              '</button></td><td>' +
              (r ? pill(lateReport(r) ? 'a' : 'g', lateReport(r) ? 'Late' : 'Submitted') : pill('p', 'Not yet')) +
              '</td><td class="sm">' +
              esc(r ? r.blockers : '') +
              '</td><td>' +
              (rs ? pill('r', rs + ' red') : pill('g', 'None')) +
              '</td></tr>'
            )
          })
          .join('') +
        '</tbody></table></div></div>'
    }
    return (
      head(
        'Daily report',
        "The system builds the facts from tasks. The employee adds the day's numbers and the human layer.",
        '',
      ) +
      subjectBar() +
      '<div class="stack"><div class="grid g2"><div class="card"><div class="ch"><h2>Auto-built summary</h2><span class="sm muted">' +
      fmtD(n) +
      '</span></div>' +
      '<div class="grid g4" style="margin-bottom:12px"><div class="tile"><span>Due today</span><b>' +
      due.length +
      '</b></div><div class="tile"><span>On time</span><b style="color:var(--g)">' +
      ontime +
      '</b></div><div class="tile"><span>Late</span><b style="color:var(--a)">' +
      late +
      '</b></div><div class="tile"><span>Still open</span><b>' +
      open +
      '</b></div></div>' +
      '<h3 style="margin:6px 0">KPI snapshot</h3><div class="list">' +
      kp
        .map(
          (x) =>
            '<div class="item ' +
            x.f +
            '"><div><div class="t">' +
            esc(x.k.name) +
            '</div><div class="s">' +
            (x.d ? fmtV(x.k, x.d.v) : 'No data yet') +
            ' against ' +
            fmtV(x.k, x.k.target) +
            '</div></div>' +
            spark(x.d && x.d.t, x.f) +
            pill(x.f, x.d ? null : 'No data') +
            '</div>',
        )
        .join('') +
      '</div>' +
      '<h3 style="margin:12px 0 6px">Flags, last 30 days</h3><div class="row">' +
      pill('g', st.ok + ' green') +
      pill('a', st.amber + ' amber') +
      pill('r', st.red + ' red') +
      '</div>' +
      '<h3 style="margin:12px 0 6px">Contribution entries today</h3>' +
      (todays.length
        ? todays.map((c) => '<div class="sm">' + esc(c.title) + '</div>').join('')
        : '<div class="sm muted">None logged today.</div>') +
      '</div><div class="card"><h2>Daily report and numbers</h2>' +
      human +
      '<h3 style="margin:16px 0 6px">Last 7 reports</h3>' +
      (recent.length
        ? recent
            .map(
              (r) =>
                '<span class="pill ' +
                (lateReport(r) ? 'a' : 'g') +
                '" style="margin:0 6px 6px 0"><i></i>' +
                r.date +
                '</span>',
            )
            .join('')
        : '<span class="sm muted">None yet.</span>') +
      '</div></div>' +
      teamBlock +
      '</div>'
    )
  }
  /* scorecard */
  function vScore() {
    const e = curSubj()
    if (!e) return head('Scorecard') + '<div class="card">' + empty('No scored employees in your view.') + '</div>'
    const c = comps(e),
      b = band(c.pi),
      r = roleOf(e),
      W = S.set.w,
      tot = W.K + W.T + W.O + W.G + W.B
    const rows = [
      ['KPI achievement', c.K, W.K],
      ['Task discipline', c.T, W.T],
      ['OKR score', c.O, W.O],
      ['Growth and contribution', c.G, W.G],
      ['Behaviour and teamwork', c.B, W.B],
    ]
    const canEnter = (isLead() && e.id !== me.id) || isHR()
    return (
      head('Scorecard', e.name + ' · ' + r.name, '') +
      subjectBar() +
      '<div class="stack"><div class="grid g2"><div class="card"><div class="row" style="gap:18px">' +
      ring(c.pi, 'Index') +
      '<div><h2>' +
      esc(b.name) +
      '</h2><p class="muted sm" style="margin-top:4px">Previous quarter: ' +
      (S.prev[e.id] != null ? S.prev[e.id] : 'none') +
      '</p><div class="row" style="margin-top:10px">' +
      pill('g', taskStats(e).ok + ' green') +
      pill('a', taskStats(e).amber + ' amber') +
      pill('r', taskStats(e).red + ' red') +
      '</div></div></div><div style="margin-top:12px">' +
      rows
        .map(
          (x) =>
            '<div class="comp"><span>' +
            x[0] +
            ' <span class="muted">(' +
            Math.round((x[2] / tot) * 100) +
            '%)</span></span>' +
            bar(x[1], heatCls(x[1])) +
            '<b>' +
            Math.round(x[1]) +
            '</b></div>',
        )
        .join('') +
      '</div></div>' +
      '<div class="card"><h2>Universal KPIs</h2><div class="list">' +
      univ(e)
        .map(
          (u) =>
            '<div class="item ' +
            u.f +
            '"><div><div class="t">' +
            esc(u.name) +
            '</div><div class="s">Target ' +
            u.target +
            '</div></div><div class="row"><b>' +
            esc(u.val) +
            '</b>' +
            pill(u.f) +
            '</div></div>',
        )
        .join('') +
      '</div><p class="sm muted" style="margin-top:8px">Calculated live from tasks, reports and feedback.</p></div></div>' +
      '<div class="card"><div class="ch"><h2>Role KPIs</h2><span class="sm muted">Calculated from task completion and the daily numbers</span></div><div class="tw"><table><thead><tr><th>KPI</th><th class="num">Target</th><th class="num">Actual</th><th>Score</th><th>Trend</th><th>Status</th><th>How it is calculated</th>' +
      (canEnter ? '<th></th>' : '') +
      '</tr></thead><tbody>' +
      r.kpis
        .map((k) => {
          const d = kd(e, k)
          const s = d ? kpiScore(k, d.v) : null
          const f = kpiFlag(s)
          const hint =
            k.mode === 'task' || k.mode === 'team'
              ? 'No linked task has fallen due yet'
              : k.mode === 'manual'
                ? 'Manager enters this'
                : 'Needs a daily report with numbers'
          return (
            '<tr><td style="min-width:220px"><div style="font-weight:600">' +
            esc(k.name) +
            '</div><div class="sm muted">Weight ' +
            k.w +
            ' · ' +
            (k.dir === 'higher' ? 'higher is better' : 'lower is better') +
            '</div></td><td class="num">' +
            fmtV(k, k.target) +
            '</td><td class="num"><b>' +
            (d ? fmtV(k, d.v) : '—') +
            '</b></td><td style="min-width:110px">' +
            (s == null ? '' : bar(s, f)) +
            '</td><td>' +
            (d && d.t.length ? spark(d.t, f) : '') +
            '</td><td>' +
            pill(f, d ? null : 'No data') +
            '</td><td class="sm muted" style="min-width:230px">' +
            esc(kpiHow(r, k)) +
            '<br>' +
            (d ? esc(d.basis) : esc(hint)) +
            '</td>' +
            (canEnter
              ? '<td>' +
                (k.mode === 'manual'
                  ? '<button class="btn ghost xs" data-act="kenter" data-k="' +
                    k.id +
                    '" data-e="' +
                    e.id +
                    '">Enter actual</button>'
                  : '') +
                '</td>'
              : '') +
            '</tr>'
          )
        })
        .join('') +
      '</tbody></table></div></div></div>'
    )
  }
  /* OKRs */
  function okrCard(o) {
    const canCheck = isLead() || o.owner === me.id
    return (
      '<div class="card"><div class="ch"><div><div class="sm muted">' +
      (o.level === 'company' ? 'Company' : o.level === 'dept' ? o.owner + ' department' : nm(o.owner)) +
      '</div><h2>' +
      esc(o.objective) +
      '</h2></div>' +
      confPill(o.conf) +
      '</div>' +
      o.krs
        .map((k) => {
          const p = progress(k) * 100
          return (
            '<div class="comp"><span class="sm">' +
            esc(k.text) +
            '<br><span class="muted">' +
            k.start +
            ' to ' +
            k.target +
            ', now ' +
            k.current +
            '</span></span>' +
            bar(p, heatCls(p)) +
            '<b>' +
            Math.round(p) +
            '%</b></div>'
          )
        })
        .join('') +
      (o.note ? '<p class="sm muted" style="margin-top:6px">Latest note: ' + esc(o.note) + '</p>' : '') +
      '<div class="row" style="margin-top:10px"><b>' +
      Math.round(okrPct(o)) +
      '% overall</b>' +
      (canCheck
        ? '<button class="btn ghost xs" data-act="ocheck" data-id="' + o.id + '">Weekly check-in</button>'
        : '') +
      (isLead() ? '<button class="btn ghost xs" data-act="odel" data-id="' + o.id + '">Delete</button>' : '') +
      '</div></div>'
    )
  }
  function vOkrs() {
    const e = curSubj() || me
    const co = S.okrs.filter((o) => o.level === 'company'),
      dp = S.okrs.filter((o) => o.level === 'dept' && (isHR() || o.owner === me.dept || me.sys === 'manager'))
    const ind = S.okrs.filter((o) => o.level === 'individual' && o.owner === e.id)
    return (
      head(
        'OKRs',
        'Three objectives and three key results per person per quarter. KRAs and KPIs run the business; OKRs change it.',
        '<button class="btn" data-act="onew">New OKR</button>',
      ) +
      '<div class="stack"><h2>Company</h2><div class="grid g2">' +
      (co.length ? co.map(okrCard).join('') : '<div class="card">' + empty('No company OKR yet.') + '</div>') +
      '</div><h2>Departments</h2><div class="grid g2">' +
      (dp.length ? dp.map(okrCard).join('') : '<div class="card">' + empty('No department OKR visible.') + '</div>') +
      '</div><h2>Individual: ' +
      esc(e.name) +
      '</h2>' +
      subjectBar() +
      '<div class="grid g2">' +
      (ind.length ? ind.map(okrCard).join('') : '<div class="card">' + empty('No personal OKR yet.') + '</div>') +
      '</div></div>'
    )
  }
  /* growth */
  function vGrowth() {
    const e = curSubj()
    if (!e) return head('Growth ledger') + '<div class="card">' + empty('No scored employees in your view.') + '</div>'
    const mine = S.contribs.filter((c) => c.emp === e.id).sort((a, b) => b.date - a.date)
    const q = qPoints(e)
    const fn = [0, 1, 2, 3].map(
      (s) => mine.filter((c) => (c.dim === 'idea' || c.dim === 'improvement') && !c.rej && c.stage >= s).length,
    )
    const names = ['Submitted', 'Approved', 'Implemented', 'Impact verified']
    const mx = Math.max(1, fn[0])
    const entry = (c) => {
      const funnel = c.dim === 'idea' || c.dim === 'improvement'
      const steps = funnel
        ? names
            .map(
              (s, i) =>
                '<span class="step ' + (i < c.stage ? 'done' : i === c.stage ? 'on' : '') + '">' + s + '</span>',
            )
            .join('')
        : '<span class="step ' +
          (c.stage < 3 ? 'on' : 'done') +
          '">Submitted</span><span class="step ' +
          (c.stage >= 3 ? 'on' : '') +
          '">Verified</span>'
      let act = ''
      if ((isLead() && e.id !== me.id) || isHR()) {
        if (!c.rej) {
          if (funnel) {
            if (c.stage === 0) act += '<button class="btn xs" data-act="cadv" data-id="' + c.id + '">Approve</button> '
            if (c.stage === 1)
              act += '<button class="btn xs" data-act="cadv" data-id="' + c.id + '">Mark implemented</button> '
            if (c.stage === 2)
              act += '<button class="btn xs" data-act="cimp" data-id="' + c.id + '">Verify impact</button> '
          } else if (c.stage < 3)
            act += '<button class="btn xs" data-act="cimp" data-id="' + c.id + '">Verify</button> '
          if (c.stage < 3) act += '<button class="btn ghost xs" data-act="crej" data-id="' + c.id + '">Reject</button>'
        }
      }
      if (c.emp === me.id && c.stage === 0 && !c.rej)
        act += '<button class="btn ghost xs" data-act="cdel" data-id="' + c.id + '">Withdraw</button>'
      return (
        '<div class="item ' +
        (c.rej ? 'r' : c.stage >= 3 ? 'g' : 'p') +
        '"><div style="min-width:0"><div class="t">' +
        esc(c.title) +
        ' <span class="pill acc">' +
        esc(DIMN[c.dim]) +
        '</span></div>' +
        (c.problem ? '<div class="s">' + esc(c.problem) + '</div>' : '') +
        '<div class="steps" style="margin-top:6px">' +
        (c.rej ? '<span class="pill r"><i></i>Rejected: ' + esc(c.rejReason || '') + '</span>' : steps) +
        '</div>' +
        (c.impact ? '<div class="sm" style="margin-top:6px"><b>Verified impact:</b> ' + esc(c.impact) + '</div>' : '') +
        '<div class="sm muted">' +
        fmtD(c.date) +
        '</div></div><div style="text-align:right"><div><b>' +
        pts(c) +
        '</b> <span class="sm muted">pts</span></div><div style="margin-top:6px">' +
        act +
        '</div></div></div>'
      )
    }
    const wall = S.contribs
      .filter((c) => c.stage >= 3 && !c.rej && c.date > Date.now() - 60 * DAY)
      .sort((a, b) => b.date - a.date)
      .slice(0, 5)
    return (
      head(
        'Growth and contribution ledger',
        'What this person added beyond routine work, and whether it helped. Only manager-approved items with proof score.',
        '<button class="btn" data-act="cnew">Add entry</button> <button class="btn ghost" data-act="cstate" data-e="' +
          e.id +
          '">Contribution statement</button>',
      ) +
      subjectBar() +
      '<div class="stack"><div class="grid g3"><div class="tile"><span>Points, last 90 days</span><b>' +
      q +
      '</b><small>Growth score ' +
      Math.round(gScore(e)) +
      ' of 100 (cap ' +
      S.set.gCap +
      ' points)</small></div><div class="tile"><span>Verified entries</span><b>' +
      mine.filter((c) => c.stage >= 3 && !c.rej).length +
      '</b></div><div class="tile"><span>Waiting for review</span><b>' +
      mine.filter((c) => c.stage === 0 && !c.rej).length +
      '</b></div></div>' +
      '<div class="grid g2"><div class="card"><h2>Idea funnel</h2>' +
      names
        .map(
          (n, i) => '<div class="fnl"><span>' + n + '</span>' + bar((fn[i] / mx) * 100) + '<b>' + fn[i] + '</b></div>',
        )
        .join('') +
      '<p class="sm muted" style="margin-top:8px">Points: submitted 1, approved 3, implemented 8, impact verified 18 (cumulative), plus 5 for large impact.</p></div><div class="card"><h2>Company wall: verified in the last 60 days</h2>' +
      (wall.length
        ? '<div class="list">' +
          wall
            .map(
              (c) =>
                '<div class="item g"><div><div class="t">' +
                esc(c.title) +
                '</div><div class="s">' +
                esc(nm(c.emp)) +
                (c.impact ? ' · ' + esc(c.impact) : '') +
                '</div></div></div>',
            )
            .join('') +
          '</div>'
        : empty('No verified contributions yet.')) +
      '</div></div>' +
      '<div class="card"><h2>Ledger</h2>' +
      (mine.length
        ? '<div class="list">' + mine.map(entry).join('') + '</div>'
        : empty('No entries yet. Add a skill, idea or improvement.')) +
      '</div></div>'
    )
  }
  /* feedback */
  function vFeedback() {
    const mineIn = S.fb.filter((f) => f.to === me.id).sort((a, b) => b.date - a.date)
    const given = S.fb.filter((f) => f.from === me.id).sort((a, b) => b.date - a.date)
    const all = S.fb.filter((f) => visibleEmps().find((e) => e.id === f.to)).sort((a, b) => b.date - a.date)
    const tabs = [['inbox', 'Inbox (' + mineIn.length + ')']].concat(
      isLead()
        ? [
            ['given', 'Given by me'],
            ['all', 'All in scope'],
          ]
        : [],
    )
    const list = fbTab === 'inbox' ? mineIn : fbTab === 'given' ? given : all
    const typ = { appreciation: 'g', coaching: 'a', correction: 'r' }
    const card = (f) => {
      let act = ''
      if (!preview && isLead() && f.to !== me.id && !f.result)
        act += '<button class="btn ghost xs" data-act="fclose" data-id="' + f.id + '">Close</button> '
      if (f.to === me.id && !f.ackAt && !f.result)
        act += '<button class="btn xs" data-act="fack" data-id="' + f.id + '">Acknowledge</button> '
      if (
        (isLead() && f.due && !f.result && Date.now() > f.due && f.from === me.id) ||
        (isHR() && f.due && !f.result && Date.now() > f.due)
      )
        act += '<button class="btn xs" data-act="ffu" data-id="' + f.id + '">Record improvement check</button>'
      const late = f.ackAt && f.ackAt - f.date > 48 * HOUR
      return (
        '<div class="item ' +
        typ[f.type] +
        '"><div style="min-width:0"><div class="t">' +
        pill(typ[f.type], f.type[0].toUpperCase() + f.type.slice(1)) +
        ' ' +
        esc(nm(f.from)) +
        ' to ' +
        esc(nm(f.to)) +
        '</div><dl style="margin:8px 0 0;font-size:13px"><dt class="muted sm">Situation</dt><dd style="margin:0 0 4px">' +
        esc(f.sit) +
        '</dd><dt class="muted sm">Behaviour</dt><dd style="margin:0 0 4px">' +
        esc(f.beh) +
        '</dd><dt class="muted sm">Impact</dt><dd style="margin:0">' +
        esc(f.imp) +
        '</dd></dl>' +
        (f.kpi ? '<div class="sm muted" style="margin-top:4px">Linked KPI: ' + esc(f.kpi) + '</div>' : '') +
        (f.resp ? '<div class="sm" style="margin-top:6px"><b>Response:</b> ' + esc(f.resp) + '</div>' : '') +
        '<div class="sm muted" style="margin-top:6px">' +
        fmtD(f.date) +
        ' · ' +
        (f.ackAt ? 'Acknowledged ' + fmtD(f.ackAt) + (late ? ' (after 48 hours)' : '') : 'Not acknowledged') +
        (f.due ? ' · Improvement check ' + (f.result ? 'recorded: ' + f.result : 'due ' + fmtD(f.due)) : '') +
        '</div></div><div>' +
        act +
        '</div></div>'
      )
    }
    return (
      head(
        'Feedback',
        'Situation, behaviour, impact. Acknowledged within 48 hours, then checked for improvement after 14 days.',
        isLead() ? '<button class="btn" data-act="fnew">Give feedback</button>' : '',
      ) +
      '<div class="tabs" role="tablist">' +
      tabs
        .map(
          (t) =>
            '<button class="tab" role="tab" aria-selected="' +
            (fbTab === t[0]) +
            '" data-act="ftab" data-t="' +
            t[0] +
            '">' +
            t[1] +
            '</button>',
        )
        .join('') +
      '</div><div class="card">' +
      (list.length ? '<div class="list">' + list.map(card).join('') + '</div>' : empty('No feedback here yet.')) +
      '</div>'
    )
  }
  /* warnings */
  function vWarn() {
    const e = curSubj()
    if (!e) return head('Warnings') + '<div class="card">' + empty('No scored employees in your view.') + '</div>'
    const lv = topLevel(e),
      hist = S.warns.filter((w) => w.emp === e.id).sort((a, b) => b.date - a.date)
    const sg = suggested(e)
    const sugRows = subjects()
      .filter((x) => x.id !== me.id || isHR())
      .map((x) => ({ x, r: taskStats(x).red, s: suggested(x) }))
      .filter((r) => r.r > 0)
      .sort((a, b) => b.r - a.r)
    return (
      head(
        'Warnings',
        'Every warning links to system records. No evidence, no warning. Active warnings expire after 90 clean days.',
        isLead() ? '<button class="btn" data-act="wnew">Issue warning</button>' : '',
      ) +
      subjectBar() +
      '<div class="stack"><div class="card"><h2>Ladder for ' +
      esc(e.name) +
      '</h2><div class="ladder">' +
      LEVELS.map(
        (l, i) =>
          '<div class="rung ' +
          (i === lv ? 'on' : S.warns.some((w) => w.emp === e.id && w.level === i) ? 'hist' : '') +
          '"><b>' +
          i +
          '. ' +
          l +
          '</b>' +
          [
            'Amber flag or first miss: system reminder',
            '3 red flags in a month or 2 weeks under target',
            'Repeat after coaching or 6 red flags: signed by manager and HR',
            'Failure after notice or serious breach: plan with weekly checkpoints',
            'Plan not met: HR and owner decision',
          ][i] +
          '</div>',
      ).join('') +
      '</div>' +
      (sg >= 0
        ? '<p style="margin-top:10px">' +
          pill('r', 'Suggested') +
          ' The system suggests <b>level ' +
          sg +
          ', ' +
          LEVELS[sg].toLowerCase() +
          '</b> based on ' +
          taskStats(e).red +
          ' red flags in 30 days.</p>'
        : '<p class="sm muted" style="margin-top:10px">No new level suggested from the last 30 days of flags.</p>') +
      '</div>' +
      '<div class="grid g2"><div class="card"><h2>Register</h2>' +
      (hist.length
        ? '<div class="list">' +
          hist
            .map((w) => {
              const act = !w.closed && Date.now() < w.exp
              return (
                '<div class="item ' +
                (act ? 'r' : 'p') +
                '"><div style="min-width:0"><div class="t">Level ' +
                w.level +
                ': ' +
                esc(LEVELS[w.level]) +
                ' ' +
                (w.conduct ? '<span class="pill a"><i></i>Conduct</span>' : '') +
                '</div><div class="s">' +
                esc(w.reason) +
                '</div><div class="sm" style="margin-top:4px"><b>Evidence:</b> ' +
                esc(w.evidence) +
                '</div>' +
                (w.plan ? '<div class="sm"><b>Plan:</b> ' + esc(w.plan) + '</div>' : '') +
                (w.resp ? '<div class="sm"><b>Employee response:</b> ' + esc(w.resp) + '</div>' : '') +
                '<div class="sm muted">' +
                fmtD(w.date) +
                ' by ' +
                esc(nm(w.by)) +
                ' · ' +
                (w.closed ? 'Closed' : act ? 'Active until ' + fmtD(w.exp) : 'Expired ' + fmtD(w.exp)) +
                '</div></div><div>' +
                (!w.resp && w.emp === me.id
                  ? '<button class="btn xs" data-act="wresp" data-id="' + w.id + '">Add response</button> '
                  : '') +
                (isHR() && !w.closed
                  ? '<button class="btn ghost xs" data-act="wclose" data-id="' + w.id + '">Close</button>'
                  : '') +
                '</div></div>'
              )
            })
            .join('') +
          '</div>'
        : empty('No warnings on record.')) +
      '</div>' +
      (isLead()
        ? '<div class="card"><h2>Red flags in last 30 days</h2>' +
          (sugRows.length
            ? '<div class="tw"><table><thead><tr><th>Person</th><th class="num">Red</th><th>System suggestion</th></tr></thead><tbody>' +
              sugRows
                .map(
                  (r) =>
                    '<tr><td><button class="btn ghost xs" data-act="go" data-v="warnings" data-s="' +
                    r.x.id +
                    '">' +
                    esc(r.x.name) +
                    '</button></td><td class="num">' +
                    r.r +
                    '</td><td>' +
                    (r.s >= 0 ? pill('r', 'Level ' + r.s) : pill('g', 'None')) +
                    '</td></tr>',
                )
                .join('') +
              '</tbody></table></div>'
            : empty('No red flags in scope.')) +
          '</div>'
        : '') +
      '</div></div>'
    )
  }
  /* review & hikes */
  function vReview() {
    const e = curSubj()
    if (!e)
      return head('Review and hikes') + '<div class="card">' + empty('No scored employees in your view.') + '</div>'
    const c = comps(e),
      b = band(c.pi),
      W = S.set.w,
      tot = W.K + W.T + W.O + W.G + W.B
    const prev = S.prev[e.id],
      avg = prev != null ? (c.pi + prev) / 2 : c.pi
    const ten = tenureMonths(e),
      wl = topLevel(e)
    const checks = [
      [ten >= S.set.minTenure, 'At least ' + S.set.minTenure + ' months in role (' + ten.toFixed(1) + ' months)'],
      [
        avg >= S.set.hikeMinPI,
        'Average index of last two quarters at or above ' + S.set.hikeMinPI + ' (' + Math.round(avg) + ')',
      ],
      [wl < 3, 'No open final warning'],
    ]
    const elig = checks.every((x) => x[0])
    const h = S.hikes[e.id] || {}
    const st = taskStats(e)
    const mine = S.contribs.filter((x) => x.emp === e.id && x.date > Date.now() - 90 * DAY && !x.rej)
    const rows = [
      ['KPI achievement', c.K, W.K],
      ['Task discipline', c.T, W.T],
      ['OKR score', c.O, W.O],
      ['Growth and contribution', c.G, W.G],
      ['Behaviour and teamwork', c.B, W.B],
    ]
    const own = e.id === me.id
    return (
      head(
        'Review and hikes',
        'Hikes are decided at the review date from the index and the contribution statement, not on request.',
        '<button class="btn ghost" data-act="cstate" data-e="' + e.id + '">Contribution statement</button>',
      ) +
      subjectBar() +
      '<div class="stack"><div class="grid g2"><div class="card"><div class="row" style="gap:18px">' +
      ring(c.pi, 'Index') +
      '<div><h2>' +
      esc(b.name) +
      '</h2><p class="muted sm">Increment range (placeholder): ' +
      b.lo +
      '% to ' +
      b.hi +
      '%</p><p class="sm" style="margin-top:6px">' +
      (c.pi >= 75 ? pill('g', 'Counter-offer allowed if they resign') : pill('a', 'No counter-offer below index 75')) +
      '</p></div></div><div style="margin-top:12px"><div class="sm muted" style="margin-bottom:4px">PI = ' +
      ['K', 'T', 'O', 'G', 'B'].map((k) => (W[k] / tot).toFixed(2) + k).join(' + ') +
      '</div>' +
      rows
        .map(
          (x) =>
            '<div class="comp"><span>' +
            x[0] +
            ' <span class="muted">(' +
            Math.round((x[2] / tot) * 100) +
            '%)</span></span>' +
            bar(x[1], heatCls(x[1])) +
            '<b>' +
            Math.round(x[1]) +
            '</b></div>',
        )
        .join('') +
      '</div>' +
      (isLead() && !own
        ? '<div style="margin-top:10px"><label class="sm" for="behr">Behaviour and teamwork rating (manager): <b id="behv">' +
          bScore(e) +
          '</b></label><input type="range" id="behr" min="0" max="100" value="' +
          bScore(e) +
          '" data-change="beh" data-e="' +
          e.id +
          '"></div>'
        : '') +
      '</div>' +
      '<div class="card"><h2>Eligibility gate</h2>' +
      checks
        .map(
          (x) =>
            '<div class="chk ' +
            (x[0] ? 'ok' : 'no') +
            '"><b>' +
            (x[0] ? '✓' : '✗') +
            '</b><span>' +
            x[1] +
            '</span></div>',
        )
        .join('') +
      '<p style="margin-top:10px">' +
      (elig ? pill('g', 'Eligible at the next review') : pill('r', 'Not eligible yet')) +
      '</p><h3 style="margin:14px 0 6px">Evidence pulled from the system</h3><div class="sm">Red flags (30 days): <b>' +
      st.red +
      '</b> · Contribution entries (90 days): <b>' +
      mine.length +
      '</b> · Verified: <b>' +
      mine.filter((x) => x.stage >= 3).length +
      '</b> · Previous index: <b>' +
      (prev != null ? prev : 'none') +
      '</b></div>' +
      (S.set.reviewDate
        ? '<p class="sm muted" style="margin-top:8px">Next review date: ' + esc(S.set.reviewDate) + '</p>'
        : '') +
      '</div></div>' +
      '<div class="card"><h2>Hike justification sheet</h2><div class="grid g3"><div><h3>1. Employee</h3><p class="sm muted">Self-assessment and ask</p><p style="margin-top:6px">' +
      (h.self ? esc(h.self) : '<span class="muted">Not filled yet.</span>') +
      '</p><p class="sm" style="margin-top:6px">Ask: <b>' +
      (h.ask != null && h.ask !== '' ? h.ask + '%' : 'none') +
      '</b></p>' +
      (own
        ? '<button class="btn xs" style="margin-top:8px" data-act="hself" data-e="' +
          e.id +
          '">' +
          (h.self ? 'Edit' : 'Fill sheet') +
          '</button>'
        : '') +
      '</div><div><h3>2. Manager recommendation</h3><p style="margin-top:6px">' +
      (h.rec != null && h.rec !== ''
        ? '<b>' + h.rec + '%</b> ' + esc(h.recNote || '')
        : '<span class="muted">Not recorded.</span>') +
      '</p>' +
      (isLead() && !own
        ? '<button class="btn xs" style="margin-top:8px" data-act="hrec" data-e="' +
          e.id +
          '">Record recommendation</button>'
        : '') +
      '</div><div><h3>3. HR and owner decision</h3><p style="margin-top:6px">' +
      (h.decision
        ? pill(h.decision === 'Approved' ? 'g' : h.decision === 'Hold' ? 'a' : 'r', h.decision) +
          ' <b>' +
          (h.final || 0) +
          '%</b> ' +
          esc(h.decNote || '')
        : '<span class="muted">Pending.</span>') +
      '</p>' +
      (isHR() && !own
        ? '<button class="btn xs" style="margin-top:8px" data-act="hdec" data-e="' +
          e.id +
          '"' +
          (elig ? '' : ' disabled') +
          '>Record decision</button>' +
          (elig ? '' : '<div class="sm muted" style="margin-top:4px">Locked until eligible</div>')
        : '') +
      '</div></div></div></div>'
    )
  }
  /* incentives */
  function vPay() {
    const months = []
    for (let i = 0; i < 4; i++) {
      const d = new Date()
      d.setDate(1)
      d.setMonth(d.getMonth() - i)
      months.push(d.getFullYear() + '-' + pad(d.getMonth() + 1))
    }
    if (!payMonth) payMonth = months[0]
    const lock = S.locks[payMonth]
    const live = visibleEmps()
      .filter(scored)
      .map((e) => payRow(e, payMonth))
    const rows = lock
      ? lock.rows
          .filter((r) => visibleEmps().find((e) => e.id === r.id))
          .map((r) => ({
            e: emp(r.id) || { name: r.name, id: r.id },
            K: r.K,
            slab: r.slab,
            tf: r.tf,
            amt: r.amt,
            note: r.note,
            variable: r.variable,
          }))
      : live
    const total = rows.reduce((a, r) => a + r.amt, 0)
    return (
      head(
        'Incentives',
        'Variable pay is calculated by the system from KPI attainment. Amounts below are placeholders; set real variable pay per person.',
        isHR() ? (lock ? '' : '<button class="btn" data-act="plock">Lock ' + payMonth + '</button>') : '',
      ) +
      '<div class="row" style="margin-bottom:12px"><label class="sm muted" for="pm">Month</label><select id="pm" data-change="payMonth">' +
      months.map((m) => '<option' + (m === payMonth ? ' selected' : '') + '>' + m + '</option>').join('') +
      '</select>' +
      (lock ? pill('g', 'Locked ' + fmtD(lock.at)) : pill('p', 'Open: recalculates live')) +
      '</div>' +
      '<div class="card"><div class="tw"><table><thead><tr><th>Person</th><th class="num">Monthly variable</th><th class="num">KPI attainment</th><th class="num">Slab</th><th class="num">Team share</th><th class="num">Payout</th><th>Note</th>' +
      (isHR() && !lock ? '<th></th>' : '') +
      '</tr></thead><tbody>' +
      rows
        .map(
          (r) =>
            '<tr><td>' +
            esc(r.e.name) +
            '</td><td class="num">' +
            inr(r.variable) +
            '</td><td class="num">' +
            Math.round(r.K) +
            '%</td><td class="num">' +
            r.slab +
            '%</td><td class="num">' +
            Math.round(r.tf * 100) +
            '%</td><td class="num"><b>' +
            inr(r.amt) +
            '</b></td><td class="sm muted">' +
            esc(r.note) +
            '</td>' +
            (isHR() && !lock
              ? '<td><button class="btn ghost xs" data-act="pvar" data-e="' + r.e.id + '">Set variable</button></td>'
              : '') +
            '</tr>',
        )
        .join('') +
      '</tbody><tfoot><tr><td><b>Total</b></td><td></td><td></td><td></td><td></td><td class="num"><b>' +
      inr(total) +
      '</b></td><td></td></tr></tfoot></table></div><p class="sm muted" style="margin-top:10px">Payout = variable pay × (90% individual slab + 10% team share tied to the department OKR). Blocked while a final warning is open; reduced 20% above 5 red flags.</p></div>'
    )
  }
  /* role charter */
  function vCharter() {
    const r = S.roles.find((x) => x.id === charterRole) || S.roles[0]
    charterRole = r.id
    const people = S.emps.filter((e) => e.roleId === r.id)
    const sw = r.kpis.reduce((a, k) => a + k.w, 0)
    const kn = (id) => {
      const k = r.kpis.find((x) => x.id === id)
      return k ? k.name : ''
    }
    return (
      head(
        'Role charter',
        'For each role: what they own, the tasks that repeat, the numbers they report and how each KPI is calculated.',
        isHR() ? '<button class="btn" data-act="rnew">New role</button>' : '',
      ) +
      '<div class="tabs" role="tablist">' +
      S.roles
        .map(
          (x) =>
            '<button class="tab" role="tab" aria-selected="' +
            (x.id === r.id) +
            '" data-act="rtab" data-id="' +
            x.id +
            '">' +
            esc(x.name) +
            '</button>',
        )
        .join('') +
      '</div>' +
      '<div class="stack"><div class="grid g2"><div class="card"><div class="ch"><h2>KRAs: permanent responsibilities</h2>' +
      (isHR() ? '<button class="btn ghost xs" data-act="rkra" data-id="' + r.id + '">Edit</button>' : '') +
      '</div>' +
      (r.kras.length
        ? '<ul style="margin:0;padding-left:18px">' + r.kras.map((k) => '<li>' + esc(k) + '</li>').join('') + '</ul>'
        : empty('No KRAs.')) +
      '</div><div class="card"><h2>People in this role</h2>' +
      (people.length
        ? people
            .map(
              (p) =>
                '<div class="sm" style="padding:3px 0">' +
                esc(p.name) +
                ' <span class="muted">· ' +
                esc(p.dept) +
                '</span></div>',
            )
            .join('')
        : empty('Nobody assigned yet.')) +
      '</div></div>' +
      '<div class="card"><div class="ch"><h2>Recurring tasks</h2>' +
      (isHR() ? '<button class="btn ghost xs" data-act="tplnew" data-id="' + r.id + '">Add task</button>' : '') +
      '</div><p class="sm muted" style="margin-bottom:8px">These are created for every person in this role on working days. Each person closes them with a note.</p>' +
      (r.tpls.length
        ? '<div class="tw"><table><thead><tr><th>Task</th><th>When</th><th>Due by</th><th>Counts toward</th>' +
          (isHR() ? '<th></th>' : '') +
          '</tr></thead><tbody>' +
          r.tpls
            .map(
              (t) =>
                '<tr><td style="min-width:260px">' +
                esc(t.title) +
                '</td><td>' +
                tplWhen(t) +
                '</td><td>' +
                t.time +
                '</td><td class="sm muted">' +
                (t.kpi ? esc(kn(t.kpi)) : 'Task discipline only') +
                '</td>' +
                (isHR()
                  ? '<td><button class="btn ghost xs" data-act="tpledit" data-id="' +
                    r.id +
                    '" data-t="' +
                    t.id +
                    '">Edit</button> <button class="btn ghost xs" data-act="tpldel" data-id="' +
                    r.id +
                    '" data-t="' +
                    t.id +
                    '">Remove</button></td>'
                  : '') +
                '</tr>',
            )
            .join('') +
          '</tbody></table></div>'
        : empty('No recurring tasks defined.')) +
      '</div>' +
      '<div class="card"><div class="ch"><h2>Daily numbers</h2>' +
      (isHR() ? '<button class="btn ghost xs" data-act="metnew" data-id="' + r.id + '">Add number</button>' : '') +
      '</div><p class="sm muted" style="margin-bottom:8px">The numbers this role enters in the daily report. Outcome KPIs are calculated from them.</p>' +
      (r.metrics.length
        ? '<div class="tw"><table><tbody>' +
          r.metrics
            .map(
              (m) =>
                '<tr><td>' +
                esc(m[1]) +
                '</td>' +
                (isHR()
                  ? '<td style="text-align:right"><button class="btn ghost xs" data-act="metdel" data-id="' +
                    r.id +
                    '" data-m="' +
                    m[0] +
                    '">Remove</button></td>'
                  : '') +
                '</tr>',
            )
            .join('') +
          '</tbody></table></div>'
        : '<p class="sm muted">This role reports through tasks only.</p>') +
      '</div>' +
      '<div class="card"><div class="ch"><h2>KPIs</h2>' +
      (isHR() ? '<button class="btn ghost xs" data-act="knew" data-id="' + r.id + '">Add KPI</button>' : '') +
      '</div>' +
      (r.kpis.length
        ? '<div class="tw"><table><thead><tr><th>KPI</th><th class="num">Target</th><th>Direction</th><th class="num">Weight</th><th>How it is calculated</th>' +
          (isHR() ? '<th></th>' : '') +
          '</tr></thead><tbody>' +
          r.kpis
            .map((k) => {
              const linked = r.tpls.some((t) => t.kpi === k.id)
              return (
                '<tr><td style="min-width:220px">' +
                esc(k.name) +
                (k.mode === 'task' && !linked ? ' ' + pill('a', 'No linked tasks') : '') +
                '</td><td class="num">' +
                fmtV(k, k.target) +
                '</td><td>' +
                (k.dir === 'higher' ? 'Higher is better' : 'Lower is better (worst ' + k.floor + ')') +
                '</td><td class="num">' +
                k.w +
                '</td><td class="sm muted" style="min-width:240px">' +
                esc(kpiHow(r, k)) +
                '</td>' +
                (isHR()
                  ? '<td><button class="btn ghost xs" data-act="kedit" data-id="' +
                    r.id +
                    '" data-k="' +
                    k.id +
                    '">Edit</button> <button class="btn ghost xs" data-act="kdel" data-id="' +
                    r.id +
                    '" data-k="' +
                    k.id +
                    '">Remove</button></td>'
                  : '') +
                '</tr>'
              )
            })
            .join('') +
          '</tbody></table></div><p class="sm" style="margin-top:8px">' +
          (sw === 100
            ? pill('g', 'Weights total 100')
            : pill('a', 'Weights total ' + sw + '. Scores are normalised, but 100 is easier to read.')) +
          '</p>'
        : empty('This role is not scored.')) +
      '</div></div>'
    )
  }
  /* people */
  function vPeople() {
    const rows = S.emps
      .map((e) => {
        const c = scored(e) ? comps(e).pi : null
        return (
          '<tr><td><b>' +
          esc(e.name) +
          '</b></td><td>' +
          esc(roleOf(e).name) +
          '</td><td>' +
          esc(SYS.find((s) => s[0] === e.sys)[1]) +
          '</td><td>' +
          esc(e.mgr ? nm(e.mgr) : '—') +
          '</td><td>' +
          esc(e.dept) +
          '</td><td>' +
          fmtD(e.joined) +
          '</td><td class="num">' +
          heat(c) +
          '</td>' +
          (isHR()
            ? '<td><button class="btn ghost xs" data-act="pedit" data-e="' +
              e.id +
              '">Edit</button>' +
              (me.sys === 'owner' && e.id !== me.id
                ? ' <button class="btn ghost xs" data-act="pdel" data-e="' + e.id + '">Remove</button>'
                : '') +
              '</td>'
            : '') +
          '</tr>'
        )
      })
      .join('')
    return (
      head(
        'People',
        'Everyone who works in the system, who they report to, and what they can see.',
        isHR() ? '<button class="btn" data-act="pnew">Add person</button>' : '',
      ) +
      '<div class="card"><div class="tw"><table><thead><tr><th>Name</th><th>Role</th><th>Access</th><th>Reports to</th><th>Department</th><th>Joined</th><th class="num">Index</th>' +
      (isHR() ? '<th></th>' : '') +
      '</tr></thead><tbody>' +
      rows +
      '</tbody></table></div></div>'
    )
  }
  /* settings */
  function vSetup() {
    const s = S.set,
      w = s.w
    return (
      head('Setup', 'Scoring rules, flag windows and data tools.', '') +
      '<div class="stack"><div class="grid g2"><div class="card"><h2>Performance Index weights</h2><form id="wForm">' +
      ['K:KPI achievement', 'T:Task discipline', 'O:OKR score', 'G:Growth and contribution', 'B:Behaviour and teamwork']
        .map((x) => {
          const [k, l] = x.split(':')
          return (
            '<div class="comp" style="grid-template-columns:1fr 90px"><label for="w_' +
            k +
            '">' +
            l +
            '</label><input id="w_' +
            k +
            '" name="' +
            k +
            '" type="number" min="0" max="100" value="' +
            w[k] +
            '"></div>'
          )
        })
        .join('') +
      '<div class="row" style="margin-top:8px"><b id="wsum">Total ' +
      (w.K + w.T + w.O + w.G + w.B) +
      '</b><button class="btn" type="submit">Save weights</button></div></form></div>' +
      '<div class="card"><h2>Flag and review rules</h2><form id="rForm"><div class="two">' +
      fld(
        'Grace window (minutes)',
        inp('graceMin', s.graceMin, 'type="number" min="0"'),
        'Late up to this is amber, beyond it is red',
      ) +
      fld('Amber band (% below target)', inp('amberBand', s.amberBand, 'type="number" min="0" max="50"')) +
      fld('Growth points cap per quarter', inp('gCap', s.gCap, 'type="number" min="1"')) +
      fld('Report deadline', inp('deadline', s.deadline, 'type="time"')) +
      fld('Minimum average index for a hike', inp('hikeMinPI', s.hikeMinPI, 'type="number" min="0" max="100"')) +
      fld('Minimum months in role', inp('minTenure', s.minTenure, 'type="number" min="0"')) +
      '</div>' +
      fld(
        'Working days',
        '<div class="row">' +
          ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
            .map(
              (d, i) =>
                '<label class="row" style="gap:4px"><input type="checkbox" name="wd' +
                i +
                '" ' +
                (s.workDays.indexOf(i) >= 0 ? 'checked' : '') +
                ' style="width:auto"> ' +
                d +
                '</label>',
            )
            .join('') +
          '</div>',
        'Recurring tasks are created only on these days',
      ) +
      fld('Next review date', inp('reviewDate', s.reviewDate, 'type="date"')) +
      '<button class="btn" type="submit">Save rules</button></form></div></div>' +
      '<div class="grid g2"><div class="card"><h2>Increment bands (placeholders)</h2><form id="bForm"><div class="tw"><table><thead><tr><th>Band</th><th>From index</th><th>Increment from %</th><th>to %</th></tr></thead><tbody>' +
      s.bands
        .map(
          (b, i) =>
            '<tr><td>' +
            esc(b.name) +
            '</td><td><input name="min' +
            i +
            '" type="number" value="' +
            b.min +
            '" aria-label="From index for ' +
            esc(b.name) +
            '"></td><td><input name="lo' +
            i +
            '" type="number" value="' +
            b.lo +
            '" aria-label="Increment from percent for ' +
            esc(b.name) +
            '"></td><td><input name="hi' +
            i +
            '" type="number" value="' +
            b.hi +
            '" aria-label="Increment to percent for ' +
            esc(b.name) +
            '"></td></tr>',
        )
        .join('') +
      '</tbody></table></div><p class="sm muted" style="margin:8px 0">Finance sets the real percentages each year.</p><button class="btn" type="submit">Save bands</button></form></div>' +
      '<div class="card"><h2>Incentive slabs</h2><form id="sForm"><div class="tw"><table><thead><tr><th>KPI attainment at least</th><th>Pays % of variable</th></tr></thead><tbody>' +
      s.slabs
        .map(
          (b, i) =>
            '<tr><td><input name="smin' +
            i +
            '" type="number" value="' +
            b.min +
            '" aria-label="Attainment at least, slab ' +
            (i + 1) +
            '"></td><td><input name="spct' +
            i +
            '" type="number" value="' +
            b.pct +
            '" aria-label="Pays percent, slab ' +
            (i + 1) +
            '"></td></tr>',
        )
        .join('') +
      '</tbody></table></div><button class="btn" style="margin-top:8px" type="submit">Save slabs</button></form></div></div>' +
      '<div class="card"><h2>Data</h2><p class="sm muted" style="margin-bottom:10px">' +
      (S.sample ? 'You are looking at sample data.' : 'You are using your own data.') +
      ' <a href="' +
      DOC_URL +
      '" target="_blank" rel="noopener">Read the full system document</a></p><div class="row"><button class="btn ghost" data-act="dexp">Export data</button><button class="btn ghost" data-act="dimp">Import data</button><button class="btn ghost" data-act="dsample">Load sample data</button><button class="btn warn" data-act="dfresh">Start fresh with my team</button></div></div></div>'
    )
  }
  const VIEWS = {
    home: vHome,
    tasks: vTasks,
    report: vReport,
    scorecard: vScore,
    okrs: vOkrs,
    growth: vGrowth,
    feedback: vFeedback,
    warnings: vWarn,
    review: vReview,
    incentives: vPay,
    charter: vCharter,
    people: vPeople,
    setup: vSetup,
  }
  const NAV = [
    [
      'Work',
      [
        ['home', 'Dashboard'],
        ['tasks', 'Tasks'],
        ['report', 'Daily report'],
      ],
    ],
    [
      'Performance',
      [
        ['scorecard', 'Scorecard'],
        ['okrs', 'OKRs'],
        ['growth', 'Growth ledger'],
      ],
    ],
    [
      'People',
      [
        ['feedback', 'Feedback'],
        ['warnings', 'Warnings'],
        ['review', 'Review and hikes'],
        ['incentives', 'Incentives'],
      ],
    ],
    [
      'Setup',
      [
        ['charter', 'Role charter'],
        ['people', 'People'],
        ['setup', 'Rules and data'],
      ],
    ],
  ]
  function allowed(v) {
    if (v === 'setup') return isHR() && permissions.settings
    if (v === 'incentives' && user.role === 'head') return false
    if (v === 'people') return isLead()
    if (!scored(me) && !isLead()) return v === 'charter'
    if (!scored(me) && ['scorecard', 'growth', 'review', 'warnings', 'report'].includes(v) && !subjects().length)
      return false
    return true
  }
  function navBadges() {
    const b = {}
    const t = S.tasks.filter((x) => x.assignee === me.id && !x.closedAt && taskFlag(x) === 'r').length
    if (t) b.tasks = t
    const f = S.fb.filter((x) => x.to === me.id && !x.ackAt).length
    if (f) b.feedback = f
    return b
  }

  /* ===== render ===== */
  function render() {
    if (!active || !S || !me || !$('#pxo-main')) return
    const sel = $('#pxo-as')
    put(
      sel,
      ['owner', 'hr', 'manager', 'employee']
        .map((sy) => {
          const l = S.emps.filter((e) => e.sys === sy)
          return l.length
            ? '<optgroup label="' +
                SYS.find((s) => s[0] === sy)[1] +
                '">' +
                l
                  .map(
                    (e) =>
                      '<option value="' +
                      e.id +
                      '"' +
                      (e.id === me.id ? ' selected' : '') +
                      '>' +
                      esc(e.name) +
                      '</option>',
                  )
                  .join('') +
                '</optgroup>'
            : ''
        })
        .join(''),
    )
    if (!Object.hasOwn(VIEWS, view) || !allowed(view)) view = 'home'
    if (!scored(me) && !isLead() && view === 'home') view = 'charter'
    const badges = navBadges()
    put(
      $('#pxo-rail'),
      NAV.map((g) => {
        const items = g[1].filter((i) => allowed(i[0]))
        return items.length
          ? '<h4>' +
              g[0] +
              '</h4>' +
              items
                .map(
                  (i) =>
                    '<button class="nav" data-act="nav" data-v="' +
                    i[0] +
                    '"' +
                    (i[0] === view ? ' aria-current="page"' : '') +
                    '><span>' +
                    i[1] +
                    '</span>' +
                    (badges[i[0]]
                      ? '<span class="badge" aria-label="' + badges[i[0]] + ' items">' + badges[i[0]] + '</span>'
                      : '') +
                    '</button>',
                )
                .join('')
          : ''
      }).join(''),
    )
    let html = ''
    if (S.sample)
      html +=
        '<div class="banner"><span><b>Sample data.</b> Names and numbers are placeholders so you can try every screen. Pick a person under Viewing as to see what each role sees.</span>' +
        (isHR() ? '<button class="btn xs" data-act="dfresh">Start fresh with my team</button>' : '') +
        '</div>'
    html += VIEWS[view]()
    const main = $('#pxo-main')
    put(main, html)
    bindForms()
    controls()
  }
  function bindForms() {
    const rf = $('#repForm')
    if (rf)
      rf.onsubmit = (ev) => {
        ev.preventDefault()
        const fd = Object.fromEntries(new FormData(rf))
        const e = curSubj()
        const vals = {}
        roleOf(e).metrics.forEach((m) => {
          vals[m[0]] = Number(fd['m_' + m[0]]) || 0
        })
        S.reports.push({
          emp: e.id,
          date: fd.date,
          blockers: fd.blockers,
          idea: fd.idea,
          missed: fd.missed,
          tomorrow: fd.tomorrow,
          at: Date.now(),
          vals: vals,
        })
        if (fd.idea && fd.idea.trim()) {
          S.contribs.push({
            id: uid('c'),
            emp: e.id,
            dim: 'idea',
            title: fd.idea.trim().slice(0, 90),
            problem: 'From daily report',
            benefit: '',
            date: Date.now(),
            stage: 0,
            rej: false,
          })
        }
        save()
        toast('Report submitted')
        render()
      }
    const wf = $('#wForm')
    if (wf) {
      wf.oninput = () => {
        const fd = Object.fromEntries(new FormData(wf))
        $('#wsum').textContent = 'Total ' + ['K', 'T', 'O', 'G', 'B'].reduce((a, k) => a + Number(fd[k] || 0), 0)
      }
      wf.onsubmit = (ev) => {
        ev.preventDefault()
        const fd = Object.fromEntries(new FormData(wf))
        const w = {}
        let sum = 0
        ;['K', 'T', 'O', 'G', 'B'].forEach((k) => {
          w[k] = Number(fd[k] || 0)
          sum += w[k]
        })
        if (sum !== 100) {
          toast('Weights must total 100 (now ' + sum + ')')
          return
        }
        S.set.w = w
        save()
        toast('Weights saved')
        render()
      }
    }
    const rf2 = $('#rForm')
    if (rf2)
      rf2.onsubmit = (ev) => {
        ev.preventDefault()
        const fd = Object.fromEntries(new FormData(rf2))
        ;['graceMin', 'amberBand', 'gCap', 'hikeMinPI', 'minTenure'].forEach((k) => {
          S.set[k] = Number(fd[k])
        })
        S.set.deadline = fd.deadline || '19:30'
        const wds = [0, 1, 2, 3, 4, 5, 6].filter((i) => fd['wd' + i] !== undefined)
        if (!wds.length) {
          toast('Choose at least one working day')
          return
        }
        S.set.workDays = wds
        S.set.reviewDate = fd.reviewDate || ''
        save()
        toast('Rules saved')
        render()
      }
    const bf = $('#bForm')
    if (bf)
      bf.onsubmit = (ev) => {
        ev.preventDefault()
        const fd = Object.fromEntries(new FormData(bf))
        S.set.bands.forEach((b, i) => {
          b.min = Number(fd['min' + i])
          b.lo = Number(fd['lo' + i])
          b.hi = Number(fd['hi' + i])
        })
        save()
        toast('Bands saved')
        render()
      }
    const sf = $('#sForm')
    if (sf)
      sf.onsubmit = (ev) => {
        ev.preventDefault()
        const fd = Object.fromEntries(new FormData(sf))
        S.set.slabs.forEach((b, i) => {
          b.min = Number(fd['smin' + i])
          b.pct = Number(fd['spct' + i])
        })
        save()
        toast('Slabs saved')
        render()
      }
  }

  /* ===== actions ===== */
  const T = (id) => S.tasks.find((t) => t.id === id)
  const ACT = {
    nav(d) {
      view = d.v
      render()
      $('#pxo-main').focus()
    },
    go(d) {
      if (d.s) subj = d.s
      if (d.v === 'tasks' && d.s) taskEmp = d.s
      if (d.v === 'feedback') fbTab = isLead() ? 'all' : 'inbox'
      view = d.v
      render()
    },
    dash(d) {
      dashMode = d.m
      render()
    },
    mclose() {
      closeModal()
    },
    ttab(d) {
      taskTab = d.t
      render()
    },
    tnew() {
      const opts = isLead() ? visibleEmps().filter((e) => e.sys !== 'owner' || e.id === me.id) : [me]
      modal(
        'New task',
        fld('Title', inp('title', '', 'required')) +
          fld('Assign to', sel('assignee', empOpts(opts), me.id)) +
          '<div class="two">' +
          fld('Due', inp('due', toLocalInput(Date.now() + 4 * HOUR), 'type="datetime-local" required')) +
          fld('SLA note', inp('sla', '', 'placeholder="Optional"')) +
          '</div>',
        (fd) => {
          const due = new Date(fd.due).getTime()
          if (!fd.title.trim() || isNaN(due)) return 'Enter a title and a due date.'
          S.tasks.push({
            id: uid('t'),
            assignee: fd.assignee,
            by: me.id,
            title: fd.title.trim(),
            due,
            closedAt: null,
            note: '',
            created: Date.now(),
            sla: fd.sla,
            ext: null,
            blockedBy: null,
          })
          save()
          toast('Task created')
          render()
        },
        'Create task',
      )
    },
    tdone(d) {
      const t = T(d.id)
      modal(
        'Complete task',
        '<p class="sm muted" style="margin-bottom:10px">' +
          esc(t.title) +
          '</p>' +
          fld(
            'Completion note (required)',
            txa('note', '', 'required placeholder="What was done, and where it is recorded"'),
            'A task closes only with proof of what was done.',
          ),
        (fd) => {
          if (!fd.note.trim()) return 'A completion note is required.'
          t.closedAt = Date.now()
          t.note = fd.note.trim()
          save()
          toast('Task closed')
          render()
        },
        'Close task',
      )
    },
    text(d) {
      const t = T(d.id)
      modal(
        'Request extension',
        '<p class="sm muted" style="margin-bottom:10px">' +
          esc(t.title) +
          '</p>' +
          fld('Reason (required)', txa('reason', '', 'required')) +
          fld('New due time', inp('newDue', toLocalInput(t.due + 3 * HOUR), 'type="datetime-local" required')) +
          fld(
            'Blocked by someone else?',
            sel(
              'blockedBy',
              empOpts(
                S.emps.filter((e) => e.id !== me.id && e.sys !== 'owner'),
                'No one',
              ),
              '',
            ),
            "If a colleague's delay caused this, the flag lands on their stage.",
          ),
        (fd) => {
          const nd = new Date(fd.newDue).getTime()
          if (isNaN(nd) || nd <= t.due) return 'New due time must be later than the current one.'
          t.ext = { reason: fd.reason.trim(), newDue: nd, status: 'requested', blockedBy: fd.blockedBy || null }
          save()
          toast('Extension requested')
          render()
        },
        'Send request',
      )
    },
    tapp(d) {
      const t = T(d.id)
      t.due = t.ext.newDue
      t.ext.status = 'approved'
      if (t.ext.blockedBy) t.blockedBy = t.ext.blockedBy
      save()
      toast('Extension approved')
      render()
    },
    tden(d) {
      const t = T(d.id)
      t.ext.status = 'denied'
      save()
      toast('Extension denied')
      render()
    },
    tdel(d) {
      S.tasks = S.tasks.filter((t) => t.id !== d.id)
      save()
      render()
    },
    kenter(d) {
      const e = emp(d.e),
        k = roleOf(e).kpis.find((x) => x.id === d.k)
      const cur = S.kv[e.id] && S.kv[e.id][k.id]
      modal(
        'Enter actual',
        '<p class="sm muted" style="margin-bottom:10px">' +
          esc(k.name) +
          ' for ' +
          esc(e.name) +
          '. Target ' +
          k.target +
          '.</p>' +
          fld('Actual value', inp('v', cur ? cur.v : '', 'type="number" step="0.1" required')),
        (fd) => {
          const v = Number(fd.v)
          if (isNaN(v)) return 'Enter a number.'
          S.kv[e.id] = S.kv[e.id] || {}
          const d0 = S.kv[e.id][k.id] || { v: v, t: [] }
          d0.t = (d0.t || []).concat([v]).slice(-7)
          d0.v = v
          S.kv[e.id][k.id] = d0
          save()
          toast('Actual saved')
          render()
        },
      )
    },
    onew() {
      const lv = []
      if (isHR()) lv.push(['company', 'Company'])
      if (isLead()) lv.push(['dept', 'Department'])
      lv.push(['individual', 'Individual'])
      modal(
        'New OKR',
        fld('Level', sel('level', lv, lv[lv.length - 1][0])) +
          fld(
            'Department (for department OKRs)',
            sel(
              'dept',
              [...new Set(S.emps.map((e) => e.dept))].map((d) => [d, d]),
              me.dept,
            ),
          ) +
          fld('Objective', inp('objective', '', 'required')) +
          [1, 2, 3]
            .map(
              (i) =>
                '<div class="two" style="grid-template-columns:2fr 1fr 1fr 1fr">' +
                fld('Key result ' + i, inp('kr' + i, '', i === 1 ? 'required' : '')) +
                fld('Start', inp('s' + i, '', 'type="number" step="any"')) +
                fld('Target', inp('t' + i, '', 'type="number" step="any"')) +
                fld('Now', inp('c' + i, '', 'type="number" step="any"')) +
                '</div>',
            )
            .join(''),
        (fd) => {
          const krs = []
          for (let i = 1; i <= 3; i++) {
            if (fd['kr' + i] && fd['kr' + i].trim()) {
              const s = Number(fd['s' + i]),
                t = Number(fd['t' + i]),
                c = fd['c' + i] === '' ? s : Number(fd['c' + i])
              if ([s, t, c].some(isNaN)) return 'Fill start and target numbers for each key result.'
              krs.push([fd['kr' + i].trim(), s, t, c])
            }
          }
          if (!krs.length) return 'Add at least one key result.'
          if (krs.some((k) => k[1] === k[2])) return 'Start and target must be different.'
          const owner = fd.level === 'company' ? 'company' : fd.level === 'dept' ? fd.dept : (curSubj() || me).id
          if (
            fd.level === 'individual' &&
            S.okrs.filter((o) => o.level === 'individual' && o.owner === owner).length >= 3
          )
            return 'Maximum three personal OKRs per quarter.'
          S.okrs.push({
            id: uid('o'),
            level: fd.level,
            owner,
            objective: fd.objective.trim(),
            krs: krs.map((k) => ({ text: k[0], start: k[1], target: k[2], current: k[3] })),
            conf: 'on',
            note: '',
          })
          save()
          toast('OKR added')
          render()
        },
        'Add OKR',
      )
    },
    ocheck(d) {
      const o = S.okrs.find((x) => x.id === d.id)
      modal(
        'Weekly check-in',
        '<p class="t" style="margin-bottom:10px;font-weight:600">' +
          esc(o.objective) +
          '</p>' +
          o.krs
            .map((k, i) =>
              fld(esc(k.text) + ' (target ' + k.target + ')', inp('c' + i, k.current, 'type="number" step="any"')),
            )
            .join('') +
          fld(
            'Confidence',
            sel(
              'conf',
              [
                ['on', 'On track'],
                ['risk', 'At risk'],
                ['off', 'Off track'],
              ],
              o.conf,
            ),
          ) +
          fld('One line note', inp('note', o.note)),
        (fd) => {
          o.krs.forEach((k, i) => {
            const v = Number(fd['c' + i])
            if (!isNaN(v)) k.current = v
          })
          o.conf = fd.conf
          o.note = fd.note
          save()
          toast('Check-in saved')
          render()
        },
      )
    },
    odel(d) {
      modal(
        'Delete OKR',
        '<p>Delete this OKR and its progress?</p>',
        () => {
          S.okrs = S.okrs.filter((o) => o.id !== d.id)
          save()
          render()
        },
        'Delete',
        { danger: true },
      )
    },
    cnew() {
      const e = curSubj() || me
      modal(
        'Add ledger entry',
        fld('Type', sel('dim', DIMS, 'idea')) +
          fld('Title', inp('title', '', 'required')) +
          fld('Problem it solves, or evidence', txa('problem', '', 'required')) +
          fld('Expected benefit', inp('benefit', '')),
        (fd) => {
          S.contribs.push({
            id: uid('c'),
            emp: e.id,
            dim: fd.dim,
            title: fd.title.trim(),
            problem: fd.problem.trim(),
            benefit: fd.benefit,
            date: Date.now(),
            stage: 0,
            rej: false,
          })
          save()
          toast('Entry added for review')
          render()
        },
        'Submit',
      )
    },
    cadv(d) {
      const c = S.contribs.find((x) => x.id === d.id)
      c.stage = Math.min(3, c.stage + 1)
      if (c.stage === 2) c.rollout = Date.now()
      save()
      toast('Moved to ' + ['Submitted', 'Approved', 'Implemented', 'Verified'][c.stage])
      render()
    },
    cimp(d) {
      const c = S.contribs.find((x) => x.id === d.id)
      const funnel = c.dim === 'idea' || c.dim === 'improvement'
      modal(
        funnel ? 'Verify impact' : 'Verify entry',
        '<p class="sm muted" style="margin-bottom:10px">' +
          esc(c.title) +
          '</p>' +
          fld(
            funnel
              ? 'Verified result (before and after, from system data)'
              : 'Proof seen (certificate, demo, attendance)',
            txa('impact', '', 'required'),
          ) +
          (funnel
            ? fld(
                'Size of impact',
                sel(
                  'lvl',
                  [
                    ['normal', 'Normal'],
                    ['large', 'Large (+5 points)'],
                  ],
                  'normal',
                ),
              )
            : ''),
        (fd) => {
          c.impact = fd.impact.trim()
          c.impactLevel = fd.lvl || 'normal'
          c.stage = 3
          save()
          toast('Verified')
          render()
        },
        'Verify',
      )
    },
    crej(d) {
      const c = S.contribs.find((x) => x.id === d.id)
      modal(
        'Reject entry',
        '<p class="sm muted" style="margin-bottom:10px">' +
          esc(c.title) +
          '</p>' +
          fld('Reason (becomes feedback)', txa('why', '', 'required')),
        (fd) => {
          c.rej = true
          c.rejReason = fd.why.trim()
          save()
          render()
        },
        'Reject',
      )
    },
    cdel(d) {
      S.contribs = S.contribs.filter((c) => c.id !== d.id)
      save()
      render()
    },
    cstate(d) {
      const e = emp(d.e) || curSubj()
      const mine = S.contribs.filter((c) => c.emp === e.id && c.date > Date.now() - 90 * DAY && !c.rej)
      const ver = mine.filter((c) => c.stage >= 3)
      const imp = mine.filter((c) => (c.dim === 'idea' || c.dim === 'improvement') && c.stage >= 2)
      const txt =
        'CONTRIBUTION STATEMENT\n' +
        e.name +
        ' · ' +
        roleOf(e).name +
        '\nPeriod: last 90 days to ' +
        fmtD(Date.now()) +
        '\n\nPoints earned: ' +
        qPoints(e) +
        ' (growth score ' +
        Math.round(gScore(e)) +
        ' of 100)\nEntries logged: ' +
        mine.length +
        '\nVerified: ' +
        ver.length +
        '\nImplemented ideas and improvements: ' +
        imp.length +
        '\n\nVerified work\n' +
        (ver.length
          ? ver.map((c) => '- ' + DIMN[c.dim] + ': ' + c.title + (c.impact ? ' | Result: ' + c.impact : '')).join('\n')
          : '- None yet') +
        '\n\nPerformance index: ' +
        Math.round(comps(e).pi) +
        ' (' +
        band(comps(e).pi).name +
        ')\nRed flags (30 days): ' +
        taskStats(e).red
      modal('Contribution statement', '<div class="statement" id="stmt">' + esc(txt) + '</div>', null)
      const b = document.createElement('button')
      b.type = 'button'
      b.className = 'btn'
      b.textContent = 'Copy'
      b.onclick = () => {
        try {
          navigator.clipboard.writeText(txt).then(
            () => toast('Copied'),
            () => toast('Select the text and copy it'),
          )
        } catch {
          toast('Select the text and copy it')
        }
      }
      $('#mf .mact').prepend(b)
    },
    ftab(d) {
      fbTab = d.t
      render()
    },
    fnew() {
      const l = teamScope()
      modal(
        'Give feedback',
        fld('To', sel('to', empOpts(l), l[0] && l[0].id)) +
          fld(
            'Type',
            sel(
              'type',
              [
                ['appreciation', 'Appreciation'],
                ['coaching', 'Coaching'],
                ['correction', 'Correction'],
              ],
              'coaching',
            ),
          ) +
          fld('Situation (what happened)', txa('sit', '', 'required')) +
          fld('Behaviour (what the person did)', txa('beh', '', 'required')) +
          fld('Impact (what effect it had)', txa('imp', '', 'required')) +
          fld('Linked KPI (optional)', inp('kpi', '')),
        (fd) => {
          if (!fd.to) return 'Choose a person.'
          S.fb.push({
            id: uid('f'),
            from: me.id,
            to: fd.to,
            type: fd.type,
            sit: fd.sit.trim(),
            beh: fd.beh.trim(),
            imp: fd.imp.trim(),
            kpi: fd.kpi,
            date: Date.now(),
            ackAt: null,
            resp: '',
            due: fd.type === 'appreciation' ? null : Date.now() + 14 * DAY,
            result: null,
          })
          save()
          toast('Feedback logged')
          render()
        },
        'Send',
      )
    },
    fclose(d) {
      const f = S.fb.find((x) => x.id === d.id)
      f.result = 'Closed'
      save()
      render()
    },
    fack(d) {
      const f = S.fb.find((x) => x.id === d.id)
      modal(
        'Acknowledge feedback',
        fld('Your response (optional)', txa('resp', '')),
        (fd) => {
          f.ackAt = Date.now()
          f.resp = fd.resp.trim()
          save()
          toast('Acknowledged')
          render()
        },
        'Acknowledge',
      )
    },
    ffu(d) {
      const f = S.fb.find((x) => x.id === d.id)
      modal(
        'Improvement check',
        '<p class="sm muted" style="margin-bottom:10px">Has the linked behaviour or KPI improved since the feedback?</p>' +
          fld(
            'Result',
            sel(
              'r',
              [
                ['Yes', 'Yes, improved'],
                ['Partly', 'Partly'],
                ['No', 'No improvement'],
              ],
              'Yes',
            ),
          ),
        (fd) => {
          f.result = fd.r
          save()
          toast('Check recorded')
          render()
        },
      )
    },
    wnew() {
      const e = curSubj() || teamScope()[0]
      if (!e) return toast('Choose a person.')
      const lv = topLevel(e)
      const maxL = isHR() ? 4 : 1
      const opts = LEVELS.map((l, i) => [i, i + '. ' + l]).filter((o) => o[0] >= 1 && o[0] <= maxL)
      modal(
        'Issue warning',
        fld('Employee', sel('emp', empOpts(subjects().filter((x) => x.id !== me.id)), e.id)) +
          fld(
            'Level',
            sel('level', opts, Math.min(maxL, Math.max(1, lv + 1))),
            isHR() ? '' : 'Managers log level 1. Written notices and above need HR.',
          ) +
          fld('Reason', inp('reason', '', 'required')) +
          fld(
            'Evidence (required): system records that triggered this',
            txa(
              'evidence',
              '',
              'required placeholder="For example: 4 red flags between dates, task names, KPI values"',
            ),
          ) +
          fld('Improvement plan (required for level 3)', txa('plan', '')) +
          '<label class="chk"><input type="checkbox" name="conduct" style="width:auto"> <span>Conduct issue (can skip levels)</span></label>',
        (fd) => {
          const x = emp(fd.emp),
            L = Number(fd.level)
          if (!x) return 'Choose a person.'
          if (!fd.evidence.trim()) return 'No evidence, no warning. Add the system records.'
          if (L === 3 && !fd.plan.trim()) return 'A final warning needs a 30-day improvement plan.'
          if (!fd.conduct && L > Math.max(1, topLevel(x) + 1))
            return (
              'Performance warnings follow the ladder. The next level for this person is ' +
              Math.max(1, topLevel(x) + 1) +
              '. Tick conduct only for conduct issues.'
            )
          S.warns.push({
            id: uid('w'),
            emp: x.id,
            level: L,
            conduct: !!fd.conduct,
            reason: fd.reason.trim(),
            evidence: fd.evidence.trim(),
            plan: fd.plan.trim(),
            by: me.id,
            date: Date.now(),
            resp: '',
            exp: Date.now() + 90 * DAY,
            closed: false,
          })
          subj = x.id
          save()
          toast('Warning recorded')
          render()
        },
        'Record warning',
      )
    },
    wresp(d) {
      const w = S.warns.find((x) => x.id === d.id)
      modal('Your response', fld('Response', txa('r', '', 'required')), (fd) => {
        w.resp = fd.r.trim()
        save()
        render()
      })
    },
    wclose(d) {
      const w = S.warns.find((x) => x.id === d.id)
      w.closed = true
      save()
      toast('Warning closed')
      render()
    },
    hself(d) {
      const h = S.hikes[d.e] || {}
      modal(
        'Hike justification sheet',
        fld(
          'Self-assessment: what did you contribute this period?',
          txa('self', h.self, 'required rows="5"'),
          'Use your scorecard and contribution statement as evidence.',
        ) + fld('Increment you are asking for (%)', inp('ask', h.ask, 'type="number" min="0" step="0.5"')),
        (fd) => {
          S.hikes[d.e] = Object.assign(h, { self: fd.self.trim(), ask: fd.ask })
          save()
          toast('Sheet saved')
          render()
        },
      )
    },
    hrec(d) {
      const h = S.hikes[d.e] || {}
      const b = band(comps(emp(d.e)).pi)
      modal(
        'Manager recommendation',
        '<p class="sm muted" style="margin-bottom:10px">Band range for this index: ' +
          b.lo +
          '% to ' +
          b.hi +
          '%.</p>' +
          fld('Recommended increment (%)', inp('rec', h.rec, 'type="number" min="0" step="0.5" required')) +
          fld('Reason', txa('note', h.recNote, 'required')),
        (fd) => {
          S.hikes[d.e] = Object.assign(h, { rec: fd.rec, recNote: fd.note.trim() })
          save()
          render()
        },
      )
    },
    hdec(d) {
      const h = S.hikes[d.e] || {}
      modal(
        'Hike decision',
        fld(
          'Decision',
          sel(
            'dec',
            [
              ['Approved', 'Approved'],
              ['Hold', 'Hold'],
              ['Declined', 'Declined'],
            ],
            h.decision || 'Approved',
          ),
        ) +
          fld(
            'Final increment (%)',
            inp('final', h.final != null ? h.final : h.rec, 'type="number" min="0" step="0.5"'),
          ) +
          fld('Note', txa('note', h.decNote)),
        (fd) => {
          S.hikes[d.e] = Object.assign(h, { decision: fd.dec, final: fd.final, decNote: fd.note.trim() })
          save()
          render()
        },
      )
    },
    pvar(d) {
      const e = emp(d.e)
      modal(
        'Monthly variable pay',
        fld(
          'Variable pay at 100% target for ' + esc(e.name) + ' (₹)',
          inp('v', e.variable, 'type="number" min="0" required'),
        ),
        (fd) => {
          e.variable = Number(fd.v)
          save()
          render()
        },
      )
    },
    plock() {
      const rows = visibleEmps()
        .filter(scored)
        .map((e) => {
          const r = payRow(e, payMonth)
          return {
            id: e.id,
            name: e.name,
            K: r.K,
            slab: r.slab,
            tf: r.tf,
            amt: r.amt,
            note: r.note,
            variable: r.variable,
          }
        })
      modal(
        'Lock ' + payMonth,
        "<p>Locking freezes this month's payouts. Later changes to scores will not alter them.</p>",
        () => {
          S.locks[payMonth] = { at: Date.now(), rows }
          save()
          toast('Month locked')
          render()
        },
        'Lock month',
      )
    },
    rtab(d) {
      charterRole = d.id
      render()
    },
    rnew() {
      modal(
        'New role',
        fld('Role name', inp('name', '', 'required')) + fld('KRAs, one per line', txa('kras', '', 'rows="4"')),
        (fd) => {
          const id = 'r' + S.nid++
          S.roles.push({
            id,
            name: fd.name.trim(),
            kras: fd.kras
              .split('\n')
              .map((x) => x.trim())
              .filter(Boolean),
            metrics: [],
            tpls: [],
            kpis: [],
          })
          charterRole = id
          save()
          render()
        },
      )
    },
    rkra(d) {
      const r = S.roles.find((x) => x.id === d.id)
      modal('Edit KRAs', fld('One per line', txa('kras', r.kras.join('\n'), 'rows="6"')), (fd) => {
        r.kras = fd.kras
          .split('\n')
          .map((x) => x.trim())
          .filter(Boolean)
        save()
        render()
      })
    },
    knew(d) {
      kpiForm(d.id, null)
    },
    kedit(d) {
      kpiForm(d.id, d.k)
    },
    kdel(d) {
      const r = S.roles.find((x) => x.id === d.id)
      modal(
        'Remove KPI',
        '<p>Remove this KPI from the role? Recorded actuals stay but stop counting.</p>',
        () => {
          r.kpis = r.kpis.filter((k) => k.id !== d.k)
          save()
          render()
        },
        'Remove',
        { danger: true },
      )
    },
    pnew() {
      personForm(null)
    },
    pedit(d) {
      personForm(d.e)
    },
    pdel(d) {
      const e = emp(d.e)
      modal(
        'Remove person',
        '<p>Remove ' +
          esc(e.name) +
          ' from the system? This removes their Performance OS profile only. CRM access and history stay unchanged.</p>',
        () => {
          S.emps = S.emps.filter((x) => x.id !== e.id)
          S.tasks = S.tasks.filter((t) => t.assignee !== e.id)
          S.reports = S.reports.filter((r) => r.emp !== e.id)
          S.contribs = S.contribs.filter((c) => c.emp !== e.id)
          S.fb = S.fb.filter((f) => f.to !== e.id && f.from !== e.id)
          S.warns = S.warns.filter((w) => w.emp !== e.id)
          S.okrs = S.okrs.filter((o) => o.owner !== e.id)
          S.emps.forEach((x) => {
            if (x.mgr === e.id) x.mgr = null
          })
          save()
          render()
        },
        'Remove',
        { danger: true },
      )
    },
    dexp() {
      modal(
        'Export data',
        '<p class="sm muted" style="margin-bottom:8px">Copy this text and keep it somewhere safe. Paste it into Import to restore.</p><textarea rows="10" readonly style="width:100%;font-family:monospace;font-size:12px" id="expTa">' +
          esc(JSON.stringify(S)) +
          '</textarea>',
        null,
      )
      const b = document.createElement('button')
      b.type = 'button'
      b.className = 'btn'
      b.textContent = 'Copy'
      b.onclick = () => {
        try {
          navigator.clipboard.writeText(JSON.stringify(S)).then(
            () => toast('Copied'),
            () => {
              $('#expTa').select()
              toast('Press copy on your keyboard')
            },
          )
        } catch {
          $('#expTa').select()
        }
      }
      $('#mf .mact').prepend(b)
    },
    dimp() {
      modal(
        'Import data',
        '<p class="sm muted" style="margin-bottom:8px">Paste exported data. This restores a private working copy. Live CRM records stay unchanged.</p><textarea name="raw" rows="8" required style="width:100%;font-family:monospace;font-size:12px"></textarea>',
        (fd) => {
          let x
          try {
            x = JSON.parse(fd.raw)
          } catch {
            return 'That is not valid exported data.'
          }
          if (!x.emps || !x.roles || !x.set) return 'That data is missing people, roles or settings.'
          if (x.v !== 2) return 'This export is from an older version and cannot be imported.'
          if (!x.set.workDays) x.set.workDays = [1, 2, 3, 4, 5, 6]
          startPreview(x)
          toast('Data imported')
          render()
        },
        'Replace data',
        { danger: true },
      )
    },
    dsample() {
      modal(
        'Load sample data',
        '<p>Preview the sample team and numbers? Live CRM records will stay unchanged.</p>',
        () => {
          startPreview(mkSeed())
          render()
        },
        'Load sample',
        { danger: true },
      )
    },
    dfresh() {
      modal(
        'Start fresh',
        '<p>Return to the live HR directory and discard the private working copy?</p>',
        () => {
          restoreLive()
          view = 'people'
          subj = null
          toast('Clean system ready')
          render()
        },
        'Start fresh',
        { danger: true },
      )
    },
  }
  const MODES = [
    ['task', 'Task completion on time'],
    ['ratio', 'Ratio of two daily numbers, in percent'],
    ['rate', 'Ratio of two daily numbers, as a rate (cost, per day)'],
    ['sum', 'Total of one daily number over 30 days'],
    ['avg', 'Daily average of one number'],
    ['team', 'Team task completion (for managers)'],
    ['manual', 'Entered by the manager'],
  ]
  function kpiForm(rid, kid) {
    const r = S.roles.find((x) => x.id === rid)
    const k = kid
      ? r.kpis.find((x) => x.id === kid)
      : { name: '', unit: '%', dir: 'higher', target: '', floor: '', w: 10, mode: 'task', a: '', b: '' }
    const mo = [['', 'None']].concat(r.metrics.map((m) => [m[0], m[1]]))
    modal(
      kid ? 'Edit KPI' : 'Add KPI',
      fld('Name', inp('name', k.name, 'required')) +
        fld('How it is calculated', sel('mode', MODES, k.mode || 'manual')) +
        '<div class="two">' +
        fld('First daily number (top of the ratio)', sel('a', mo, k.a || ''), 'For total, average or ratio KPIs') +
        fld('Second daily number (bottom of the ratio)', sel('b', mo, k.b || ''), 'Only for ratio and rate KPIs') +
        fld(
          'Unit',
          sel(
            'unit',
            [
              ['%', 'Percent'],
              ['count', 'Count'],
              ['₹', 'Rupees'],
            ],
            k.unit,
          ),
        ) +
        fld(
          'Direction',
          sel(
            'dir',
            [
              ['higher', 'Higher is better'],
              ['lower', 'Lower is better'],
            ],
            k.dir,
          ),
        ) +
        fld('Target', inp('target', k.target, 'type="number" step="any" required')) +
        fld('Worst value (lower is better only)', inp('floor', k.floor, 'type="number" step="any"')) +
        fld('Weight', inp('w', k.w, 'type="number" min="0" required')) +
        '</div>',
      (fd) => {
        const o = {
          id: kid || 'k' + S.nid++,
          name: fd.name.trim(),
          unit: fd.unit,
          dir: fd.dir,
          target: Number(fd.target),
          floor: Number(fd.floor || 0),
          w: Number(fd.w),
          mode: fd.mode,
          a: fd.a || null,
          b: fd.b || null,
          src: SRC[fd.mode],
        }
        if ((fd.mode === 'ratio' || fd.mode === 'rate') && (!o.a || !o.b))
          return 'Choose both daily numbers for a ratio.'
        if ((fd.mode === 'sum' || fd.mode === 'avg') && !o.a) return 'Choose the daily number to total or average.'
        if (o.dir === 'lower' && !(o.floor > o.target))
          return 'For a lower-is-better KPI, the worst value must be above the target.'
        if (kid) Object.assign(k, o)
        else r.kpis.push(o)
        save()
        render()
      },
    )
  }
  function tplForm(rid, tid) {
    const r = S.roles.find((x) => x.id === rid)
    const t = tid ? r.tpls.find((x) => x.id === tid) : { title: '', freq: 'daily', time: '18:00', day: null, kpi: null }
    const ko = [['', 'Task discipline only']].concat(r.kpis.filter((k) => k.mode === 'task').map((k) => [k.id, k.name]))
    modal(
      tid ? 'Edit recurring task' : 'Add recurring task',
      fld('Task', inp('title', t.title, 'required')) +
        '<div class="two">' +
        fld(
          'Repeats',
          sel(
            'freq',
            [
              ['daily', 'Every working day'],
              ['weekly', 'Weekly'],
              ['monthly', 'Monthly'],
            ],
            t.freq,
          ),
        ) +
        fld('Due by', inp('time', t.time, 'type="time" required')) +
        fld(
          'Weekday (weekly)',
          sel(
            'wd',
            WD.map((d, i) => [i, d]),
            t.freq === 'weekly' ? t.day : 1,
          ),
        ) +
        fld('Day of month (monthly)', inp('md', t.freq === 'monthly' ? t.day : 1, 'type="number" min="1" max="31"')) +
        '</div>' +
        fld('Counts toward KPI', sel('kpi', ko, t.kpi || ''), 'Only task-based KPIs can be linked.'),
      (fd) => {
        const o = {
          title: fd.title.trim(),
          freq: fd.freq,
          time: fd.time,
          day: fd.freq === 'weekly' ? Number(fd.wd) : fd.freq === 'monthly' ? Number(fd.md) : null,
          kpi: fd.kpi || null,
        }
        if (tid) Object.assign(t, o)
        else {
          o.id = r.id + '_t' + S.nid++
          o.createdAt = Date.now()
          r.tpls.push(o)
        }
        save()
        toast('Saved. New tasks appear from the next generation.')
        render()
      },
    )
  }
  Object.assign(ACT, {
    tgen() {
      const n = Date.now()
      const c = genTasks(S, n, n + 6 * DAY, true)
      save()
      toast(
        c
          ? c + ' recurring tasks created for the next 7 days'
          : 'All recurring tasks for the next 7 days already exist',
      )
      render()
    },
    tplnew(d) {
      tplForm(d.id, null)
    },
    tpledit(d) {
      tplForm(d.id, d.t)
    },
    tpldel(d) {
      const r = S.roles.find((x) => x.id === d.id)
      modal(
        'Remove recurring task',
        '<p>Stop creating this task from now on? Tasks already created stay.</p>',
        () => {
          r.tpls = r.tpls.filter((t) => t.id !== d.t)
          save()
          render()
        },
        'Remove',
        { danger: true },
      )
    },
    metnew(d) {
      const r = S.roles.find((x) => x.id === d.id)
      modal(
        'Add daily number',
        fld('What is counted', inp('label', '', 'required placeholder="For example: Appointments booked"')),
        (fd) => {
          r.metrics.push(['m' + S.nid++, fd.label.trim()])
          save()
          render()
        },
      )
    },
    metdel(d) {
      const r = S.roles.find((x) => x.id === d.id)
      const used = r.kpis.find((k) => k.a === d.m || k.b === d.m)
      if (used) {
        toast('Used by the KPI: ' + used.name + '. Change that KPI first.')
        return
      }
      r.metrics = r.metrics.filter((m) => m[0] !== d.m)
      save()
      render()
    },
  })
  function personForm(id) {
    const e = id
      ? emp(id)
      : { name: '', roleId: 'counselor', sys: 'employee', mgr: '', dept: '', joined: Date.now(), variable: 0 }
    modal(
      id ? 'Edit person' : 'Add person',
      fld('Name', inp('name', e.name, 'required')) +
        '<div class="two">' +
        fld(
          'Role',
          sel(
            'roleId',
            S.roles.map((r) => [r.id, r.name]),
            e.roleId,
          ),
        ) +
        fld('Access level', sel('sys', SYS, e.sys)) +
        fld(
          'Reports to',
          sel(
            'mgr',
            empOpts(
              S.emps.filter((x) => x.id !== e.id && x.sys !== 'employee'),
              'No one',
            ),
            e.mgr || '',
          ),
        ) +
        fld('Department', inp('dept', e.dept, 'required')) +
        fld('Joined', inp('joined', toDateInput(e.joined), 'type="date" required')) +
        fld('Monthly variable pay (₹)', inp('variable', e.variable, 'type="number" min="0"')) +
        '</div>',
      (fd) => {
        const j = new Date(fd.joined).getTime()
        if (isNaN(j)) return 'Enter the joining date.'
        const o = {
          name: fd.name.trim(),
          roleId: fd.roleId,
          sys: fd.sys,
          mgr: fd.mgr || null,
          dept: fd.dept.trim(),
          joined: j,
          variable: Number(fd.variable || 0),
        }
        if (id) Object.assign(e, o)
        else {
          const ne = Object.assign({ id: uid('e') }, o)
          S.emps.push(ne)
          S.kv[ne.id] = {}
          genTasks(S, Date.now(), Date.now() + 6 * DAY, true)
        }
        save()
        toast('Saved')
        render()
      },
    )
  }
  listen('click', (ev) => {
    if (!ev.target.closest || !ev.target.closest('.pxo,.pxo-m')) return
    const a = ev.target.closest('[data-act]')
    if (!a) return
    const f = Object.hasOwn(ACT, a.dataset.act) && ACT[a.dataset.act]
    if (!f) return
    try {
      f(a.dataset, a)
    } catch (err) {
      console.error(err)
      toast('Something went wrong. Please try again.')
    }
  })
  listen('change', (ev) => {
    if (!ev.target.closest || !ev.target.closest('.pxo,.pxo-m')) return
    const a = ev.target.closest('[data-change]')
    if (!a) return
    const k = a.dataset.change
    if (k === 'asUser') {
      me = emp(a.value)
      subj = null
      taskEmp = 'all'
      fbTab = 'inbox'
      taskTab = 'open'
      dashMode = isLead() && scored(me) ? 'team' : isLead() ? 'team' : 'me'
      if (!allowed(view)) view = 'home'
      render()
    } else if (k === 'subj') {
      subj = a.value
      render()
    } else if (k === 'taskEmp') {
      taskEmp = a.value
      render()
    } else if (k === 'payMonth') {
      payMonth = a.value
      render()
    } else if (k === 'beh') {
      S.beh[a.dataset.e] = Number(a.value)
      $('#behv').textContent = a.value
      save()
      render()
    }
  })
  listen('input', (ev) => {
    const a = ev.target
    if (a.id === 'behr') {
      const v = $('#behv')
      if (v) v.textContent = a.value
    }
  })
  listen('keydown', (ev) => {
    const m = $('#pxo-modal')
    if (ev.key === 'Escape' && m && !m.hidden) closeModal()
  })
  function shellHTML() {
    return '<div class="pxo"><header class="top"><div class="brand"><div class="logo"><i></i></div><div>Manovaidya Performance OS<small>KRA, KPI, daily reporting, growth, review · people from the HR directory</small></div></div><div class="who"><label for="pxo-as">Viewing as</label><select id="pxo-as" data-change="asUser"></select></div><span class="save" id="pxo-save" role="status">Starting</span></header><div class="shell"><nav class="rail" id="pxo-rail" aria-label="Modules"></nav><div id="pxo-main" tabindex="-1" style="padding:20px clamp(14px,2.5vw,28px) 48px;min-width:0"></div></div></div>'
  }

  // Build only the elements used by this page, including the inline score charts.
  // Never attach event attributes, scripts, embedded documents or imported URLs.
  function put(target, html) {
    const template = document.createElement('template')
    template.innerHTML = html
    const tags = new Set(
      'a article b br button circle dd div dl dt em fieldset form h1 h2 h3 h4 header i input label li nav ol optgroup option p path polyline rect section select small span strong svg table tbody td textarea th thead tr ul line text'.split(
        ' ',
      ),
    )
    for (const el of template.content.querySelectorAll('*')) {
      if (!tags.has(el.localName)) {
        el.remove()
        continue
      }
      for (const attr of [...el.attributes]) {
        if (
          !/^(class|id|aria-[a-z-]+|data-[a-z-]+|style|role|tabindex|for|name|type|value|step|min|max|placeholder|required|readonly|checked|selected|disabled|hidden|rows|title|width|height|viewBox|fill|stroke[-a-z]*|points|d|transform|cx|cy|x|y|r|x1|x2|y1|y2|opacity|target|rel)$/.test(
            attr.name,
          ) &&
          !(attr.name === 'href' && el.localName === 'a' && attr.value === DOC_URL)
        )
          el.removeAttribute(attr.name)
        if (attr.name === 'style' && /url\s*\(|@import/i.test(attr.value)) el.removeAttribute('style')
      }
    }
    target.replaceChildren(template.content)
  }
  function prefill(metric, date) {
    const row = data.daily?.find((d) => d._id === date)
    return row?.[metric] ?? ''
  }
  function startPreview(state) {
    if (user.role !== 'owner') return
    const required = ['roles', 'emps', 'tasks', 'reports', 'okrs', 'contribs', 'fb', 'warns']
    if (!required.every((key) => Array.isArray(state[key])) || !state.emps.length || !state.set?.w)
      throw Error('Invalid export')
    const previous = S,
      prior = me
    try {
      S = state
      me = S.emps.find((e) => e.sys === 'owner') || S.emps[0]
      subj = null
      view = 'home'
      render()
      preview = true
      setSaveLabel('Private preview', false)
    } catch (err) {
      S = previous
      me = prior
      render()
      throw err
    }
  }
  function restoreLive() {
    preview = false
    S = structuredClone(baseline)
    me = emp(userId)
    subj = null
    setSaveLabel('Saved to shared storage', true)
  }
  function save() {
    if (preview) {
      setSaveLabel('Private preview', false)
      return
    }
    if (saving || !permissions.edit || me.id !== userId) {
      S = structuredClone(baseline)
      fixMe()
      toast('Read only')
      return
    }
    saving = true
    setSaveLabel('Saving…', false)
    root.querySelector('.pxo').inert = true
    store
      .persist(baseline, S, pts)
      .then(() => {
        baseline = structuredClone(S)
        if (active) setSaveLabel('Saved to shared storage', true)
      })
      .catch((error) => {
        if (!active) return
        S = structuredClone(baseline)
        fixMe()
        setSaveLabel('Not saved', false)
        toast.pending = error.message
      })
      .finally(() => {
        saving = false
        if (!active) return
        if (toast.pending) {
          toast(toast.pending)
          toast.pending = null
        }
        root.querySelector('.pxo').inert = false
        render()
      })
  }
  function crmActions() {
    if (preview) return
    const e = curSubj()
    const p = data.people.find((person) => person._id === e?.id)
    const actions = $('#pxo-main .head .actions')
    if (!actions) return
    const button = (label, handler, edit = false) => {
      if (edit && (!permissions.edit || userId !== me.id)) return
      const b = document.createElement('button')
      b.className = 'btn ghost xs'
      b.textContent = label
      b.onclick = handler
      actions.appendChild(b)
    }
    if (view === 'charter') {
      const templates = data.templates.filter((t) =>
        S.emps.some(
          (employee) =>
            employee.roleId === charterRole &&
            data.people.find((person) => person._id === employee.id)?.role === t.ownerRole,
        ),
      )
      if (templates.length)
        button('Recurring tasks', () =>
          modal(
            'Recurring tasks',
            templates
              .map(
                (t) =>
                  '<p>' +
                  esc(t.text) +
                  ' · ' +
                  esc({ d: 'Daily', w: 'Weekly', m: 'Monthly' }[t.frequency]) +
                  ' · ' +
                  esc(t.proof) +
                  '</p>',
              )
              .join(''),
            null,
          ),
        )
    }
    if (!p) return
    if (view === 'scorecard' && permissions.score)
      button('Full scorecard', () => go('score', { person: p._id, tab: 'card' }))
    if (view === 'review') {
      const history = data.entries.filter((r) => r.person === p._id && r.kind === 'review')
      if (history.length)
        button('Reviews', () =>
          modal(
            'Reviews',
            history
              .map(
                (r) =>
                  '<div class="card"><h3>' +
                  esc(r.title) +
                  '</h3><p>' +
                  fmtD(r.createdAt) +
                  ' · ' +
                  esc(r.notes) +
                  '</p><p>' +
                  esc(r.decision || '') +
                  ' ' +
                  esc(r.hike != null ? r.hike + '%' : '') +
                  '</p></div>',
              )
              .join(''),
            null,
          ),
        )
      if (isLead() && e.id !== userId)
        button(
          'Record review',
          () =>
            modal(
              'Record review',
              fld('Review title', inp('title', '', 'required')) +
                fld(
                  'Behaviour score (0–100)',
                  inp('behaviour', S.beh[e.id], 'type="number" min="0" max="100" required'),
                ) +
                fld('Outcome and next steps', txa('notes', '', 'required')) +
                (user.role === 'owner'
                  ? fld('Proposed hike % (optional)', inp('hike', '', 'type="number" min="0" max="100" step="0.5"'))
                  : ''),
              (fd) => {
                submitRecord('/performance/entries', { ...fd, kind: 'review', person: e.id })
                return false
              },
            ),
          true,
        )
    }
    if (view === 'report' && userId === e.id && permissions.work) {
      const existing = data.reports.find((r) => r.user === e.id && r.date === data.today)
      if (existing)
        button(
          'Edit report',
          () =>
            modal(
              'Daily report',
              fld('What was finished', txa('done', existing.done, 'required')) +
                fld('Blockers', txa('blockers', existing.blockers)) +
                fld('Plan for tomorrow', txa('plan', existing.plan, 'required')),
              (fd) => {
                submitRecord('/performance/reports', { ...fd, date: data.today })
                return false
              },
            ),
          true,
        )
    }
  }
  async function submitRecord(path, body) {
    const btn = $('#mf [type=submit]')
    btn.disabled = true
    try {
      await api.post(path, body)
      if (active) {
        closeModal()
        root.host.dataset.resume = view
        root.host.dataset.subject = subj || ''
        await reload()
      }
    } catch (err) {
      if (active && $('#merr')) $('#merr').textContent = err.message
    } finally {
      btn.disabled = false
    }
  }
  function controls() {
    crmActions()
    const readonly = !permissions.edit || (!preview && me.id !== userId)
    const navigation = ['nav', 'go', 'dash', 'ttab', 'ftab', 'rtab', 'cstate', 'dexp', 'mclose', 'fullscore']
    for (const btn of root.querySelectorAll('#pxo-main [data-act]')) {
      const action = btn.dataset.act
      if (navigation.includes(action)) continue
      if (
        readonly ||
        (!preview &&
          ((action === 'tnew' && !isLead()) ||
            (action === 'tgen' && !isLead()) ||
            (['hrec', 'hdec', 'kenter', 'wclose', 'cadv', 'cimp', 'crej'].includes(action) &&
              curSubj()?.id === userId) ||
            (action === 'cnew' && curSubj()?.id !== userId && data.people.some((p) => p._id === curSubj()?.id)) ||
            (!permissions.work && ['tnew', 'tdone', 'text', 'tapp', 'tden', 'tdel', 'tgen'].includes(action)) ||
            (!permissions.settings &&
              ['rkra', 'knew', 'kedit', 'kdel', 'rnew', 'tplnew', 'tpldel', 'tpledit', 'metnew', 'metdel'].includes(
                action,
              )) ||
            (['tapp', 'tden'].includes(action) && T(btn.dataset.id)?.assignee === userId)))
      )
        btn.disabled = true
    }
    for (const field of root.querySelectorAll(
      '#pxo-main form input,#pxo-main form textarea,#pxo-main form select,#pxo-main form button,#behr',
    )) {
      if (readonly || (!permissions.work && field.closest('#repForm'))) field.disabled = true
    }
    if (!preview && view === 'tasks') {
      for (const btn of root.querySelectorAll('[data-act="tdel"]')) if (!isLead()) btn.disabled = true
    }
    const date = $('#repForm select[name=date]')
    if (date)
      date.onchange = () => {
        for (const [id] of roleOf(me).metrics) $('#f_m_' + id).value = prefill(id, date.value)
      }
    if (!preview && me.id !== userId) setSaveLabel('Read only', false)
    else if (!preview && !saving && $('#pxo-save').textContent === 'Read only')
      setSaveLabel('Saved to shared storage', true)
    if (!preview && view === 'people') {
      // Directory access levels are controlled by CRM. Performance profiles cannot grant logins.
      for (const btn of root.querySelectorAll('[data-act=pedit]'))
        if (data.people.some((p) => p._id === btn.dataset.e)) btn.dataset.linked = 'true'
    }
  }
  const originalEdit = ACT.pedit
  ACT.pedit = (d) => {
    originalEdit(d)
    if (d.linked && $('#f_sys')) {
      const level = $('#f_sys')
      for (const opt of level.options) opt.disabled = !opt.selected
    }
  }
  const aliases = { okr: 'okrs', warning: 'warnings', incentive: 'incentives' }
  view = root.host.dataset.resume || aliases[tab] || tab || 'home'
  subj = root.host.dataset.subject || personId || null
  delete root.host.dataset.resume
  delete root.host.dataset.subject
  if (view === 'tasks' && personId) taskEmp = personId
  if (view === 'feedback' && ['owner', 'head'].includes(user.role)) fbTab = 'all'
  const style = document.createElement('style')
  style.textContent = styles
  put(
    root,
    shellHTML() +
      '<div class="mask pxo-m" id="pxo-modal" hidden></div><div class="toast pxo-m" id="pxo-toast" role="status" hidden></div>',
  )
  root.prepend(style)
  S = store.load(DEFAULT_SET(), mkRoles())
  me = emp(userId)
  const now = Date.now()
  const start = data.charterStart ? new Date(data.charterStart).getTime() : now
  genTasks(S, Math.max(start, now - 99 * DAY), now + 6 * DAY, false)

  S.tasks = S.tasks
    .map((t) => (t.key ? store.restoreTask(t) : t))
    .filter((t) => !t.key || t.due >= start || t.closedAt || t.ext)
  baseline = structuredClone(S)
  render()
  setSaveLabel('Saved to shared storage', true)
  return () => {
    active = false
    controller.abort()
    clearTimeout(toast.t)
    root.replaceChildren()
  }
}
