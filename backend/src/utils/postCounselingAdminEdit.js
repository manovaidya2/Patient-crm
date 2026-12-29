// The Admin corrects a post-counselling record after its outcome (asked 2026-12-29: "post counseling m jo purchase ki
// details daali jaati hain ya package not purchase m jaata hain ya package purchase ho jaata hain ... saari details
// ka access ho edit karne ka admin and superadmin k pass"). The Super Admin works as the Admin.
//   - Before an outcome the record is edited as always. After it (converted / package not purchased) it used to be
//     closed for everyone; now the Admin can change it, with a reason. Every change is kept on the record
//     (`postCounseling.adminEdits`) with who, when and why. The outcome itself is not undone.
//   - Package not purchased: everything is open (sections C and E, the PO paper if one was filled, why it was not
//     purchased). The Package Not Bought record and the reception columns follow.
//   - Converted: a purchase order stands on the record. The approved fee, the payment plan and its parts are the
//     PO's now: they are changed with the Admin's "Edit PO" (utils/poFullEdit.js, with its own rules for a verified
//     payment and so on), and the record follows the PO (`fromPo`). The components and the notes are changed here.
// Free of the database (except `syncEntryFromPo` at the end), so it can be tested alone.
const mongoose = require('mongoose');
const { COMPONENTS, CUSTOM_PRICE_KEY, cleanRecord, normalizeRecord, emptyRecord, totals: recordTotals } = require('./postCounselingRecord');
const { applyParts } = require('./paymentParts');
const purchase = require('./purchaseOrderRecord');

const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const KEYS = COMPONENTS.map((component) => component.key);
const LABEL = Object.fromEntries(COMPONENTS.map((component) => [component.key, component.label]));
const rs = (n) => `Rs ${Number(n || 0).toLocaleString('en-IN')}`;
const short = (value, max = 200) => { const v = String(value ?? '').trim().replace(/[\r\n\t]+/g, ' '); return v.length > max ? `${v.slice(0, max - 3)}...` : v; };
const shown = (value) => short(value) || 'none';
const moneyShown = (value) => (value === '' || value === null || value === undefined ? 'none' : rs(value));
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const PARTS = [1, 2, 3];

// The saved record as the form reads it (an old record gets its approved fee worked out).
const savedRecord = (saved) => normalizeRecord({ ...emptyRecord(), ...(saved || {}) });
// The ticks the package value is worked out from: the Post Counselor's, also after the doctor changed the treatment
// ticks at the formulation step (utils/treatmentScope.js).
const billedOf = (record) => record?.components?.postCounselorSelected || record?.components?.selected || [];

// The record as the Admin saved it, cleaned by the same rules as the Post Counselor's own save.
// converted: the fee, the plan and the parts stay as the record has them (they follow the purchase order).
const editedRecord = (saved, raw = {}, { converted = false } = {}) => {
  const before = savedRecord(saved);
  const reviewed = Array.isArray(before.components?.postCounselorSelected);
  const ticks = KEYS.filter((key) => (Array.isArray(raw?.components?.selected) ? raw.components.selected : before.components.selected || []).includes(key));
  if (converted && !ticks.length) throw fail('Keep at least one treatment component ticked');
  // After the doctor's change the value still comes from the Post Counselor's ticks; the Admin's ticks are the
  // treatment that is given.
  const billed = reviewed ? KEYS.filter((key) => before.components.postCounselorSelected.includes(key)) : ticks;
  const e = { ...(raw?.e || {}) };
  if (converted) {
    Object.assign(e, { approvedProgramFee: before.totals.approvedProgramFee, paymentPlan: before.e.paymentPlan });
    for (const n of PARTS) Object.assign(e, { [`part${n}Amount`]: before.e[`part${n}Amount`], [`part${n}Due`]: before.e[`part${n}Due`], [`part${n}DueNote`]: before.e[`part${n}DueNote`] });
  }
  const cleaned = cleanRecord({
    a: raw?.a ?? before.a, b: raw?.b ?? before.b,
    components: { selected: billed, ayurvedicPrice: raw?.components?.ayurvedicPrice ?? before.components.ayurvedicPrice },
    otherComponent: raw?.otherComponent ?? before.otherComponent, e,
  }, { feeAboveReference: converted });
  const record = {
    ...cleaned,
    components: { ...(saved?.components || {}), selected: ticks, ayurvedicPrice: cleaned.components.ayurvedicPrice },
  };
  // Anything else the saved record carries stays as it is.
  for (const key of Object.keys(saved || {})) if (!(key in record)) record[key] = saved[key];
  return record;
};

// What the Admin changed on the record: [{ field, label, from, to }].
const recordChanges = (saved, after) => {
  const before = savedRecord(saved);
  const changes = [];
  const add = (field, label, from, to) => { if (from !== to) changes.push({ field, label, from, to }); };
  const was = (before.components?.selected || []).filter((key) => KEYS.includes(key));
  const now = after.components?.selected || [];
  const added = now.filter((key) => !was.includes(key));
  const removed = was.filter((key) => !now.includes(key));
  if (added.length) changes.push({ field: 'componentsAdded', label: 'Components added', from: 'not ticked', to: short(added.map((key) => LABEL[key]).join(', '), 400) });
  if (removed.length) changes.push({ field: 'componentsRemoved', label: 'Components removed', from: short(removed.map((key) => LABEL[key]).join(', '), 400), to: 'not ticked' });
  add('ayurvedicPrice', `${LABEL[CUSTOM_PRICE_KEY]} price`, moneyShown(before.components?.ayurvedicPrice), moneyShown(after.components?.ayurvedicPrice));
  add('otherComponent', 'Other doctor-recommended component', shown(before.otherComponent), shown(after.otherComponent));
  add('referenceValue', 'Reference value', rs(before.totals?.referenceValue), rs(after.totals?.referenceValue));
  add('approvedProgramFee', 'Approved program fee', rs(before.totals?.approvedProgramFee), rs(after.totals?.approvedProgramFee));
  add('paymentPlan', 'Payment plan', shown(before.e?.paymentPlan), shown(after.e?.paymentPlan));
  for (const n of PARTS) add(`part${n}Amount`, `Part ${n}`, moneyShown(before.e?.[`part${n}Amount`]), moneyShown(after.e?.[`part${n}Amount`]));
  add('otherPlan', 'Other approved plan / note', shown(before.e?.otherPlan), shown(after.e?.otherPlan));
  return changes;
};

// Why the package was not purchased and its notes (kept on the Package Not Bought record).
// Returns { changes, set } where `set` is what to write on that record.
const notPurchasedEdit = (row = {}, body = {}) => {
  const changes = [];
  const set = {};
  if (body.reason !== undefined) {
    const reason = String(body.reason ?? '').trim().slice(0, 1000);
    if (!reason) throw fail('Enter why the package was not purchased');
    if (reason !== String(row.reason || '').trim()) { set.reason = reason; changes.push({ field: 'notPurchasedReason', label: 'Why it was not purchased', from: shown(row.reason), to: shown(reason) }); }
  }
  if (body.notes !== undefined) {
    const notes = String(body.notes ?? '').trim().slice(0, 2000);
    if (notes !== String(row.notes || '').trim()) { set.notes = notes; changes.push({ field: 'notPurchasedNotes', label: 'Package Not Bought notes', from: shown(row.notes), to: shown(notes) }); }
  }
  return { changes, set };
};

// The record's copy of a purchase order that the Admin changed: `{ 'postCounseling.<path>': value }` for what no
// longer says what the PO says (empty when they agree). pc: the entry's postCounseling; po: the saved PO.
const fromPo = (pc = {}, po = {}) => {
  const set = {};
  const fee = Number(po.amount || 0);
  const paper = po.paperValues && typeof po.paperValues === 'object' ? po.paperValues : null;
  const saved = pc.purchase || null;
  let values = saved?.values || null;
  if (paper) {
    const { totals: paperTotals, ...onPo } = paper;
    values = { ...(values || {}), ...onPo, poNo: po.poNumber || onPo.poNo || '' };
    if (Array.isArray(po.paperImages)) values.paperImages = po.paperImages.filter((file) => file?.url).map((file) => ({ url: String(file.url), fileName: file.fileName || 'PO paper' }));
  }
  if (values) {
    const next = { ...(saved || {}), values, totals: { ...(saved?.totals || {}), ...purchase.totals(values, fee) } };
    if (!same(next.values, saved?.values) || !same(next.totals, saved?.totals)) set['postCounseling.purchase'] = next;
  }
  if (pc.record?.e && fee > 0) {
    const before = savedRecord(pc.record);
    const e = { ...before.e };
    if (fee !== Number(before.totals?.approvedProgramFee || 0)) e.approvedProgramFee = fee;
    if (paper) {
      // An EMI plan has no box of its own on the PO paper (it reads empty there): it stays.
      if (purchase.PLANS.includes(paper.plan) && paper.plan !== e.paymentPlan) e.paymentPlan = paper.plan;
      for (const n of PARTS) {
        const key = `part${n}Amount`;
        if (paper[key] !== undefined && String(paper[key] ?? '') !== String(e[key] ?? '')) e[key] = paper[key] ?? '';
      }
    }
    const totals = recordTotals({ selected: billedOf(before), ayurvedicPrice: before.components?.ayurvedicPrice, approvedFee: e.approvedProgramFee });
    e.concession = totals.concession;
    try { applyParts(e, e, totals.approvedProgramFee); } catch { /* parts that no longer fit the fee stay as they are */ }
    if (!same(e, before.e) || !same(totals, before.totals)) set['postCounseling.record'] = { ...pc.record, e, totals };
  }
  return set;
};

const plain = (doc) => (doc?.toObject ? doc.toObject() : doc);

// After the Admin's "Edit PO": the post-counselling record this PO was made from follows the PO, so Post Counseling
// Done, the PO page's record and the reception columns say the same. `edit`: the change as kept on the PO.
// Never fails the PO edit itself.
const syncEntryFromPo = async (po, edit = null, app = null) => {
  try {
    if (mongoose.connection.readyState !== 1 || !po?.poNumber) return null;
    const Management = require('../models/AppointmentManagementEntry');
    const entry = await Management.findOne({ 'postCounseling.purchase.values.poNo': po.poNumber, 'postCounseling.outcome.kind': 'converted' })
      .select('postCounseling registration.postCounselor').lean();
    if (!entry) return null;
    const set = fromPo(entry.postCounseling, plain(po));
    if (!Object.keys(set).length) return null;
    const kept = edit ? { at: edit.at || new Date(), byName: edit.byName || '', byRole: edit.byRole || '', reason: edit.reason || '', source: 'purchase_order', poNumber: po.poNumber, changes: (edit.changes || []).map(({ field, label, from, to }) => ({ field, label, from, to })) } : null;
    await Management.updateOne({ _id: entry._id }, { $set: set, ...(kept ? { $push: { 'postCounseling.adminEdits': kept } } : {}) });
    await require('./receptionPackage').fillReceptionPackage(entry._id);
    const { postCounselingUserRoom, POST_COUNSELING_ALL_ROOM } = require('../realtime/salesSheetSocket');
    app?.get?.('io')?.to(postCounselingUserRoom(entry.registration?.postCounselor)).to(POST_COUNSELING_ALL_ROOM).emit('post-counseling:changed', { id: String(entry._id) });
    return String(entry._id);
  } catch (error) {
    console.error(`The post-counselling record could not follow ${po?.poNumber || 'the PO'}: ${error.message}`);
    return null;
  }
};

module.exports = { savedRecord, billedOf, editedRecord, recordChanges, notPurchasedEdit, fromPo, syncEntryFromPo };
