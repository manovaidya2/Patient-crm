// Digital purchase order: the post-counselling package (section C components, section E fee and payment plan) as a
// purchase order the parent opens on a public link, ticks the consent and signs (with a finger, or a photo of the
// signature). Pure rules here - no database - so they are tested (digitalPo.test.js).
//
// What the public link may show is only what is in the snapshot below: the patient's name and ID, program, age,
// phase, the parent's name, the Post Counselor's name and the PO value / first payment / tentative payment (format 2, user
// 2026-12-18: no component list or prices any more). Never the phone numbers, the notes, the payment records or
// anything else of the patient. Older purchase orders keep their own snapshot (components + fee, no `format`) and are
// still drawn that way.
const crypto = require('crypto');
const { COMPONENTS, normalizeRecord, emptyRecord } = require('./postCounselingRecord');

const LINK_DAYS = 30;
const FORMAT = 2;
// The program printed on the purchase order (the Post Counselor can change it in the preview).
const PROGRAM_LABEL = { autism_adhd: 'Child Development', mental_health: 'Mental Health', other: 'Other' };
// The consent the parent ticks (all of them) before signing: the clinic's paper consent, in four points.
const CONSENT_ITEMS = [
  { key: 'accepted', en: 'I/We confirm that the approved treatment plan, patient-specific Ayurvedic medicine order and payment plan have been explained and accepted.', hi: '' },
  { key: 'authorize', en: 'The signed Treatment Consent and accepted Purchase Order constitute official authorization to initiate the customized medicine preparation process, normally on the same day as order acceptance.', hi: '' },
  { key: 'payFull', en: 'I/We agree to pay the FULL APPROVED TREATMENT AMOUNT according to the authorized payment/EMI schedule; the remaining balance is payable in full before medicine dispatch.', hi: '' },
  { key: 'policy', en: 'I/We acknowledge the disclosed cancellation and refund policy, including the restriction on change-of-mind cancellation after preparation has commenced. Up to four patient-requested session reschedulings are permitted during the treatment course; clinic-initiated changes are excluded. I/We authorize the order to proceed under these agreed terms.', hi: '' },
];
// The consent of purchase orders signed before 2026-12-18: their signed paper shows the points the parent ticked then.
const LEGACY_CONSENT_ITEMS = [
  { key: 'explained', en: 'The treatment plan, its price and what is / is not included were explained to me in my language.', hi: 'इलाज की योजना, उसकी कीमत और क्या शामिल है / क्या नहीं, यह मुझे मेरी भाषा में समझाया गया है।' },
  { key: 'noGuarantee', en: 'I understand that results are not guaranteed and differ from child to child.', hi: 'मैं समझता/समझती हूँ कि परिणाम की गारंटी नहीं है और हर बच्चे में अलग हो सकते हैं।' },
  { key: 'onlyListed', en: 'Only the components listed above are included; future items are not promised.', hi: 'सिर्फ़ ऊपर लिखे components शामिल हैं; आगे की चीज़ों का वादा नहीं है।' },
  { key: 'agree', en: 'I agree to the approved program fee and payment plan above and give my consent to start the treatment.', hi: 'मैं ऊपर लिखी approved fee और payment plan से सहमत हूँ और इलाज शुरू करने की सहमति देता/देती हूँ।' },
];
const LEGACY_KEYS = new Set(LEGACY_CONSENT_ITEMS.map((item) => item.key));
// The consent wording a signed purchase order is shown with: the one the parent ticked.
const consentItemsFor = (signed) => ((signed?.consents || []).some((key) => LEGACY_KEYS.has(key)) ? LEGACY_CONSENT_ITEMS : CONSENT_ITEMS);
const RELATIONS = ['Mother', 'Father', 'Guardian', 'Self', 'Other'];
const NOTE = 'Only doctor-selected components apply. Session counts are not additional to integrated follow-ups unless specified.';

const text = (value, max = 200) => String(value ?? '').trim().slice(0, max);
const money = (value) => (value === '' || value === null || value === undefined ? null : Number(value) || 0);
const typedMoney = (value) => {
  const raw = String(value ?? '').replace(/[,\s₹]/g, '').replace(/^rs\.?/i, '');
  if (raw === '') return 0;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
};

// The link's secret: 32 random bytes (43 characters). Unguessable; checked by shape before any lookup.
const newToken = () => crypto.randomBytes(32).toString('base64url');
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;
const validToken = (token) => TOKEN_SHAPE.test(String(token || ''));
const newRef = (now = new Date()) => {
  const ist = new Date(now.getTime() + 19800000).toISOString();
  return `DPO-${ist.slice(2, 4)}${ist.slice(5, 7)}${ist.slice(8, 10)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
};

// The treatment components ticked in the record (a purchase order needs at least one, though it no longer lists them).
const componentsChosen = (record) => {
  const rec = normalizeRecord({ ...emptyRecord(), ...(record || {}) });
  return COMPONENTS.filter((c) => (rec.components?.selected || []).includes(c.key)).map((c) => c.key);
};

// The purchase order as the parent sees and signs it, frozen when the link is made (format 2).
// PO value = the approved program fee; first payment = what the parent pays first: the record's Part 1 (the whole
// fee on the 'Full' plan), else what was received at the purchase step; tentative payment = what is left after the
// first payment (PO value - first payment). purchase: entry.postCounseling.purchase (may be empty).
const snapshotOf = ({ registration, record, phase, purchase = null, now = new Date() }) => {
  const f = registration?.fields || {};
  const rec = normalizeRecord({ ...emptyRecord(), ...(record || {}) });
  const poValue = Number(rec.totals?.approvedProgramFee || 0);
  const part1 = money(rec.e?.part1Amount);
  const first = part1 !== null ? part1
    : rec.e?.paymentPlan === 'Full' ? poValue
      : purchase?.savedAt ? Number(purchase.values?.amountReceivedNow || 0) : 0;
  const firstPayment = Math.min(Math.max(Number(first) || 0, 0), poValue);
  return {
    format: FORMAT,
    date: new Date(now.getTime() + 19800000).toISOString().slice(0, 10),
    patient: {
      name: text(f.patientName, 120), patientId: text(registration?.patientId, 40), program: PROGRAM_LABEL[f.category] || '', age: text(f.age, 20),
      parent: text(f.fatherName || f.motherName || f.primaryCaregiver, 120), phase: Number(phase) || 1, counsellor: text(registration?.postCounselorName, 120),
    },
    poValue,
    firstPayment,
    tentativePayment: Math.round((poValue - firstPayment) * 100) / 100,
  };
};

// What the Post Counselor changed in the preview before the link is made: the patient's name, program, age and the
// parent's name, the PO value and the first payment (the tentative payment is worked out). Patient ID, phase and the Post
// Counselor stay as the system has them. Returns { value } (the snapshot with the changes) or { error }.
const EDITABLE = { name: 120, program: 60, age: 20, parent: 120 };
const applyEdits = (snapshot, edits) => {
  if (!edits || typeof edits !== 'object') return { value: snapshot };
  const next = { ...snapshot, patient: { ...snapshot.patient } };
  const p = edits.patient && typeof edits.patient === 'object' ? edits.patient : {};
  Object.entries(EDITABLE).forEach(([key, max]) => { if (p[key] !== undefined) next.patient[key] = text(p[key], max); });
  if (next.patient.name.length < 2) return { error: 'Write the patient name' };
  if (!next.patient.program) return { error: 'Write the program' };
  if (edits.poValue !== undefined) next.poValue = typedMoney(edits.poValue);
  if (edits.firstPayment !== undefined) next.firstPayment = typedMoney(edits.firstPayment);
  if (!Number.isFinite(next.poValue) || !(next.poValue > 0)) return { error: 'The PO value must be more than Rs 0' };
  if (!Number.isFinite(next.firstPayment) || next.firstPayment < 0) return { error: 'The first payment must be a number (0 if none)' };
  if (next.firstPayment > next.poValue) return { error: 'The first payment cannot be more than the PO value' };
  next.tentativePayment = Math.round((next.poValue - next.firstPayment) * 100) / 100;
  return { value: next };
};

// The parent's answers on the public page: every consent ticked, a name, who they are.
const cleanSign = (body = {}) => {
  let consents = body.consents;
  if (typeof consents === 'string') { try { consents = JSON.parse(consents); } catch { consents = [consents]; } }
  consents = Array.isArray(consents) ? consents.map(String) : [];
  const missing = CONSENT_ITEMS.filter((item) => !consents.includes(item.key));
  if (missing.length) return { error: 'Please tick every consent point / सभी सहमति बिंदु टिक करें' };
  const signerName = text(body.signerName, 80);
  if (signerName.length < 2) return { error: 'Write your full name / अपना पूरा नाम लिखें' };
  const relation = RELATIONS.includes(body.relation) ? body.relation : '';
  if (!relation) return { error: 'Choose who is signing / कौन sign कर रहा है चुनें' };
  const kind = body.kind === 'photo' ? 'photo' : 'drawn';
  return { value: { consents: CONSENT_ITEMS.map((item) => item.key), signerName, relation, kind } };
};

// The signature file must really be an image (checked by its first bytes, not the name it came with).
const imageType = (buffer) => {
  if (!buffer || buffer.length < 12) return '';
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return 'png';
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpg';
  if (buffer.slice(0, 4).toString('ascii') === 'RIFF' && buffer.slice(8, 12).toString('ascii') === 'WEBP') return 'webp';
  return '';
};
const MIME = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };

// Where a link stands for the parent and the staff.
const statusOf = (doc, now = new Date()) => {
  if (doc.status === 'signed') return 'signed';
  if (doc.status === 'replaced') return 'replaced';
  if (doc.status === 'deleted') return 'deleted';
  return doc.expiresAt && new Date(doc.expiresAt) < now ? 'expired' : 'sent';
};

module.exports = {
  LINK_DAYS, FORMAT, PROGRAM_LABEL, CONSENT_ITEMS, LEGACY_CONSENT_ITEMS, consentItemsFor, RELATIONS, NOTE,
  newToken, validToken, newRef, componentsChosen, snapshotOf, applyEdits, cleanSign, imageType, MIME, statusOf,
};
