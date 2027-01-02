const mongoose = require('mongoose');
const Patient = require('../models/Patient');
const PurchaseOrder = require('../models/PurchaseOrder');
const MedicineJob = require('../models/MedicineJob');
const { cached } = require('../utils/readCache');
const StockItem = require('../models/StockItem');
const { stockCodeQuery, stockCodeMap, findStockItem } = require('../utils/stockCodes');
const { asyncHandler } = require('../middleware/errorHandler');
const { ROLES, isAdminLike } = require('../constants/roles');
const { STAGES: PHASES } = require('../constants/treatmentStages');
const { AGE_BANDS, supplyOption, ageBandFor, customLength } = require('../constants/supplyPlans');
const { formulationFor, blankSheetFor, templateSheetFor, sampleBandOf, stockNeeds, unlinkedLines, chitsFor, applyOverrides, linkByName } = require('../constants/formulationMaster');
const { STAGES, STAGE_INDEX, stageRoles, buildJobView } = require('../utils/medicineJobFlow');
const { paymentSummary, ensureSupplyRound, requestKey, roundOwnerKey } = require('../utils/transitFlow');
// The hand-over fields of `transit` belong to the newest supply of the phase; a job of an earlier supply leaves them.
const ownsRound = (phaseEntry, request) => { const owner = phaseEntry?.transit ? roundOwnerKey(phaseEntry) : ''; return !owner || owner === requestKey(request); };
const { phaseAge } = require('../utils/phaseAge');
const { canOverrideFixed, fixedSupplyPlan, fixedReadyDate, dispatchDelayInput } = require('../utils/medicineDelay');
const { patientDocuments } = require('../utils/patientDocuments');
const { paymentForRequest } = require('../utils/poPayment');
const { handedOverRequestIds } = require('../utils/legacyHandover');
const { getMaster } = require('../utils/formulationMasterStore');
const { emitMedicineJobChanged } = require('../realtime/salesSheetSocket');
const { moveStock } = require('./stockController');
const { linkNewMedicines, NEW_MEDICINE_OPENING } = require('../utils/newSheetStock');
const { attachStockFormulas } = require('../utils/stockFormula');
const { DAY_MS, FOLLOWUP_STATUSES, releaseView } = require('../utils/medicineRelease');
const { releasePaymentReview } = require('../utils/releasePaymentReview');
const { phasePurchaseOrders } = require('../utils/poPayment');
const { closedPatientIds, withoutClosedPatients, assertPatientOpen, CLOSED_MESSAGE } = require('../utils/closedPatients');
const { findScopeEntry, scopeView, cleanScopeEdit, saveScopeEdit } = require('../utils/treatmentScope');

const JOB_ROLES = [ROLES.ADMIN, ROLES.DOCTOR, ROLES.MEDICINE_DEPARTMENT];
const JOB_VIEW_ROLES = [...JOB_ROLES, ROLES.IN_TRANSIT, ROLES.ASSISTANT_DOCTOR];
const fail = (message, statusCode = 400) => { throw Object.assign(new Error(message), { statusCode }); };
// The Manager fills every stage the Admin can (the stage lists name the Admin only).
const stepRole = (user) => (isAdminLike(user) ? ROLES.ADMIN : user.role);
const clean = (v, max = 300) => String(v ?? '').trim().slice(0, max);
const parseJson = (value, fallback) => { if (value == null || value === '') return fallback; if (typeof value !== 'string') return value; try { return JSON.parse(value); } catch { return fallback; } };
const parseDay = (value, label) => { const t = clean(value, 40); if (!t) return null; const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(t) ? `${t}T00:00:00.000+05:30` : t); if (Number.isNaN(d.getTime())) fail(`Enter a valid ${label}`); return d; };
const fileItems = (files = []) => files.map((f) => ({ url: `/uploads/medicine/${f.filename}`, fileName: f.originalname }));
const event = (job, user, action, details = '') => job.events.push({ at: new Date(), action, details, byName: user.name, byRole: user.role });
const logActivity = (patient, user, action, details = '') => patient.activityLog.push({ action, details, actorName: user.name, actorRole: user.role });

const allRequests = (stage) => [...(stage.medicineRequests || []), ...(stage.medicineRequest && stage.medicineRequest.status && stage.medicineRequest.status !== 'not_requested' ? [stage.medicineRequest] : [])];
const findRequest = (stage, requestId) => allRequests(stage).find((r) => (r.requestId || 'legacy') === requestId) || null;

const loadPatientAndRequest = async (job) => {
  const patient = await Patient.findById(job.patient);
  if (!patient) fail('Patient not found', 404);
  const stage = patient.stages.find((s) => s.number === job.phase);
  const request = stage ? findRequest(stage, job.requestId) : null;
  if (!stage || !request) fail('The medicine request of this job was not found on the patient', 404);
  return { patient, stage, request };
};

// The payment status of the job's PO (other POs of the phase are paid on their own).
const paymentOf = async (patient, stage, request) => {
  const pay = await paymentForRequest(patient, stage, request);
  return { totalAmount: pay.totalAmount, amountPaid: pay.amountPaid, remaining: pay.remaining, pendingCount: pay.pendingCount, waived: Boolean(pay.waived), patientApproved: (patient.approvalStatus || 'approved') === 'approved', hold: Boolean(stage.transit?.holdActive || stage.transit?.removedAt), releasable: (patient.approvalStatus || 'approved') === 'approved' && require('../utils/poPayment').paymentCleared(pay) && !(stage.transit?.holdActive || stage.transit?.removedAt) };
};

const isoOf = (value) => (value ? new Date(value).toISOString() : null);

// Step 0 of the job: the request as it came in from In Transit, with where each value came from.
const requestDetailsOf = ({ job, patient, stage, request, po }) => ({
  status: request.status || '',
  caseCategory: request.caseCategory || job.caseCategory || '',
  medicines: request.medicines || '',
  notes: request.notes || '',
  requestedAt: isoOf(request.requestedAt || job.requestedAt),
  requestedByName: request.requestedByName || job.requestedByName || '',
  readyByDate: isoOf(request.readyByDate || job.readyByDate),
  // Fixed by post counselling on the PO paper, or filled by In Transit when sending the request.
  readyByFixed: Boolean(fixedReadyDate({ po, stage })),
  readyBySetByName: request.readyBySetByName || '',
  readyBySetAt: isoOf(request.readyBySetAt),
  prescriptionFiles: [...(request.prescriptionFiles || []), ...(request.prescriptionUrl && !(request.prescriptionFiles || []).some((f) => f.url === request.prescriptionUrl) ? [{ url: request.prescriptionUrl, fileName: request.prescriptionFileName || 'Prescription' }] : [])],
  po: po ? { number: po.poNumber || '', source: po.source || '', createdByName: po.createdByName || '', createdAt: isoOf(po.createdAt), amount: po.amount || 0 } : null,
  patient: {
    age: phaseAge(patient, stage.number) || patient.age || '',
    gender: patient.gender || '',
    guardianName: patient.guardianName || patient.relativeName || '',
    city: patient.city || '',
  },
});

// Section C (treatment & support components) of the purchase behind the job, for the doctor's approval at step 2.
const scopeEntryFor = (job, stage) => findScopeEntry([job.poNumber, stage?.purchaseOrder]);
const treatmentScopeOf = async (job, stage) => {
  const entry = await scopeEntryFor(job, stage);
  return entry ? { ...scopeView(entry), approval: job.scopeApproval || null } : { components: [], other: '', approval: job.scopeApproval || null, missing: true };
};

const respond = async (res, job, status = 200) => {
  // A change (not a plain read) reaches every open job page and the queue at once.
  if (res.req && res.req.method !== 'GET') emitMedicineJobChanged(res.req.app, job._id);
  const { patient, stage, request } = await loadPatientAndRequest(job);
  const poDoc = job.purchaseOrder ? await PurchaseOrder.findById(job.purchaseOrder).lean() : null;
  const sent = fixedSupplyPlan({ po: poDoc, stage });
  const missing = (sent.plan && !job.supplyPlan) || (sent.ageBand && !job.ageBand);
  if (missing && (job.currentStage || 0) <= STAGE_INDEX.review && job.status === 'open') {
    Object.assign(job, { supplyPlan: job.supplyPlan || sent.plan, supplyPart: job.supplyPart || sent.part, ageBand: job.ageBand || sent.ageBand });
    await applyFormulation(job);
    await job.save();
  } else if (emptyCustomSupply(job)) {
    // A custom supply made before it had a sample (an empty sheet, nothing added yet): it gets the master sample now.
    await applyFormulation(job);
    event(job, { name: 'System', role: 'system' }, 'Sample formulation added', `Custom supply: sample from the Formulation Master for ${job.formulation?.days || ''} days`);
    await job.save();
  }
  const stocks = await StockItem.find({ isActive: { $ne: false } }).lean();
  // A medicine renamed with a Stocks code ("मेध्य घृत (GH-NM-03)") draws from that item, until stock is drawn.
  if (job.formulation?.lines && job.status === 'open' && (job.currentStage || 0) <= STAGE_INDEX.prepare && !job.hold?.active) {
    const relinked = linkByName(job.formulation.lines, stockCodeMap(stocks));
    if (relinked.changes.length) {
      await applyFormulation(job, { ...job.formulation, lines: relinked.lines });
      event(job, { name: 'System', role: 'system' }, 'Stock item follows the medicine name', relinked.changes.join(' | '));
      await job.save();
    }
  }
  const master = job.ageBand ? await getMaster(job.ageBand) : null;
  // Which of them post counselling decided (those are read-only here, except for the admin).
  const fixedPlan = { supply: Boolean(sent.plan), ageBand: Boolean(sent.ageBand) };
  // The patient's whole file from the Records Room, read instead of a separate prescription.
  const [documents, treatmentScope] = await Promise.all([patientDocuments(patient), treatmentScopeOf(job, stage)]);
  res.status(status).json({ success: true, job: { ...buildJobView(job, { stocks, payment: await paymentOf(patient, stage, request), master, includeEvents: true, dispatch: dispatchDelayInput({ stage, request: request?.toObject ? request.toObject() : request }) }), fixedPlan, patientInactive: patient.isActive === false, patientDocuments: documents, treatmentScope, request: requestDetailsOf({ job, patient, stage, request, po: poDoc }) } });
};

// An open job of a custom supply whose sheet is still empty and can have the master sample (an age group with a master).
const emptyCustomSupply = (job) => job.status === 'open' && (job.currentStage || 0) <= STAGE_INDEX.formula && !job.hold?.active
  && job.formulation?.custom && !(job.formulation.lines || []).length && Boolean(customLength(job.supplyPlan)) && Boolean(AGE_BANDS[job.ageBand]) && job.ageBand !== '0-3'
  // A new (blank) sheet was chosen on purpose: it stays empty.
  && !job.sheetStart;

// The formulation sheet and supply belong to the formulation-check stage; only its owner (or the admin) changes them.
// Correcting the sheet for one patient is the doctor's call (or the admin's); the Medicine Department prepares from it.
const SHEET_EDIT_ROLES = [ROLES.ADMIN, ROLES.DOCTOR];
const needSheetOwner = (user, job = null) => { const roles = stageRoles(STAGES[STAGE_INDEX.formula], job); if (!roles.includes(stepRole(user))) fail(`The formulation sheet is handled by ${roles.map((r) => r.replace(/_/g, ' ')).join(' / ')}`, 403); };

// The sheet a job starts from: a new (blank) sheet, a development sheet (the master's ready sheet; the nearest age group's
// for 0-3 years), or - on older jobs where nothing was chosen - the master when the age group has one, else empty.
const sheetFor = async (job) => {
  const params = { ageBand: job.ageBand, plan: job.supplyPlan, part: job.supplyPart };
  if (job.sheetStart === 'blank') return blankSheetFor(params);
  if (job.sheetStart === 'template') { const band = sampleBandOf(job.ageBand); return templateSheetFor(params, band ? await getMaster(band) : null); }
  return formulationFor(params, await getMaster(job.ageBand));
};

// Builds (or rebuilds) the formulation sheet, stock needs and chits of a job from its age band and supply using the
// current (doctor-edited) Formulation Master, or from an already corrected sheet when one is given.
const applyFormulation = async (job, sheet) => {
  const hasSupply = job.ageBand && job.supplyPlan && job.supplyPart;
  const formulation = sheet !== undefined ? sheet : (hasSupply ? await sheetFor(job) : null);
  // A medicine with a formula in Stocks (Combined Formulation) gets its components on the sheet; they are drawn with it.
  const formulaNotes = formulation ? await attachStockFormulas(formulation) : [];
  job.formulation = formulation;
  job.markModified('formulation');
  job.chits = formulation ? chitsFor(formulation, job.patientName) : [];
  job.consumption = formulation ? stockNeeds(formulation).map((n) => ({ code: n.code, name: n.name, unit: n.unit, planned: n.qty, actual: null, txId: null, ...(n.formulaOf ? { for: n.for, formulaOf: n.formulaOf } : {}) })) : [];
  return formulaNotes;
};

// @route PATCH /api/medicine-jobs/:id/formulation   body: { lines: [{ key, qty, dose, containers, packed, components:[{code, qty}] }], note }
// Corrects the sheet for this patient (wrong master value, doctor's change). Allowed until preparation starts; the
// master value stays beside each change. Stock needs and chits are rebuilt from the corrected sheet.
// A custom sheet (0-3 years, no master) can also be created by the Medicine Department at the formulation check, after
// asking the doctor; the doctor verifies it in the next step as usual.
// The doctor makes the formulation at step 2 (custom ones too); the Medicine Department works from it as sent.
const canEditSheet = (user) => SHEET_EDIT_ROLES.includes(stepRole(user));
// The Admin (the Super Admin works as one; not the Manager) changes the sheet at any later step too (user, 2026-12-18).
const isAdminOnly = (user) => user?.role === ROLES.ADMIN;
const round3 = (n) => Math.round(Number(n) * 1000) / 1000;

// The chits of the changed sheet keep the work done on the old ones: a chit whose medicine, timing, dose and days did
// not change keeps its confirmation, and a correction of the Medicine Department stays (utils/chitEdit).
const { correctChit, keepChitWork } = require('../utils/chitEdit');

// The sheet changed after preparation drew the stock (user, 2026-12-18): each Stocks item gets what the new sheet
// needs, in its own unit - the difference to what was drawn is drawn now (more) or given back (less), each with its
// ledger row "Admin correction". Nothing moves unless all of it can. The medicines the preparer picked for a sheet line
// with no Stocks item (rows with a key) stay as they are. Returns ["CODE +2 g", ...] and sets job.consumption.
const redrawForSheet = async (job, sheet, user) => {
  const { sheetToStock } = require('../utils/stockUnits');
  const needs = stockNeeds(sheet);
  const kept = (job.consumption || []).filter((c) => c.key);
  const drawnRows = (job.consumption || []).filter((c) => !c.key && !c.outside && (c.txId || Number(c.actual) > 0));
  const items = await StockItem.find({ ...stockCodeQuery([...needs.map((n) => n.code), ...drawnRows.map((c) => c.code)]) });
  const byCode = stockCodeMap(items);
  const target = new Map(); // item code -> what the new sheet needs, in the item's unit
  const rows = needs.map((n) => {
    const item = byCode.get(n.code);
    if (!item) fail(`Stock item ${n.code} (for ${n.for}) is not in Stocks`);
    const factor = sheetToStock(n.unit, item);
    if (factor == null) fail(`${n.name}: ${n.unit} cannot be turned into ${item.unit} (the unit of ${item.code} in Stocks). Write it in ${item.unit} on the sheet.`);
    const need = round3(n.qty * factor);
    target.set(item.code, round3((target.get(item.code) || 0) + need));
    return { n, item, need };
  });
  const drawn = new Map();
  for (const c of drawnRows) { const item = byCode.get(c.code); if (item) drawn.set(item.code, round3((drawn.get(item.code) || 0) + Number(c.actual || 0))); }
  const itemOf = new Map(items.map((i) => [i.code, i]));
  const moves = [...new Set([...target.keys(), ...drawn.keys()])]
    .map((code) => ({ item: itemOf.get(code), delta: round3((target.get(code) || 0) - (drawn.get(code) || 0)) }))
    .filter((m) => m.item && m.delta !== 0);
  const short = moves.filter((m) => m.delta > Number(m.item.currentStock || 0));
  if (short.length) fail(`Not enough stock for the changed sheet: ${short.map((m) => `${m.item.name} (${m.item.code}) needs ${m.delta} ${m.item.unit} more, only ${m.item.currentStock} ${m.item.unit} in stock`).join('; ')}. Nothing was changed.`);
  const txOf = new Map();
  const ref = `${job.poNumber || job.requestId} ${job.patientName}`;
  for (const m of moves) {
    const more = m.delta > 0;
    // eslint-disable-next-line no-await-in-loop
    const tx = await moveStock(m.item, { type: more ? 'consume' : 'return', quantity: Math.abs(m.delta), delta: -m.delta, user, refType: 'job', job: job._id, ref, note: `Admin correction: formulation sheet changed after preparation (${job.patientName} Phase ${job.phase})` });
    txOf.set(m.item.code, tx._id);
  }
  const oldTx = new Map(drawnRows.map((c) => [byCode.get(c.code)?.code, c.txId]));
  job.consumption = [
    ...rows.map(({ n, item, need }) => ({ code: n.code, name: n.name, unit: item.unit, planned: n.qty, actual: need, txId: txOf.get(item.code) || oldTx.get(item.code) || null, ...(n.formulaOf ? { for: n.for, formulaOf: n.formulaOf } : {}) })),
    ...kept,
  ];
  job.markModified('consumption');
  return moves.map((m) => `${m.item.code} ${m.delta > 0 ? '+' : '−'}${Math.abs(m.delta)} ${m.item.unit} (${m.delta > 0 ? 'drawn' : 'returned'})`);
};
const editFormulation = asyncHandler(async (req, res) => {
  const job = await MedicineJob.findById(req.params.id);
  if (!job) fail('Job not found', 404);
  await assertPatientOpen(job);
  if (!canEditSheet(req.user, job)) fail('Only the doctor or the admin corrects the formulation sheet', 403);
  // Until preparation the doctor or the Admin corrects it; at any later step (ready / released too) the Admin.
  const late = job.status !== 'open' || (job.currentStage || 0) > STAGE_INDEX.stock;
  if (job.status === 'cancelled') fail('This request is cancelled');
  if (late && !isAdminOnly(req.user)) fail(job.status !== 'open' ? 'The sheet cannot change once the medicine is ready (the Admin can still change it)' : 'The sheet cannot change after preparation has started (the Admin can still change it)');
  if (job.hold?.active) fail('Resume the job first', 409);
  // Optional: the event already records who changed what.
  const note = clean(req.body?.note, 500);
  // For this patient's request only: the Formulation Master is not changed.
  const sheet = applyOverrides(job.formulation, req.body?.lines, { byName: req.user.name });
  const codes = [...new Set(sheet.lines.flatMap((l) => [l.stockCode, ...(l.extraComponents || []).map((c) => c.code)]).filter(Boolean))];
  if (codes.length) {
    const items = await StockItem.find(stockCodeQuery(codes)).lean();
    // Any spelling of a code finds its item ("MEDHYA SIRUP" = MEDHYA-SIRUP).
    const byCode = stockCodeMap(items);
    const unknown = codes.filter((c) => !byCode.has(c));
    if (unknown.length) fail(`Not in Stocks: ${unknown.join(', ')} - pick the item from the list`);
    for (const component of sheet.lines.flatMap((line) => line.extraComponents || [])) {
      if (component.unit !== byCode.get(component.code)?.unit) fail(`Use the stock unit for ${component.code}`);
    }
  }
  const before = job.formulation.lines;
  const changed = sheet.lines.filter((l) => !before.includes(l));
  const dropped = before.filter((l) => !sheet.lines.some((x) => x.key === l.key));
  if (!changed.length && !dropped.length) fail('Nothing was changed');
  // A new medicine not in Stocks is added there (100 units) and linked, so preparation draws it like the rest.
  const linked = await linkNewMedicines(sheet, { user: req.user, job });
  // Stock already drawn: the difference is drawn / given back, the rest of the job keeps what was done.
  const drawnAlready = (job.consumption || []).some((c) => c.txId) || (job.stages || []).some((st) => st.key === 'prepare' && st.doneAt);
  const oldChits = job.chits || [];
  let formulaNotes;
  let stockMoves = [];
  if (late && drawnAlready) {
    formulaNotes = await attachStockFormulas(sheet);
    stockMoves = await redrawForSheet(job, sheet, req.user);
    job.formulation = sheet;
    job.markModified('formulation');
    job.chits = chitsFor(sheet, job.patientName);
  } else {
    formulaNotes = await applyFormulation(job, sheet);
  }
  job.chits = keepChitWork(job.chits || [], JSON.parse(JSON.stringify(oldChits)));
  job.markModified('chits');
  // A medicine only moved down by one (a medicine added at its serial number) says so.
  const what = (l) => (l.edited && l.edited !== before.find((b) => b.key === l.key)?.edited ? l.edited.changes.join(', ') : `now number ${l.displayNumber}`);
  event(job, req.user, 'Formulation sheet corrected', `${[...changed.map((l) => `${l.name}: ${what(l)}`), ...dropped.map((l) => `${l.name}: removed`)].join(' | ')}${note ? ` - ${note}` : ''}`);
  if (formulaNotes.length) event(job, req.user, 'Formula from Stocks put on the sheet', formulaNotes.join(' | '));
  // A change at a later step: the steps done before stay done and show it (MedicineJob page).
  if (late) {
    const at = job.status === 'open' ? STAGES[job.currentStage || 0] : null;
    const changes = [...changed.map((l) => `${l.name}: ${what(l)}`), ...dropped.map((l) => `${l.name}: removed`)];
    job.sheetChanges = [...(job.sheetChanges || []), { at: new Date(), byName: req.user.name, stageKey: at?.key || job.status, stageLabel: at?.label || (job.status === 'released' ? 'Released' : 'Ready'), status: job.status, changes, stock: stockMoves, note }];
    job.markModified('sheetChanges');
    if (stockMoves.length) event(job, req.user, 'Stock corrected for the changed sheet', stockMoves.join(' | '));
  }
  linked.forEach((l) => event(job, req.user, l.created ? 'New medicine added to Stocks' : 'Medicine linked to Stocks', l.created ? `${l.name}: added to Stocks as ${l.code} with ${NEW_MEDICINE_OPENING} units` : `${l.name}: drawn from ${l.code}`));
  await job.save();
  await respond(res, job);
});

// @route PATCH /api/medicine-jobs/:id/bottles   body: { bottles: { <line key>: n } }
// The Medicine Department sets the actual number of bottles a syrup / oil / ghrit is filled in (445 ml in 4 bottles),
// once the doctor has sent the formulation and until stock is drawn at preparation. The sheet shows that number and who
// changed it; the bottles drawn from stock follow it.
const BOTTLE_ROLES = [ROLES.ADMIN, ROLES.MEDICINE_DEPARTMENT];
const setBottles = asyncHandler(async (req, res) => {
  if (!BOTTLE_ROLES.includes(stepRole(req.user))) fail('Only the Medicine Department sets the number of bottles', 403);
  const job = await MedicineJob.findById(req.params.id);
  if (!job) fail('Job not found', 404);
  await assertPatientOpen(job);
  if (job.status !== 'open') fail('The bottles cannot change once the medicine is ready');
  if (job.hold?.active) fail('Resume the job first', 409);
  const at = job.currentStage || 0;
  if (at <= STAGE_INDEX.formula) fail('The doctor has not sent the formulation yet');
  if (at > STAGE_INDEX.prepare) fail('The bottles cannot change after preparation (stock is already drawn)');
  const asked = req.body?.bottles && typeof req.body.bottles === 'object' && !Array.isArray(req.body.bottles) ? req.body.bottles : {};
  const sheet = JSON.parse(JSON.stringify(job.formulation || { lines: [] }));
  const changes = [];
  for (const line of sheet.lines || []) {
    if (asked[line.key] === undefined) continue;
    if (!line.packed || line.removed || line.bottles == null) fail(`${line.name} is not filled in bottles`);
    const n = Number(asked[line.key]);
    if (!Number.isInteger(n) || n < 1 || n > 99) fail(`Enter the bottles of ${line.name} as a whole number from 1 to 99`);
    if (n === line.bottles) continue;
    changes.push(`${line.name}: ${line.bottles} -> ${n} bottle${n === 1 ? '' : 's'} (${line.qty} ${line.unit})`);
    line.bottles = n;
    line.bottlesBy = { byName: req.user.name, at: new Date().toISOString() };
  }
  const unknown = Object.keys(asked).filter((k) => !(sheet.lines || []).some((l) => l.key === k));
  if (unknown.length) fail('That medicine is not on this sheet');
  if (!changes.length) fail('Nothing was changed');
  await applyFormulation(job, sheet);
  event(job, req.user, 'Bottles set by the Medicine Department', changes.join(' | '));
  await job.save();
  await respond(res, job);
});

// @route PATCH /api/medicine-jobs/:id/chits/:key   body: { when, dose, note, allPacks }
// The chits are written by themselves from the formulation sheet. At "Primary packing & chits" the Medicine Department
// corrects what came wrong on a chit (when it is taken, the dose text, the small note) for this patient. The sheet
// stays as the doctor sent it; the chit shows what it said before and who changed it, and is ticked again on its pack.
// The other packs of the same medicine get the same text unless allPacks is false.
const CHIT_ROLES = [ROLES.ADMIN, ROLES.MEDICINE_DEPARTMENT];
const editChit = asyncHandler(async (req, res) => {
  if (!CHIT_ROLES.includes(stepRole(req.user))) fail('Only the Medicine Department corrects a chit', 403);
  const job = await MedicineJob.findById(req.params.id);
  if (!job) fail('Job not found', 404);
  await assertPatientOpen(job);
  if (job.status !== 'open') fail('The chits cannot change once the medicine is ready');
  if (job.hold?.active) fail('Resume the job first', 409);
  if ((job.currentStage || 0) !== STAGE_INDEX.fill) fail(`A chit is corrected at "${STAGES[STAGE_INDEX.fill].label}"`);
  const chits = JSON.parse(JSON.stringify(job.chits || []));
  const removed = new Set((job.formulation?.lines || []).filter((l) => l.removed).map((l) => l.key));
  const chit = chits.find((c) => c.key === req.params.key && !removed.has(c.itemKey));
  if (!chit) fail('This chit is not on the job', 404);
  const next = { when: clean(req.body?.when, 120), dose: clean(req.body?.dose, 600), note: clean(req.body?.note, 200) };
  if (!next.when) fail('Write when the medicine is taken');
  if (!next.dose) fail('Write the dose');
  const before = { when: chit.when, dose: chit.dose, note: chit.note || '' };
  const targets = req.body?.allPacks === false ? [chit] : chits.filter((c) => c.itemKey === chit.itemKey);
  const at = new Date();
  const changed = targets.map((c) => correctChit(c, next, { byName: req.user.name, at }));
  const touched = targets.filter((_, i) => changed[i].length);
  if (!touched.length) fail('Nothing was changed');
  job.chits = chits;
  job.markModified('chits');
  const said = { timing: `timing "${before.when}" -> "${next.when}"`, dose: `dose "${before.dose}" -> "${next.dose}"`, note: `note "${before.note}" -> "${next.note}"` };
  const names = [...new Set(changed.flat())];
  event(job, req.user, 'Chit corrected by the Medicine Department', clean(`${chit.name} (${touched.length === 1 ? `pack ${touched[0].n}/${touched[0].of}` : `${touched.length} packs`}): ${names.map((n) => said[n]).join('; ')}`, 1500));
  await job.save();
  await respond(res, job);
});

// Finds the job of a medicine request, creating it on first open. Used by the Medicine Requests page and by PO request.
const findOrCreateJob = async ({ patient, stage, request, po = null, user }) => {
  const requestId = request.requestId || 'legacy';
  let job = await MedicineJob.findOne({ patient: patient._id, phase: stage.number, requestId });
  if (job) return job;
  const poDoc = po || (request.purchaseOrderId ? await PurchaseOrder.findById(request.purchaseOrderId) : null);
  const sent = fixedSupplyPlan({ po: poDoc, stage });
  job = new MedicineJob({
    patient: patient._id, patientCode: patient.patientCode || '', patientName: patient.patientName, phase: stage.number, requestId,
    purchaseOrder: poDoc?._id || null, poNumber: request.poNumber || poDoc?.poNumber || '',
    supplyPlan: sent.plan || request.supplyPlan || poDoc?.supplyPlan || '', supplyPart: sent.part || request.supplyPart || poDoc?.supplyPart || '', ageBand: sent.ageBand || request.ageBand || poDoc?.ageBand || ageBandFor(phaseAge(patient, stage.number)) || '',
    medicines: request.medicines || '', caseCategory: request.caseCategory || '', requestNotes: request.notes || '', requestedAt: request.requestedAt || new Date(), requestedByName: request.requestedByName || '', readyByDate: request.readyByDate || null,
    status: request.status === 'sent_to_courier' ? 'released' : request.status === 'made' ? 'ready' : 'open',
    currentStage: request.status === 'sent_to_courier' ? STAGES.length : request.status === 'made' ? STAGE_INDEX.release : request.status === 'in_process' ? STAGE_INDEX.formula : 0,
    events: [{ at: new Date(), action: 'Job opened', details: `Medicine request ${requestId}${request.poNumber ? ` | PO ${request.poNumber}` : ''}`, byName: user.name, byRole: user.role }],
  });
  if (request.status === 'in_process' || request.status === 'made' || request.status === 'sent_to_courier') {
    job.stages.push({ key: 'accept', doneAt: request.inProcessAt || request.requestedAt || new Date(), doneByName: request.inProcessByName || 'Existing record', checks: STAGES[0].checks.map(() => true), fields: { readyByDate: request.readyByDate }, notes: 'Accepted before the job system' });
  }
  await applyFormulation(job);
  await job.save();
  return job;
};

// @route POST /api/medicine-jobs/:id/rebuild
// Builds the sheet again from the current Formulation Master (after the doctor changed it). Allowed until preparation.
// Patient-specific corrections made on the old sheet are dropped, so the event says so.
const rebuildSheet = asyncHandler(async (req, res) => {
  const job = await MedicineJob.findById(req.params.id);
  if (!job) fail('Job not found', 404);
  await assertPatientOpen(job);
  if (!SHEET_EDIT_ROLES.includes(stepRole(req.user))) needSheetOwner(req.user, job);
  if (job.status !== 'open') fail('The sheet cannot change once the medicine is ready');
  if ((job.currentStage || 0) > STAGE_INDEX.stock) fail('The sheet cannot change after preparation has started (stock is already drawn)');
  // Once the doctor has the sheet, a rebuild would drop the doctor's changes: only the doctor / admin does it then.
  if ((job.currentStage || 0) > STAGE_INDEX.review && !SHEET_EDIT_ROLES.includes(stepRole(req.user))) fail('The doctor has the formulation sheet now; only the doctor or the admin rebuilds it', 403);
  if (job.hold?.active) fail('Resume the job first', 409);
  if (!job.ageBand || !job.supplyPlan || !job.supplyPart) fail('Set the age group and supply first');
  const hadEdits = Boolean(job.formulation?.edited);
  await applyFormulation(job);
  event(job, req.user, 'Sheet rebuilt from the Formulation Master', `v${job.formulation.master.version}${hadEdits ? ' - earlier patient corrections on this sheet were dropped' : ''}`);
  await job.save();
  await respond(res, job);
});

// @route POST /api/medicine-jobs/for-request   body: { patientId, phase, requestId }
const openForRequest = asyncHandler(async (req, res) => {
  const { patientId, requestId } = req.body || {};
  const phase = parseInt(req.body?.phase, 10);
  if (!mongoose.Types.ObjectId.isValid(String(patientId)) || !PHASES.includes(phase)) fail('Patient and phase are required');
  const patient = await Patient.findById(patientId);
  if (!patient) fail('Patient not found', 404);
  if (patient.isActive === false) fail(CLOSED_MESSAGE, 409);
  const stage = patient.stages.find((s) => s.number === phase);
  const request = stage ? findRequest(stage, requestId || 'legacy') : null;
  if (!request) fail('Medicine request not found', 404);
  if (request.status === 'cancelled') fail('This medicine request is cancelled');
  const job = await findOrCreateJob({ patient, stage, request, user: req.user });
  await respond(res, job, 200);
});

// What a card of the queue shows, and nothing more: the sheet, the chits, the stock drawn, the photos, the undo
// records and what each stage filled stay in the database until the job itself is opened.
const LIST_FIELDS = 'patient patientCode patientName phase requestId purchaseOrder poNumber supplyPlan supplyPart ageBand readyByDate requestedAt status currentStage hold returned releaseRequest boxReceipt doctorVerification stages.key stages.doneAt stages.doneByName stages.doneByRole stages.notes stages.fields.result stages.snapshot.oldFlow';
// The work still to do. A released job is finished: it is read only when the "Completed" tab is opened.
const ACTIVE_STATUSES = ['open', 'ready'];
const COMPLETED_PAGE = 30;
const LIST_PROJECTION = Object.fromEntries(LIST_FIELDS.split(' ').map((field) => [field, 1]));
// When a job was released: the time on its release stage, the one a Completed row shows (a later stage record, like
// the doctor's confirmation, does not move it).
const RELEASED_AT = { $let: { vars: { done: { $filter: { input: { $ifNull: ['$stages', []] }, as: 's', cond: { $and: [{ $eq: ['$$s.key', 'release'] }, { $gt: ['$$s.doneAt', null] }] } } } }, in: { $arrayElemAt: ['$$done.doneAt', 0] } } };
const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Every word typed must be in the patient's name, the patient ID or the PO number (as the search of the queue does).
const searchFilter = (text) => {
  const terms = clean(text, 80).split(/\s+/).filter(Boolean).slice(0, 6);
  return terms.length ? { $and: terms.map((term) => { const has = new RegExp(escapeRegex(term), 'i'); return { $or: [{ patientName: has }, { patientCode: has }, { poNumber: has }] }; }) } : {};
};

// @route GET /api/medicine-jobs?status=active|open|ready|released|cancelled|all
//   active = open + ready (the queue). released: newest first, a page at a time (&skip=&limit=) and &q= to search.
const listJobs = asyncHandler(async (req, res) => {
  const status = ['active', 'open', 'ready', 'released', 'cancelled', 'all'].includes(req.query.status) ? req.query.status : 'open';
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 0, 0), 500);
  // The final-check PCC and the other PCCs see different work, so each PCC has their own answer.
  const who = req.user.role === ROLES.ASSISTANT_DOCTOR ? `${req.user.role}:${req.user._id}` : stepRole(req.user);
  if (status === 'released') {
    const page = { search: clean(req.query.q, 80), skip: Math.max(parseInt(req.query.skip, 10) || 0, 0), limit: limit || 500 };
    // Only the first page is kept ready: a search or a longer list is asked once and read as it is asked.
    const firstPage = !page.search && !page.skip && page.limit === COMPLETED_PAGE;
    res.json(firstPage ? await cached(`medicine-jobs-list|released|${who}`, () => buildJobList(status, req.user, page)) : await buildJobList(status, req.user, page));
    return;
  }
  const full = await cached(`medicine-jobs-list|${status}|${who}`, () => buildJobList(status, req.user));
  res.json({ ...full, items: limit ? full.items.slice(0, limit) : full.items, total: full.items.length });
});
const buildJobList = async (status, user, { search = '', skip = 0, limit = 500 } = {}) => {
  const finalPcc = user.role === ROLES.ASSISTANT_DOCTOR ? await require('./treatmentPaperController').getKindPcc('final') : null;
  // An inactive (closed) patient's unfinished jobs are no one's work: they leave every tab and every count.
  // Released medicine stays in Completed as history. Reactivating the patient brings the jobs back.
  const closed = new Set((await closedPatientIds()).map(String));
  const shut = (j) => closed.has(String(j.patient));
  const pending = (j) => ACTIVE_STATUSES.includes(j.status);
  const ordered = { readyByDate: 1, createdAt: -1 };
  // The open and ready jobs are read every time: they are few, and the chips count them.
  const active = (await MedicineJob.find({ status: { $in: ACTIVE_STATUSES } }).select(LIST_FIELDS).sort(ordered).lean()).filter((j) => !shut(j));
  let jobs; let total = null;
  if (status === 'active') jobs = active.slice(0, 500);
  else if (ACTIVE_STATUSES.includes(status)) jobs = active.filter((j) => j.status === status).slice(0, 500);
  else if (status === 'released') {
    // Completed: the last one released first, only the page asked for (ordered and cut inside the database).
    const filter = { status: 'released', ...searchFilter(search) };
    [jobs, total] = await Promise.all([
      MedicineJob.aggregate([{ $match: filter }, { $project: LIST_PROJECTION }, { $addFields: { releasedSort: RELEASED_AT } }, { $sort: { releasedSort: -1, _id: -1 } }, { $skip: skip }, { $limit: limit }, { $project: { releasedSort: 0 } }]),
      MedicineJob.countDocuments(filter),
    ]);
  } else {
    jobs = (await MedicineJob.find(status === 'all' ? {} : { status }).select(LIST_FIELDS).sort(ordered).limit(500).lean()).filter((j) => !(shut(j) && pending(j)));
  }
  const items = jobs.map((j) => buildJobView(j));
  // Chip counts (and how many wait for this role). A released job waits on someone only while its box is not received.
  const [releasedCount, releasedBoxes] = await Promise.all([
    MedicineJob.countDocuments({ status: 'released' }),
    MedicineJob.find({ status: 'released', 'boxReceipt.requestedAt': { $ne: null }, 'boxReceipt.receivedAt': null }).select(LIST_FIELDS).lean(),
  ]);
  const handedOver = await handedOverRequestIds([...active, ...jobs].filter((j) => j.status !== 'released').map((j) => j.requestId));
  const counts = { open: 0, ready: 0, released: releasedCount, all: active.length + releasedCount, mine: { open: 0, ready: 0, released: 0, all: 0 } };
  const waitsOnMe = (j) => !shut(j) && jobActionBy(j, handedOver, { user, finalPcc }).includes(stepRole(user));
  active.forEach((j) => { const at = releaseView(j)?.state === 'released' ? 'released' : j.status; counts[at] += 1; if (waitsOnMe(j)) { counts.mine[at] += 1; counts.mine.all += 1; } });
  releasedBoxes.forEach((j) => { if (waitsOnMe(j)) { counts.mine.released += 1; counts.mine.all += 1; } });
  counts.active = counts.open + counts.ready; counts.mine.active = counts.mine.open + counts.mine.ready;
  return { success: true, counts, ...(total === null ? {} : { total, skip }), items: items.map((v, i) => ({ id: v.id, patientId: v.patientId, patientName: v.patientName, patientCode: v.patientCode, phase: v.phase, poNumber: v.poNumber, purchaseOrderId: v.purchaseOrderId, supplyLabel: v.supplyLabel, ageBandLabel: v.ageBandLabel, readyByDate: v.readyByDate, delay: v.delay, requestedAt: v.requestedAt, status: v.status, currentStage: v.currentStage, currentLabel: STAGES[v.currentStage]?.label || 'Released', progress: v.progress, hold: v.hold, urgency: v.urgency, totalStages: v.totalStages, finalVerification: v.finalVerification, releaseRequest: v.releaseRequest, patientInactive: shut(jobs[i]), actionBy: shut(jobs[i]) ? [] : jobActionBy(jobs[i], handedOver, { user, finalPcc }), handedOverOldFlow: handedOver.has(String(jobs[i].requestId)) })) };
};

// Who has to act on a job now: the roles of its current stage (whoever resumes it while on hold; nobody once released).
// `handedOver` (optional): request ids whose medicine already reached the patient in the old flow; those jobs are done.
const jobActionBy = (job, handedOver, { user, finalPcc } = {}) => {
  const scoped = (roles) => user?.role === ROLES.ASSISTANT_DOCTOR && finalPcc?.id !== String(user._id)
    ? roles.filter((r) => r !== ROLES.ASSISTANT_DOCTOR) : roles;
  if (job.status === 'cancelled') return [];
  const release = releaseView(job);
  const stageOwners = () => release?.state === 'released' ? [] : job.status === 'ready' && release
    ? release.state === 'cancelled' ? [] : release.needsTransitAction ? [ROLES.ADMIN, ROLES.IN_TRANSIT] : [ROLES.ADMIN, ROLES.MEDICINE_DEPARTMENT]
    : stageRoles(STAGES[job.currentStage || 0], job);
  // Receipt is the final-check PCC's pending work, including boxes requested after release.
  if (job.boxReceipt?.requestedAt && !job.boxReceipt.receivedAt && !job.hold?.active) {
    const currentRoles = job.status === 'released' || handedOver?.has(String(job.requestId)) ? [] : stageOwners();
    return scoped([...new Set([...currentRoles, ROLES.ADMIN, ROLES.ASSISTANT_DOCTOR])]);
  }
  if (job.status === 'released' || release?.state === 'released' || job.status === 'cancelled') return [];
  if (handedOver?.has(String(job.requestId))) return [];
  // Sent back for a correction: In Transit's turn until the request is corrected.
  if (job.returned?.at) return [ROLES.ADMIN, ROLES.IN_TRANSIT];
  if (job.hold?.active) return JOB_ROLES;
  return scoped(stageOwners());
};

// @route GET /api/medicine-jobs/:id
const getJob = asyncHandler(async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(String(req.params.id))) fail('Job not found', 404);
  const job = await MedicineJob.findById(req.params.id);
  if (!job) fail('Job not found', 404);
  await reconcileCompletedRelease(job);
  await respond(res, job);
});

// @route POST /api/medicine-jobs/:id/scope   body: { selected: [component keys], other }
// The doctor (or the admin) approves section C of the purchase at step 2: as the Post Counselor ticked it, or with a
// component unticked / one more ticked (and the other doctor-recommended component). The ticks are saved in the
// post-counselling record, so every page showing section C (PO, Treatment Papers, Medicine Explanations) shows them,
// and the change is noted on the patient. The package value and payments do not change.
const approveScope = asyncHandler(async (req, res) => {
  const job = await MedicineJob.findById(req.params.id);
  if (!job) fail('Job not found', 404);
  await assertPatientOpen(job);
  needSheetOwner(req.user, job);
  if (job.status !== 'open') fail('The components are approved while the formulation is being made');
  if (job.hold?.active) fail('Resume the job first', 409);
  if ((job.currentStage || 0) !== STAGE_INDEX.formula) fail('The components are approved at "Prescription & formulation (Doctor)"');
  const { patient, stage } = await loadPatientAndRequest(job);
  const entry = await scopeEntryFor(job, stage);
  if (!entry) fail('This purchase has no post-counselling record (section C) to approve', 404);
  const record = entry.postCounseling?.record || {};
  const edit = cleanScopeEdit(req.body || {}, record);
  const now = new Date();
  const before = [...(record.components?.selected || [])];
  const changes = await saveScopeEdit(entry, edit, req.user, now);
  const edited = changes.length > 0;
  // The doctor's additional component decides the 8th foundation day (FCF-08) of a phase already on the Care Schedule.
  if (changes.some((line) => line.startsWith('Other doctor-recommended component'))) {
    try { await require('../utils/careService').syncDoctorDay({ patientId: job.patient, phase: job.phase, component: edit.other, user: req.user, now }); }
    catch (error) { console.error('Care Schedule FCF-08 could not be updated:', error.message); }
  }
  // New ticks: noted on the patient's activity.
  const ticksChanged = before.length !== edit.selected.length || edit.selected.some((key) => !before.includes(key));
  if (ticksChanged && stage) {
    logActivity(patient, req.user, `Treatment components changed by the doctor for Phase ${job.phase}`, changes.join(' | '));
    await patient.save();
  }
  job.scopeApproval = { at: now, byName: req.user.name, byRole: req.user.role, edited, poNumber: entry.postCounseling?.purchase?.values?.poNo || '' };
  job.markModified('scopeApproval');
  event(job, req.user, edited ? 'Treatment components updated & approved' : 'Treatment components approved', edited ? changes.join(' | ') : 'Approved as ticked in post counselling');
  await job.save();
  await respond(res, job);
});

// @route PATCH /api/medicine-jobs/:id/supply   body: { ageBand, supplyKey, sheet: 'template' | 'blank' }  (before preparation only)
const setSupply = asyncHandler(async (req, res) => {
  const job = await MedicineJob.findById(req.params.id);
  if (!job) fail('Job not found', 404);
  await assertPatientOpen(job);
  needSheetOwner(req.user, job);
  if (job.status !== 'open') fail('The supply cannot change once the medicine is ready or the job is closed');
  if (job.hold?.active) fail('Resume the job first', 409);
  if ((job.currentStage || 0) > STAGE_INDEX.formula) fail('The supply cannot change after the doctor has sent the formulation');
  const ageBand = clean(req.body?.ageBand, 10);
  if (!AGE_BANDS[ageBand]) fail('Select the age group');
  const [plan, part] = String(req.body?.supplyKey || '').split(':');
  const option = supplyOption(plan, part);
  if (!option) fail(plan === 'CUSTOM' ? 'Custom supply: choose the months / days of medicine (1 day to 12 months)' : 'Select the medicine supply');
  // How the sheet starts: development sheet (ready template) or new sheet (blank). Not sent: as it was.
  const sheetStart = req.body?.sheet;
  if (sheetStart !== undefined && !['template', 'blank'].includes(sheetStart)) fail('Choose a development sheet or a new sheet');
  // Post counselling provides the starting values; the formulation owner can correct them for this patient.
  Object.assign(job, { ageBand, supplyPlan: option.plan, supplyPart: option.part, ...(sheetStart ? { sheetStart } : {}) });
  await applyFormulation(job);
  event(job, req.user, 'Supply set', `${option.label} | ${AGE_BANDS[ageBand]}${job.sheetStart ? ` | ${job.sheetStart === 'blank' ? 'New sheet (blank)' : 'Development sheet (template)'}` : ''}`);
  await job.save();
  await respond(res, job);
});

const requireOrder = (job, key) => {
  if (job.status === 'cancelled') fail('This job is cancelled');
  if (job.status === 'released') fail('This medicine is already released');
  if (job.hold?.active) fail(`This job is on hold: ${job.hold.reason}. Resume it first`, 409);
  const index = STAGE_INDEX[key];
  if (index === undefined) fail('Unknown stage');
  if (index < (job.currentStage || 0)) fail('This stage is already completed', 409);
  if (index > (job.currentStage || 0)) fail(`Complete "${STAGES[job.currentStage].label}" first`);
  return STAGES[index];
};

// Legacy stage counters can disagree with a saved release record. Preserve its original actor/time.
const reconcileCompletedRelease = async (job) => {
  if (job.status === 'cancelled') return false;
  const completed = job.stages.some((s) => s.key === 'release' && s.doneAt);
  if (!completed && job.status !== 'released') return false;
  if (job.status !== 'released' || job.currentStage !== STAGES.length) {
    job.status = 'released'; job.currentStage = STAGES.length;
    await job.save();
  }
  return true;
};

// @route POST /api/medicine-jobs/:id/stages/:key   (multipart: photoA[], photoB[]) body: checks (JSON), fields (JSON), notes, consumption (JSON), chits (JSON)
const completeStage = asyncHandler(async (req, res) => {
  const job = await MedicineJob.findById(req.params.id);
  if (!job) fail('Job not found', 404);
  await assertPatientOpen(job);
  if (req.params.key === 'release') {
    if (!stageRoles(STAGES[STAGE_INDEX.release], job).includes(stepRole(req.user))) fail('Only the Medicine Department can release medicine', 403);
    if (await reconcileCompletedRelease(job)) return respond(res, job);
    // An old counter beyond the shortened stage list is not evidence of an actual release.
    if (job.status === 'ready' && job.currentStage > STAGE_INDEX.release) job.currentStage = STAGE_INDEX.release;
  }
  const stage = requireOrder(job, req.params.key);
  const roles = stageRoles(stage, job);
  if (!roles.includes(stepRole(req.user))) fail(`${stage.label} is done by ${roles.map((r) => r.replace(/_/g, ' ')).join(' / ')}`, 403);
  if (stage.key === 'final') {
    await require('./treatmentPaperController').assertKindPcc('final', req.user);
    const packer = job.stages.find((s) => s.key === 'pack2');
    if (packer?.doneByName && packer.doneByName.trim().toLowerCase() === String(req.user.name || '').trim().toLowerCase()) fail('The final check must be done by someone other than the Packing-2 operator');
  }
  const body = req.body || {};
  const checks = parseJson(body.checks, []);
  const fields = parseJson(body.fields, {}) || {};
  if (!(stage.key === 'final' && fields.result === 'HOLD') && (!Array.isArray(checks) || stage.checks.some((_, i) => checks[i] !== true))) fail('Tick every point of the checklist');
  for (const f of stage.fields) {
    const v = fields[f.key];
    if (f.required && (v === undefined || v === null || String(v).trim() === '')) fail(`${f.label} is required`);
    if (f.type === 'select' && v && !f.options.includes(v)) fail(`Select a valid ${f.label.toLowerCase()}`);
    if (f.type === 'number' && v !== undefined && v !== '' && !Number.isFinite(Number(v))) fail(`Enter a valid ${f.label.toLowerCase()}`);
    if (f.type === 'datetime' && v) {
      const at = new Date(v);
      if (Number.isNaN(at.getTime())) fail(`Enter a valid ${f.label.toLowerCase()}`);
      if (at.getTime() > Date.now() + 5 * 60000) fail(`${f.label} cannot be in the future`);
    }
  }
  const notes = clean(body.notes, 2000);
  const { patient, stage: phaseEntry, request } = await loadPatientAndRequest(job);
  const now = new Date();
  const record = { key: stage.key, doneAt: now, doneByName: req.user.name, doneByRole: req.user.role, checks: stage.checks.map(() => true), fields: {}, notes };
  stage.fields.forEach((f) => { record.fields[f.key] = f.type === 'number' ? Number(fields[f.key]) : f.type === 'datetime' ? (fields[f.key] ? new Date(fields[f.key]).toISOString() : '') : clean(fields[f.key], f.type === 'textarea' ? 2000 : 300); });
  let detail = '';

  if (stage.key === 'accept' && job.returned?.at) fail('This request was sent back to In Transit. It can be accepted once In Transit corrects it', 409);
  if (stage.key === 'accept') {
    // The ready date came with the request (fixed in post counselling); the Medicine Department cannot change it.
    const readyBy = job.readyByDate && !canOverrideFixed(req.user) ? new Date(job.readyByDate) : parseDay(fields.readyByDate, 'ready-by date');
    record.fields.readyByDate = readyBy.toISOString().slice(0, 10);
    job.readyByDate = readyBy;
    // Accepting keeps who filled the date (In Transit / post counselling); only a changed date (admin) records a new setter.
    const dateChanged = !request.readyBySetByName || new Date(request.readyByDate || 0).getTime() !== readyBy.getTime();
    Object.assign(request, { status: request.status === 'requested' ? 'in_process' : request.status, inProcessAt: request.inProcessAt || now, inProcessByName: request.inProcessByName || req.user.name, readyByDate: readyBy });
    if (dateChanged) Object.assign(request, { readyBySetByName: req.user.name, readyBySetAt: now });
    if (phaseEntry.transit) phaseEntry.transit.expectedReadyDate = readyBy;
    logActivity(patient, req.user, `Medicine request accepted for Phase ${job.phase}`, `Ready by ${readyBy.toISOString().slice(0, 10)}${job.poNumber ? ` | PO ${job.poNumber}` : ''}`);
    detail = `Ready by ${readyBy.toISOString().slice(0, 10)}`;
  }
  if (['formula', 'review'].includes(stage.key) && !job.formulation) fail('Set the age group and medicine supply first (the formulation sheet is built from them)');
  // The doctor approves the treatment scope (section C of the purchase) before sending the formulation.
  if (stage.key === 'formula' && !job.scopeApproval && await scopeEntryFor(job, phaseEntry)) fail('Approve the treatment & support components first: change the ticks, or approve them as they are');
  // A custom sheet (0-3 years) needs its medicines before the doctor signs it off and before anything is drawn.
  if (['formula', 'stock'].includes(stage.key) && job.formulation?.custom && !job.formulation.lines.some((l) => l.packed)) fail('Add the medicines of this child\'s formulation first (0 - 3 years has no Formulation Master)');
  if (stage.key === 'stock') {
    const stocks = await StockItem.find({ isActive: { $ne: false } }).lean();
    const table = buildJobView(job, { stocks }).stockTable;
    const missing = table.filter((r) => r.status === 'missing');
    if (missing.length) fail(`Add these items in Stocks first: ${missing.map((r) => r.code).join(', ')}`);
    const short = table.filter((r) => r.status === 'short');
    if (short.length && !fields.shortageAccepted) fail(`Short in stock: ${short.map((r) => `${r.code} (${r.available} ${r.stockUnit} of ${r.needInStock})`).join(', ')}. Receive stock first or tick "shortage request raised" to continue`);
    record.fields.shortageAccepted = Boolean(fields.shortageAccepted);
    // The stock as it was matched (stock moves later, at preparation), so the done stage shows the same table.
    record.snapshot = { stockTable: table };
  }
  if (stage.key === 'prepare') {
    // Draw the actual quantities from Stocks. Planned comes from the formulation; the preparer confirms or corrects each.
    const given = parseJson(body.consumption, []);
    const byCode = new Map((Array.isArray(given) ? given : []).map((c) => [String(c.code || '').toUpperCase(), c]));
    // Sheet medicines without a stock code (custom formulation, added medicine): what the preparer chose for each.
    const unlinked = unlinkedLines(job.formulation);
    const chosen = new Map((parseJson(body.unlinked, []) || []).filter((u) => u && u.key).map((u) => [String(u.key), u]));
    // Lines recorded for them by an earlier (reverted) preparation are made again.
    job.consumption = job.consumption.filter((c) => !c.key);
    const lines = job.consumption;
    if (!lines.length && !unlinked.length) fail(job.formulation?.lines?.length ? 'Nothing on the sheet is packed in this supply' : 'No formulation on this job - set the age group and supply first');
    const pickedCodes = unlinked.map((u) => String(chosen.get(u.key)?.code || '').trim().toUpperCase()).filter(Boolean);
    const items = await StockItem.find({ ...stockCodeQuery([...lines.map((l) => l.code), ...pickedCodes]), isActive: { $ne: false } });
    const itemByCode = stockCodeMap(items);
    const planned = [];
    const outside = [];
    const keyed = new Map();
    for (const u of unlinked) {
      const pick = chosen.get(u.key) || {};
      const code = String(pick.code || '').trim().toUpperCase();
      const entered = pick.actual !== '' && pick.actual != null ? Number(pick.actual) : null;
      if (entered != null && (!Number.isFinite(entered) || entered < 0)) fail(`Enter a valid quantity for ${u.name}`);
      if (!code) {
        // Made without Stocks: nothing is drawn, the quantity is only recorded.
        outside.push({ key: u.key, code: '', name: u.name, unit: u.unit, sheetUnit: u.unit, planned: u.qty, actual: entered ?? u.qty, txId: null, outside: true });
        continue;
      }
      const item = itemByCode.get(code);
      if (!item) fail(`Stock item ${code} (for ${u.name}) is not in Stocks`);
      const line = { key: u.key, code, name: `${u.name} - ${item.name}`, unit: u.unit, sheetUnit: u.unit, planned: u.qty, actual: null, txId: null };
      lines.push(line);
      if (entered != null) keyed.set(u.key, { actual: entered });
    }
    for (const line of lines) {
      const item = itemByCode.get(line.code);
      if (!item) fail(`Stock item ${line.code} is missing`);
      const entered = line.key ? keyed.get(line.key) : byCode.get(line.code);
      let actual = entered && entered.actual !== '' && entered.actual != null ? Number(entered.actual) : null;
      if (actual == null) {
        // The same unit, spoon / drop by the item's size, or one that converts by itself (kg -> g, litre -> ml).
        const factor = require('../utils/stockUnits').sheetToStock(line.unit, item);
        if (factor != null) actual = line.planned * factor;
        else fail(`Enter the actual ${item.unit} used for ${line.name} (${line.code}): the ${line.unit} to ${item.unit} conversion is not set`);
      }
      if (!Number.isFinite(actual) || actual < 0) fail(`Enter a valid quantity for ${line.code}`);
      planned.push({ line, item, actual: Math.round(actual * 1000) / 1000 });
    }
    const totalOf = new Map();
    planned.forEach((p) => totalOf.set(p.item.code, Math.round(((totalOf.get(p.item.code) || 0) + p.actual) * 1000) / 1000));
    for (const p of planned) {
      const need = totalOf.get(p.item.code);
      if (need > Number(p.item.currentStock || 0)) fail(`${p.item.name} (${p.item.code}): only ${p.item.currentStock} ${p.item.unit} in stock, ${need} ${p.item.unit} needed`);
    }
    for (const p of planned) {
      if (p.actual === 0) { p.line.actual = 0; continue; }
      // eslint-disable-next-line no-await-in-loop
      const tx = await moveStock(p.item, { type: 'consume', quantity: p.actual, delta: -p.actual, user: req.user, refType: 'job', job: job._id, ref: `${job.poNumber || job.requestId} ${job.patientName}`, note: `Preparation for ${job.patientName} Phase ${job.phase}`, via: p.line.formulaOf ? `${p.line.for} (formula of ${p.line.formulaOf})` : '' });
      p.line.actual = p.actual; p.line.txId = tx._id; p.line.unit = p.item.unit;
    }
    outside.forEach((o) => job.consumption.push(o));
    job.markModified('consumption');
    detail = [...planned.map((p) => `${p.line.code} ${p.actual} ${p.item.unit}`), ...outside.map((o) => `${o.name} ${o.actual} ${o.unit} (not from Stocks)`)].join(', ');
  }
  if (stage.key === 'fill') {
    const confirmed = new Set((parseJson(body.chits, []) || []).filter((c) => c && c.confirmed).map((c) => c.key));
    const pending = job.chits.filter((c) => !confirmed.has(c.key) && !c.confirmed);
    if (pending.length) fail(`Confirm every chit on its pack: ${pending.map((c) => `${c.name} ${c.n}/${c.of}`).join(', ')}`);
    job.chits.forEach((c) => { if (!c.confirmed) Object.assign(c, { confirmed: true, confirmedByName: req.user.name, confirmedAt: now }); });
    job.markModified('chits');
    Object.assign(request, { chitsWrittenByName: req.user.name });
    detail = `${job.chits.length} chit(s) confirmed`;
  }
  if (stage.key === 'qc') {
    if (fields.result === 'HOLD') {
      Object.assign(job.hold, { active: true, reason: `QC HOLD: ${clean(fields.findings, 500) || 'correction needed'}`, at: now, byName: req.user.name, stageKey: 'qc' });
      event(job, req.user, 'QC hold', clean(fields.findings, 500));
      await job.save();
      return respond(res, job);
    }
    Object.assign(request, { lastMedicineCheckedByName: req.user.name });
  }
  if (stage.key === 'final' && fields.result === 'HOLD') {
    // Back to Packing-2 after correction; the notes say what has to be corrected (older jobs sent it as remarks).
    const why = notes || clean(fields.remarks, 500);
    if (!why) fail('Write in the notes what has to be corrected');
    job.currentStage = STAGE_INDEX.pack2;
    // The parcel (step 10) and the final check (step 11) are done again.
    job.stages = job.stages.filter((s) => !['pack2', 'final'].includes(s.key));
    job.doctorVerification = undefined;
    job.boxReceipt = undefined;
    job.releaseRequest = undefined;
    Object.assign(job.hold, { active: true, reason: `Final check HOLD: ${why}`, at: now, byName: req.user.name, stageKey: 'final' });
    event(job, req.user, 'Final verification hold', why);
    await job.save();
    return respond(res, job);
  }
  if (stage.key === 'pack1') {
    // The photo of all medicines together (the open kit), taken where the medicines are.
    const a = fileItems(req.files?.photoA || []);
    if (!a.length && !(job.photos?.overview || []).length) fail('Upload the photo of all medicines together');
    if (a.length) { job.photos.overview = a; job.markModified('photos'); }
  }
  if (stage.key === 'photos') {
    // The treatment papers, made by the Medicine Department: a name for each and its pages (body.papers = [{ name, slot }]
    // with the pages under paper_<slot>). Papers uploaded before stay (e.g. redone after a doctor HOLD) unless named in
    // body.removePapers; a paper added again with the same name replaces them.
    await require('./treatmentPaperController').assertPaperPcc(req.user);
    const removed = new Set((parseJson(body.removePapers, []) || []).map((n) => clean(n, 120).toLowerCase()));
    let sets = (job.photos.paperSets || []).filter((p) => !removed.has(String(p.name || '').toLowerCase()));
    const added = parseJson(body.papers, []);
    for (const paper of Array.isArray(added) ? added : []) {
      const name = clean(paper?.name, 120);
      const slot = Number(paper?.slot);
      if (!name) fail('Enter the name of each paper');
      if (!Number.isInteger(slot) || slot < 0 || slot > 9) fail('Too many papers at once: save these first');
      const pages = fileItems(req.files?.[`paper_${slot}`] || []);
      if (!pages.length) fail(`Upload the pages of "${name}"`);
      sets = sets.filter((p) => String(p.name || '').toLowerCase() !== name.toLowerCase());
      sets.push({ name, files: pages });
    }
    if (!sets.length) fail('Add the treatment papers: the name of each paper and its pages');
    job.photos.paperSets = sets;
    const b = fileItems(req.files?.photoB || []);
    if (b.length) job.photos.papers.push(...b);
    job.markModified('photos');
    detail = job.photos.paperSets.map((p) => `${p.name}: ${p.files.length} page(s)`).join(' | ');
  }
  // The assigned PCC's final PASS makes the medicine READY for payment clearance and release.
  if (stage.key === 'final' && fields.result === 'PASS') {
    const prep = job.stages.find((s) => s.key === 'prepare');
    const photos = job.photos.overview || [];
    Object.assign(request, {
      status: 'made', madeAt: now, madeByName: prep?.fields?.preparerName || prep?.doneByName || req.user.name,
      packagedByName: job.stages.find((s) => s.key === 'pack2')?.doneByName || req.user.name,
      lastMedicineCheckedByName: req.user.name, packagingDetailsFilledByName: req.user.name, packagingDetailsFilledAt: now,
      medicineImageUrl: photos[0]?.url || request.medicineImageUrl || null, medicineImageFileName: photos[0]?.fileName || request.medicineImageFileName || '',
      medicineImages: [...(request.medicineImages || []), ...photos.filter((p) => !(request.medicineImages || []).some((m) => m.url === p.url))],
    });
    job.status = 'ready';
    job.releaseRequest = { startedAt: now };
    logActivity(patient, req.user, `Medicine made for Phase ${job.phase}`, `Final verification by ${req.user.name}${job.poNumber ? ` | PO ${job.poNumber}` : ''}`);
    detail = 'Medicine READY - awaiting payment clearance and release';
  }
  if (stage.key === 'release') {
    if (!job.releaseRequest?.requestedAt) fail('In Transit must request medicine release first', 409);
    if (!job.releaseRequest?.acceptedAt || job.releaseRequest?.cancelledAt) fail('The Medicine Department must verify payment and accept the release request first', 409);
    const pay = await paymentOf(patient, phaseEntry, request);
    if (!pay.patientApproved) fail('In Transit must approve the patient before release');
    if (pay.hold) fail('This phase is on hold or removed in In Transit', 409);
    if (!require('../utils/poPayment').paymentCleared(pay)) fail(pay.pendingCount ? `Verify the pending payment(s) first (${pay.pendingCount} pending)` : 'A verified payment is required before release');
    Object.assign(request, { status: 'sent_to_courier', sentToCourierAt: now, sentToCourierByName: req.user.name });
    if (!phaseEntry.transit) phaseEntry.transit = {};
    ensureSupplyRound(phaseEntry, req.user, now);
    if (ownsRound(phaseEntry, request)) Object.assign(phaseEntry.transit, { financialReleasedAt: now, financialReleasedByName: req.user.name, financialReleaseNote: `Released to In Transit by ${req.user.name}` });
    job.status = 'released';
    logActivity(patient, req.user, `Medicine released for Phase ${job.phase}`, `Released to In Transit by ${req.user.name}${job.poNumber ? ` | PO ${job.poNumber}` : ''}`);
    detail = 'Released to In Transit';
  }

  job.stages = job.stages.filter((s) => s.key !== stage.key);
  job.stages.push(record);
  job.currentStage = STAGE_INDEX[stage.key] + 1;
  event(job, req.user, `${stage.n}. ${stage.label}`, detail || notes);
  await patient.save();
  await job.save();
  await respond(res, job);
});

// @route POST /api/medicine-jobs/:id/revert   body: { stage, reason }
// Admin/Manager can revert stages; the Doctor can reopen Prescription & formulation.
// Puts the job back to the start of a stage that was completed by mistake (that stage and every later one). Drawn
// stock returns through the ledger; the cleared records stay on the job (`reverts`).
const revertJob = asyncHandler(async (req, res) => {
  if (!isAdminLike(req.user) && !(req.user.role === ROLES.DOCTOR && req.body?.stage === 'formula')) fail('Only Admin/Manager can revert other stages; the Doctor can revert Prescription & formulation', 403);
  const job = await MedicineJob.findById(req.params.id);
  if (!job) fail('Job not found', 404);
  if (job.status === 'cancelled') fail('This job is cancelled');
  const key = clean(req.body?.stage, 20);
  const index = STAGE_INDEX[key];
  if (index === undefined) fail('Unknown stage');
  const reason = clean(req.body?.reason, 500);
  if (!reason) fail('Write why this stage is reverted');
  const { patient, stage: phaseEntry, request } = await loadPatientAndRequest(job);
  if (['dispatched', 'delivered'].includes(request.courier?.status)) fail('The medicine has already left: revert the handover on the purchase order page first');
  const now = new Date();
  const returnStock = async (line) => {
    // Back to the item in use for that code (not to a deleted one of the same code).
    const item = await findStockItem(StockItem, line.code);
    if (!item) return;
    await moveStock(item, { type: 'return', quantity: line.actual, delta: Number(line.actual), user: req.user, refType: 'job', job: job._id, ref: `${job.poNumber || job.requestId} ${job.patientName}`, note: `Preparation reverted by ${req.user.role} for ${job.patientName} Phase ${job.phase}`, via: line.formulaOf ? `${line.for} (formula of ${line.formulaOf})` : '' });
  };
  const { revertJobTo } = require('../utils/revertFlow');
  ensureSupplyRound(phaseEntry, req.user, now);
  const snapshot = await revertJobTo(job, index, { request, phaseEntry: ownsRound(phaseEntry, request) ? phaseEntry : null, returnStock, now });
  const labels = snapshot.stages.map((s) => STAGES[STAGE_INDEX[s.key]]?.label || s.key);
  job.reverts.push({ at: now, byName: req.user.name, byRole: req.user.role, step: key, reason, reverted: snapshot.stages.map((s) => s.key), snapshot });
  event(job, req.user, `Reverted by ${req.user.role}`, `${labels.join(', ')} - ${reason}`);
  logActivity(patient, req.user, `Medicine job reverted for Phase ${job.phase}`, `${labels.join(', ')} - ${reason}${job.poNumber ? ` | PO ${job.poNumber}` : ''}`);
  await patient.save();
  await job.save();
  await respond(res, job);
});

// @route POST /api/medicine-jobs/:id/return   body: { reason }
// Before accepting, the Medicine Department sends an unclear request back to In Transit with what is unclear. In
// Transit corrects the request on the PO; that clears it and the request comes back here to accept.
const returnToTransit = asyncHandler(async (req, res) => {
  const job = await MedicineJob.findById(req.params.id);
  if (!job) fail('Job not found', 404);
  const roles = stageRoles(STAGES[STAGE_INDEX.accept], job);
  if (!roles.includes(stepRole(req.user))) fail('Only the Medicine Department sends a request back', 403);
  if (job.status !== 'open' || (job.currentStage || 0) > STAGE_INDEX.accept) fail('This request is already accepted; put the job on hold instead', 409);
  if (job.returned?.at) fail('This request is already with In Transit for a correction', 409);
  const reason = clean(req.body?.reason, 1000);
  if (reason.length < 3) fail('Write what is unclear in the request');
  const now = new Date();
  job.returned = { reason, at: now, byName: req.user.name };
  job.returns = [...(job.returns || []), { reason, at: now, byName: req.user.name }];
  event(job, req.user, 'Sent back to In Transit', reason);
  await job.save();
  if (job.purchaseOrder) {
    await PurchaseOrder.updateOne({ _id: job.purchaseOrder }, { $push: { events: { at: now, action: 'Medicine request sent back', details: reason, byName: req.user.name, byRole: req.user.role } } });
  }
  await respond(res, job);
});

const reviewPaymentsOf = async (job) => {
  const context = await loadPatientAndRequest(job);
  const phasePos = await phasePurchaseOrders(context.patient._id, context.stage.number);
  return { ...context, phasePos, review: releasePaymentReview(context.patient, context.stage, context.request, phasePos) };
};

const getReleasePayments = asyncHandler(async (req, res) => {
  const job = await MedicineJob.findById(req.params.id);
  if (!job) fail('Job not found', 404);
  const { review } = await reviewPaymentsOf(job);
  const { scopedPayments, ...details } = review;
  res.json({ success: true, patientName: job.patientName, ...details,
    verified: Boolean(job.releaseRequest?.transitPaymentVerifiedAt && job.releaseRequest.transitPaymentFingerprint === review.fingerprint),
    verifiedAt: job.releaseRequest?.transitPaymentVerifiedAt || null, verifiedByName: job.releaseRequest?.transitPaymentVerifiedByName || '',
  });
});

// In Transit requests release or follows up; Medicine Department checks payment and accepts.
const updateReleaseRequest = asyncHandler(async (req, res) => {
  const action = req.params.action;
  const owner = action === 'accept' ? ROLES.MEDICINE_DEPARTMENT : ROLES.IN_TRANSIT;
  if (req.user.role !== owner && !isAdminLike(req.user)) fail(action === 'accept' ? 'Only the Medicine Department can accept a release request' : 'Only In Transit can request release or update the release follow-up', 403);
  const job = await MedicineJob.findById(req.params.id);
  if (!job) fail('Job not found', 404);
  await assertPatientOpen(job);
  if (await reconcileCompletedRelease(job)) return respond(res, job);
  if (job.status !== 'ready') fail('Only medicine that passed final verification can enter the release request flow', 409);
  if (job.hold?.active) fail('Resume the job before updating the release request', 409);
  const now = new Date();
  const view = releaseView(job, now);
  if (!view) fail('Final verification must be complete before requesting release', 409);
  if (!job.releaseRequest) job.releaseRequest = {};
  const flow = job.releaseRequest;
  if (!flow.cancellations) flow.cancellations = [];
  if (!flow.extensions) flow.extensions = [];
  flow.startedAt = view.startedAt;
  flow.deadlineAt = view.deadlineAt;
  const notes = clean(req.body?.notes, 2000);
  if (action === 'accept') {
    if (view.state !== 'requested') fail('An open release request from In Transit is required before acceptance', 409);
    const { patient, stage, request } = await loadPatientAndRequest(job);
    const pay = await paymentOf(patient, stage, request);
    if (!pay.patientApproved) fail('In Transit must approve the patient first');
    if (pay.hold) fail('This phase is on hold or removed in In Transit', 409);
    if (!require('../utils/poPayment').paymentCleared(pay)) fail(pay.pendingCount ? 'Verify the pending payment(s) before accepting release' : 'A verified payment is required before accepting release');
    flow.acceptedAt = now; flow.acceptedByName = req.user.name;
    flow.paymentSnapshot = { checkedAt: now.toISOString(), checkedByName: req.user.name, totalAmount: pay.totalAmount, amountPaid: pay.amountPaid, remaining: pay.remaining, pendingCount: pay.pendingCount };
    event(job, req.user, 'Medicine release request accepted', `Payment checked: paid ${pay.amountPaid}, balance ${pay.remaining}${notes ? ` · ${notes}` : ''}`);
  } else {
    if (action === 'reopen') {
      if (view.state !== 'cancelled') fail('Only a cancelled release request can be requested again', 409);
      const days = Number(req.body?.days);
      if (!Number.isInteger(days) || days < 1 || days > 365) fail('Enter an extension of 1 to 365 days for the new request');
      if (!notes) fail('Write the reason for requesting release again');
      if (!flow.cancellations.length && flow.cancelledAt) flow.cancellations.push({ at: flow.cancelledAt, byName: flow.cancelledByName, reason: flow.cancelReason });
      const deadline = new Date(Math.max(now.getTime(), new Date(view.deadlineAt).getTime()) + days * DAY_MS);
      flow.extensions.push({ at: now, byName: req.user.name, days, previousDeadline: view.deadlineAt, deadlineAt: deadline, reason: notes });
      Object.assign(flow, { deadlineAt: deadline, reopenedAt: now, reopenedByName: req.user.name,
        cancelledAt: null, cancelledByName: '', cancelReason: '', requestedAt: null, requestedByName: '', requestNote: '',
        acceptedAt: null, acceptedByName: '', paymentSnapshot: null, transitPaymentVerifiedAt: null, transitPaymentVerifiedByName: '', transitPaymentFingerprint: '' });
      event(job, req.user, 'Medicine release request reopened', `${notes} · extended ${days} day(s), new deadline ${deadline.toISOString()}`);
    } else if (view.state !== 'awaiting_request' && !(action === 'cancel' && view.state === 'requested')) {
      fail('This release request has already been requested, accepted or cancelled', 409);
    } else if (action === 'extend') {
      const days = Number(req.body?.days);
      if (!Number.isInteger(days) || days < 1 || days > 365) fail('Enter an extension of 1 to 365 days');
      if (!notes) fail('Write the reason for extending the deadline');
      const deadline = new Date(Math.max(now.getTime(), new Date(view.deadlineAt).getTime()) + days * DAY_MS);
      flow.extensions.push({ at: now, byName: req.user.name, days, previousDeadline: view.deadlineAt, deadlineAt: deadline, reason: notes });
      flow.deadlineAt = deadline;
      event(job, req.user, 'Medicine release deadline extended', `${days} day(s); new deadline ${deadline.toISOString()} · ${notes}`);
    } else if (action === 'cancel') {
      if (view.state !== 'requested' && !view.overdue) fail('The cancel option is available once the release follow-up deadline passes', 409);
      if (!notes) fail('Write the reason for cancelling the release request');
      flow.cancelledAt = now; flow.cancelledByName = req.user.name; flow.cancelReason = notes;
      flow.cancellations.push({ at: now, byName: req.user.name, reason: notes });
      event(job, req.user, 'Medicine release request cancelled', notes);
    } else if (action === 'status' || action === 'request' || action === 'verify-payment') {
      if (view.overdue) fail('The 20-day follow-up deadline has passed. Extend the deadline or cancel the release request.', 409);
      if (action === 'verify-payment') {
        const { patient, stage, request, phasePos, review } = await reviewPaymentsOf(job);
        if (req.body?.confirmed !== true) fail('Confirm that you checked the payment details and available screenshots');
        if (!req.body?.fingerprint || req.body.fingerprint !== review.fingerprint) fail('Payment details changed. Reload and check the latest payment details and screenshots.', 409);
        if ((patient.approvalStatus || 'approved') !== 'approved') fail('Approve the patient before verifying release payments');
        if (stage.transit?.holdActive || stage.transit?.removedAt) fail('This phase is on hold or removed in In Transit', 409);
        let approved = 0;
        for (const payment of review.scopedPayments) {
          if (payment.approvalStatus === 'pending') {
            Object.assign(payment, { approvalStatus: 'approved', approvedAt: now, approvedByName: req.user.name });
            logActivity(patient, req.user, `Payment approved for Phase ${stage.number}`, `${payment.amount} · medicine release payment review`);
            approved += 1;
          }
        }
        const checked = releasePaymentReview(patient, stage, request, phasePos);
        if (!require('../utils/poPayment').paymentCleared(checked.summary)) fail('A verified payment is required before requesting medicine release');
        flow.transitPaymentVerifiedAt = now; flow.transitPaymentVerifiedByName = req.user.name; flow.transitPaymentFingerprint = checked.fingerprint;
        event(job, req.user, 'In Transit verified release payments', `${approved} payment(s) approved; paid ${checked.summary.amountPaid}, balance ${checked.summary.remaining}${notes ? ` · ${notes}` : ''}`);
        await patient.save();
      } else if (action === 'request') {
        const { review } = await reviewPaymentsOf(job);
        if (!flow.transitPaymentVerifiedAt || flow.transitPaymentFingerprint !== review.fingerprint) fail('Verify the current payment details and screenshots before requesting medicine release', 409);
        if (!require('../utils/poPayment').paymentCleared(review.summary)) fail('Verify the pending payment(s) before requesting medicine release');
        flow.requestedAt = now; flow.requestedByName = req.user.name; flow.requestNote = notes;
        event(job, req.user, 'Medicine release requested', notes || 'In Transit requested release from the Medicine Department');
      } else {
        const status = String(req.body?.status || '');
        if (!FOLLOWUP_STATUSES[status]) fail('Choose a valid release follow-up status');
        flow.followupStatus = status; flow.statusUpdatedAt = now; flow.statusUpdatedByName = req.user.name;
        event(job, req.user, 'Medicine release follow-up updated', `${FOLLOWUP_STATUSES[status]}${notes ? ` · ${notes}` : ''}`);
      }
    } else fail('Unknown release action');
  }
  job.markModified('releaseRequest');
  await job.save();
  await respond(res, job);
});

// The release follow-up still open: ready medicine waiting for its request, acceptance or release. A released job has
// nothing left to follow up (the queue never showed it here), so it is not read.
const listReleaseRequests = asyncHandler(async (req, res) => {
  const jobs = await MedicineJob.find(await withoutClosedPatients({ status: 'ready' })).select('-events -formulation -chits -consumption -photos').sort({ 'stages.doneAt': 1, createdAt: 1 }).lean();
  res.json({ success: true, items: jobs.map((j) => buildJobView(j)).filter((v) => v.releaseRequest) });
});

// Medicine Department requests a box handover; the assigned final-check PCC records receipt.
// This records custody independently of the existing payment/release gates.
const updateBoxReceipt = asyncHandler(async (req, res) => {
  const receiving = req.params.action === 'receive';
  if (receiving) {
    if (req.user.role !== ROLES.ASSISTANT_DOCTOR) fail('Only the assigned final-check PCC can confirm receipt', 403);
    await require('./treatmentPaperController').assertKindPcc('final', req.user);
  } else {
    if (req.user.role !== ROLES.MEDICINE_DEPARTMENT && !isAdminLike(req.user)) fail('Only the Medicine Department can request box receipt', 403);
    if (!(await require('./treatmentPaperController').getKindPcc('final'))) fail('Choose the final verification PCC in Settings before requesting box receipt', 409);
  }
  const job = await MedicineJob.findById(req.params.id);
  if (!job) fail('Job not found', 404);
  await assertPatientOpen(job);
  if (job.status === 'cancelled' || job.hold?.active) fail('Resume the job before requesting or confirming box receipt', 409);
  if (!job.stages.some((s) => s.key === 'final' && s.doneAt)) fail('Complete the final verification check first', 409);
  if (job.boxReceipt?.receivedAt) fail('This medicine box has already been received', 409);
  if (receiving) {
    if (!job.boxReceipt?.requestedAt) fail('The Medicine Department must request box receipt first', 409);
    Object.assign(job.boxReceipt, { receivedAt: new Date(), receivedBy: req.user._id, receivedByName: req.user.name, receivedNote: clean(req.body?.notes, 2000) });
    event(job, req.user, 'Medicine box received', job.boxReceipt.receivedNote || 'Assigned final-check PCC confirmed receipt of the medicine box');
  } else {
    if (job.boxReceipt?.requestedAt) fail('A request to receive this medicine box is already pending', 409);
    job.boxReceipt = { requestedAt: new Date(), requestedBy: req.user._id, requestedByName: req.user.name, requestNote: clean(req.body?.notes, 2000) };
    event(job, req.user, 'Medicine box receipt requested', job.boxReceipt.requestNote || 'Medicine Department asked the assigned final-check PCC to receive the medicine box');
  }
  await job.save();
  await respond(res, job);
});

const listBoxReceipts = asyncHandler(async (req, res) => {
  const jobs = await MedicineJob.find(await withoutClosedPatients({ status: { $ne: 'cancelled' }, 'boxReceipt.requestedAt': { $ne: null }, 'boxReceipt.receivedAt': null }))
    .select('patientName patientCode phase poNumber boxReceipt hold').sort({ 'boxReceipt.requestedAt': 1 }).lean();
  res.json({ success: true, items: jobs.map((j) => ({ id: String(j._id), patientName: j.patientName, patientCode: j.patientCode, phase: j.phase, poNumber: j.poNumber, hold: j.hold?.active ? j.hold.reason : '', boxReceipt: buildJobView(j).boxReceipt })) });
});

// @route POST /api/medicine-jobs/:id/doctor-verification
// The assigned PCC records their confirmation after checking the kit with the doctor.
const confirmDoctorVerification = asyncHandler(async (req, res) => {
  const job = await MedicineJob.findById(req.params.id);
  if (!job) fail('Job not found', 404);
  await assertPatientOpen(job);
  if (req.user.role !== ROLES.ASSISTANT_DOCTOR) fail('Only the assigned final-check PCC can confirm doctor verification', 403);
  await require('./treatmentPaperController').assertKindPcc('final', req.user);
  if (job.status === 'cancelled' || job.hold?.active) fail('Doctor verification cannot be confirmed for a cancelled job or a job on hold', 409);
  if ((job.currentStage || 0) < STAGE_INDEX.final && !job.stages.some((s) => s.key === 'final' && s.doneAt)) fail('Complete Packing-2 before confirming doctor verification', 409);
  if (job.doctorVerification?.confirmedAt) fail('Doctor verification is already confirmed', 409);
  const doctorName = clean(req.body?.doctorName, 120);
  if (!doctorName) fail('Enter the name of the doctor who verified the kit');
  if (req.body?.confirmed !== true) fail('Confirm that you verified the kit with the doctor');
  job.doctorVerification = { doctorName, confirmedAt: new Date(), confirmedBy: req.user._id, confirmedByName: req.user.name, notes: clean(req.body?.notes, 2000) };
  event(job, req.user, 'Doctor final verification confirmed', `Verified with ${doctorName}${job.doctorVerification.notes ? ` - ${job.doctorVerification.notes}` : ''}`);
  await job.save();
  await respond(res, job);
});

// @route POST /api/medicine-jobs/:id/hold   body: { reason }
const holdJob = asyncHandler(async (req, res) => {
  const job = await MedicineJob.findById(req.params.id);
  if (!job) fail('Job not found', 404);
  if (job.status === 'released') fail('This medicine is already released');
  // The quality check (and its HOLD) is the Manager's now, so In Transit has no fulfilment step to send back; the
  // final-check PCC sends back only from the final check.
  if (req.user.role === ROLES.IN_TRANSIT) fail('The quality check is done by the Manager now; In Transit cannot send a job back', 403);
  if (req.user.role === ROLES.ASSISTANT_DOCTOR) {
    if (STAGES[job.currentStage]?.key !== 'final') fail('The PCC can send a job back only at the final check', 403);
    await require('./treatmentPaperController').assertKindPcc('final', req.user);
  }
  const reason = clean(req.body?.reason, 500);
  if (!reason) fail('Write the reason for the hold');
  Object.assign(job.hold, { active: true, reason, at: new Date(), byName: req.user.name, stageKey: STAGES[job.currentStage]?.key || '' });
  event(job, req.user, 'Hold', reason);
  await job.save();
  await respond(res, job);
});

// @route POST /api/medicine-jobs/:id/resume   body: { note }
const resumeJob = asyncHandler(async (req, res) => {
  const job = await MedicineJob.findById(req.params.id);
  if (!job) fail('Job not found', 404);
  await assertPatientOpen(job);
  if (!job.hold?.active) fail('This job is not on hold');
  const note = clean(req.body?.note, 500);
  if (!note) fail('Write the corrective action taken');
  Object.assign(job.hold, { active: false, reason: '', at: null, byName: '', stageKey: '' });
  event(job, req.user, 'Resumed', note);
  await job.save();
  await respond(res, job);
});

// Post counselling changed the ready date / supply / age group before the request was accepted: the waiting job follows
// (and its formulation sheet is rebuilt for the new supply and age group).
const applyPlanToJob = async (job, { readyBy, plan, part, ageBand, extra = {} }, user, details, action = 'Plan changed by post counselling') => {
  if (!job || (job.currentStage || 0) > 0) return;
  const sheetChanged = plan !== job.supplyPlan || part !== job.supplyPart || ageBand !== job.ageBand;
  Object.assign(job, { readyByDate: readyBy, supplyPlan: plan, supplyPart: part, ageBand, ...extra });
  if (sheetChanged) await applyFormulation(job);
  event(job, user, action, details);
  await job.save();
};

// @route GET /api/medicine-jobs/patient-file/:patientId   The patient's Records Room PDF(s), read with a medicine request.
const getPatientFile = asyncHandler(async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(String(req.params.patientId))) fail('Patient not found', 404);
  const patient = await Patient.findById(req.params.patientId).select('patientCode').lean();
  if (!patient) fail('Patient not found', 404);
  res.json({ success: true, documents: await patientDocuments(patient) });
});


// @route POST /api/medicine-jobs/:id/ring-transit   body: { note }
// The Medicine Department rings the Manager's alarm when a job waits on the quality check, or the PCC's when it waits
// for the treatment papers / final check. (Route name kept from when the quality check was In Transit's.)
const QC_STAGE_KEYS = ['qc'];
// Treatment papers are done by the Medicine Department; only the final check needs the PCC's alarm.
const PCC_STAGE_KEYS = [/* 'photos', */ 'final'];
const RING_STAGE_KEYS = [...QC_STAGE_KEYS, ...PCC_STAGE_KEYS];
const ringTransit = asyncHandler(async (req, res) => {
  const job = await MedicineJob.findById(req.params.id);
  if (!job) fail('Job not found', 404);
  await assertPatientOpen(job);
  const key = STAGES[job.currentStage || 0]?.key;
  if (job.status !== 'open' || !RING_STAGE_KEYS.includes(key)) fail('This job is not waiting on the Manager or the PCC', 409);
  const note = clean(req.body?.note, 300);
  const paperPcc = PCC_STAGE_KEYS.includes(key) ? await require('./treatmentPaperController').pccForStage(key) : null;
  if (PCC_STAGE_KEYS.includes(key) && !paperPcc) fail('The admin has not chosen the PCC for this step yet (Settings)', 409);
  job.transitAlarm = { at: new Date(), byName: req.user.name, note, stageKey: key };
  const forPcc = PCC_STAGE_KEYS.includes(key);
  event(job, req.user, forPcc ? 'Alarm rung for the PCC' : 'Alarm rung for the Manager', `${STAGES[job.currentStage].label}${note ? ` - ${note}` : ''}`);
  await job.save();
  const io = req.app?.get?.('io');
  if (forPcc) {
    // Only to the PCC the admin chose.
    io?.to(`enquiry:user:${paperPcc.id}`).emit('pcc:alarm', { id: String(job._id), stage: key });
  } else io?.to('enquiry:managers').emit('qc:alarm', { id: String(job._id) });
  return respond(res, job);
});

// @route GET /api/medicine-jobs/qc-alarms   (also /transit-alarms, the old name)
// Jobs whose alarm the Medicine Department rang and which still wait on the Manager's quality check.
const transitAlarms = asyncHandler(async (req, res) => {
  const jobs = await MedicineJob.find(await withoutClosedPatients({ status: 'open', 'transitAlarm.at': { $ne: null }, currentStage: { $in: QC_STAGE_KEYS.map((k) => STAGE_INDEX[k]) } }))
    .select('patientName patientCode phase poNumber purchaseOrder currentStage transitAlarm').lean();
  const alarms = jobs.filter((j) => j.transitAlarm?.stageKey === STAGES[j.currentStage]?.key).map((j) => ({
    id: String(j._id), patientName: j.patientName, patientCode: j.patientCode || '', phase: j.phase, poNumber: j.poNumber || '',
    purchaseOrderId: j.purchaseOrder ? String(j.purchaseOrder) : '', step: STAGES[j.currentStage].label, stepNo: j.currentStage + 1,
    at: j.transitAlarm.at, byName: j.transitAlarm.byName, note: j.transitAlarm.note,
  })).sort((a, b) => new Date(b.at) - new Date(a.at));
  res.json({ success: true, alarms });
});

// @route GET /api/medicine-jobs/doctor-alarms
// Formulations waiting on the doctor (step 2) for more than a day: the doctor's page rings an alarm until they are sent.
const FORMULATION_ALARM_AFTER_MS = 24 * 3600000;
const doctorAlarms = asyncHandler(async (req, res) => {
  const now = Date.now();
  const jobs = await MedicineJob.find(await withoutClosedPatients({ status: 'open', currentStage: STAGE_INDEX.formula, 'hold.active': { $ne: true } }))
    .select('patientName patientCode phase poNumber stages.key stages.doneAt requestedAt').lean();
  const alarms = jobs.map((job) => {
    const since = (job.stages || []).find((s) => s.key === 'accept')?.doneAt || job.requestedAt;
    return { id: String(job._id), patientName: job.patientName, patientCode: job.patientCode || '', phase: job.phase, poNumber: job.poNumber || '', since, hours: since ? Math.floor((now - new Date(since).getTime()) / 3600000) : null };
  }).filter((a) => a.since && now - new Date(a.since).getTime() > FORMULATION_ALARM_AFTER_MS).sort((a, b) => new Date(a.since) - new Date(b.since));
  res.json({ success: true, alarms });
});

module.exports = { approveScope, setBottles, editChit, getReleasePayments, listReleaseRequests, updateReleaseRequest, listBoxReceipts, updateBoxReceipt, confirmDoctorVerification, ringTransit, transitAlarms, doctorAlarms, returnToTransit, getPatientFile, applyPlanToJob, jobActionBy, revertJob, JOB_ROLES, JOB_VIEW_ROLES, openForRequest, listJobs, getJob, setSupply, editFormulation, rebuildSheet, completeStage, holdJob, resumeJob, findOrCreateJob };
