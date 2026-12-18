// Formulation Master (Autism / ADHD & Child Development) and the Agewise Chit Book, as code.
// Quantities are the SIX-MONTH totals per age band; a supply part takes its fraction (1+5 -> 1/6 and 5/6, 2+4 -> 2/6 and
// 4/6), exactly as the master's packing table does. Doses and chit texts come from the Chit Book.
// Items marked `pending` carry a note the doctor still has to confirm (the documents disagree or leave it open).
const { AGE_BANDS, customLength } = require('./supplyPlans');
const { formulaAmount, lineTotal } = require('../utils/stockFormula');

// Age groups without a master: their sheet starts empty and is filled for the child (Medicine Department / doctor).
const CUSTOM_BANDS = ['0-3'];
const BANDS = Object.keys(AGE_BANDS).filter((b) => !CUSTOM_BANDS.includes(b)); // '3-4', '4-12', '12-70', '70+'
const PART_FRACTION = { '6M:full': 1, '1+5:first': 1 / 6, '1+5:rest': 5 / 6, '2+4:first': 2 / 6, '2+4:rest': 4 / 6 };
const PART_MONTHS = { '6M:full': 6, '1+5:first': 1, '1+5:rest': 5, '2+4:first': 2, '2+4:rest': 4 };

// Stock codes the medicines are drawn from (see models/StockItem.js and the sample stock seed).
const STOCK = {
  MEDHYA_GHRIT: 'MEDHYA-GHRIT', SHIVA_LEH: 'SHIVA-LEH', RA: 'RA-SW-PD-28', RY33: 'RY-33', RY19: 'RY-19',
  CH014: 'CH-SD-014', CH071: 'CH-SD-071', SIRUP: 'MEDHYA-SIRUP', NASYA: 'BUDDHI-GHRIT', OIL: 'MEDHYA-OIL', BOTTLE: 'BT-100',
};

// Per band: six-month quantity and unit of every packed item.
const SIX_MONTH = {
  '3-4':   { ghrit: [225, 'ml'], shivaLeh: [150, 'g'], honey: [450, 'ml'], ra: [15, 'tablet'], ry33: [45, 'tablet'], ry19: [45, 'tablet'], ch014: [6, 'spoon'], ch071: [6, 'spoon'], sirup: [225, 'ml'], nasya: null, oil: [300, 'ml'] },
  '4-12':  { ghrit: [450, 'ml'], shivaLeh: [90, 'spoon'], honey: [900, 'ml'], ra: [30, 'tablet'], ry33: [90, 'tablet'], ry19: [90, 'tablet'], ch014: [6, 'spoon'], ch071: [6, 'spoon'], sirup: [450, 'ml'], nasya: [360, 'drop'], oil: [500, 'ml'] },
  '12-70': { ghrit: [900, 'ml'], shivaLeh: [540, 'g'], honey: [1800, 'ml'], ra: [30, 'tablet'], ry33: [180, 'tablet'], ry19: [180, 'tablet'], ch014: [6, 'spoon'], ch071: [6, 'spoon'], sirup: [900, 'ml'], nasya: [720, 'drop'], oil: [500, 'ml'] },
  '70+':   { ghrit: [450, 'ml'], shivaLeh: [90, 'spoon'], honey: [900, 'ml'], ra: [30, 'tablet'], ry33: [90, 'tablet'], ry19: [90, 'tablet'], ch014: [6, 'spoon'], ch071: [6, 'spoon'], sirup: [450, 'ml'], nasya: [360, 'drop'], oil: [500, 'ml'] },
};
// Tablet weights from the master: RA-SW-PD-28 10 tablets = 3 g; RY-33 / RY-19 one tablet = 125 mg.
const TABLET_GRAMS = { ra: 0.3, ry33: 0.125, ry19: 0.125 };

// Dose on the chit / medicine paper, by band (Chit Book + Formulation Master).
const DOSE = {
  ghrit: { '3-4': '¼ चम्मच (1.25 ml)', '4-12': '½ चम्मच (2.5 ml)', '12-70': '1 चम्मच (5 ml)', '70+': '½ चम्मच (2.5 ml)' },
  shivaLeh: {
    '3-4': '3-3 चुटकी दवाई + ¼-¼ चम्मच शहद के साथ मिलाकर लीजिए।',
    '4-12': '¼-¼ चम्मच दवाई + ½-½ चम्मच शहद के साथ मिलाकर लीजिए।',
    '12-70': '½-½ चम्मच दवाई + 1-1 चम्मच शहद के साथ मिलाकर लीजिए।',
    '70+': '¼-¼ चम्मच दवाई + ½-½ चम्मच शहद के साथ मिलाकर लीजिए।',
  },
  mix: { '3-4': '1-2 चुटकी', '4-12': '1-2 चुटकी', '12-70': '2-3 चुटकी', '70+': '1-2 चुटकी' },
  sirup: { '3-4': '¼ चम्मच (1.25 ml)', '4-12': '½ चम्मच (2.5 ml)', '12-70': '1 चम्मच (5 ml)', '70+': '½ चम्मच (2.5 ml)' },
  nasya: { '4-12': 'दाएँ 1 + बाएँ 1 = 2 बूँद/दिन, एक बार', '12-70': 'दाएँ 2 + बाएँ 2 = 4 बूँद/दिन, एक बार', '70+': 'शाम: दायाँ 1 + बायाँ 1 = 2 बूँद/दिन' },
};
// Chit Book: how many शिवा-लेह chits (containers) and the days on each, by band and supply days.
const SHIVA_LEH_SPLIT = {
  '3-4': { 180: [180], 30: [30], 150: [75, 75], 60: [60], 120: [60, 60] },
  '4-12': { 180: [90, 90], 30: [30], 150: [75, 75], 60: [60], 120: [60, 60] },
  '12-70': { 180: [60, 60, 60], 30: [30], 150: [75, 75], 60: [60], 120: [60, 60] },
  '70+': { 180: [90, 90], 30: [30], 150: [75, 75], 60: [60], 120: [60, 60] },
};
const NOTE_WATER = 'नोट: पानी आवश्यकतानुसार दवाई निगलने के लिए पीएँ, पेट भरकर नहीं।';
const TREATMENT_PAPERS = ['Medicine Paper (दवा-निर्देश)', 'Diet Plan', 'ओंकार जप / आमीन / Amen', 'Marma Points', 'Parent Guidance'];

// Points the documents leave open; shown on the job so nobody packs by guesswork.
const PENDING_NOTES = {
  shivaLeh: 'शिवा-लेह: 12-70 वर्ष में मास्टर ⅓ चम्मच और चिट बुक ½ चम्मच कहती है; 4-12 और 70+ की ग्राम मात्रा "पुष्टि बाकी" है।',
  mix: 'दोपहर-रात: 12-70 वर्ष में चिट बुक 2-3 चुटकी और मास्टर 1-2 चुटकी कहता है।',
  nasya: 'नस्य: बूँद/ml और चुना हुआ तेल/घृत डॉक्टर की पुष्टि के बाद ही पैक करें; 4 वर्ष से कम में नहीं।',
};

const round = (value, digits = 4) => Math.round(value * 10 ** digits) / 10 ** digits;
const fail = (message) => { throw Object.assign(new Error(message), { statusCode: 400 }); };
const numberOf = (value, label) => {
  const n = Number(String(value ?? '').trim());
  if (!Number.isFinite(n) || n < 0) fail(`Enter a valid ${label}`);
  return round(n);
};
const scale = (pair, fraction) => (pair ? [round(pair[0] * fraction), pair[1]] : null);
const bottles = (ml) => Math.ceil(ml / 100);

// The editable part of the master, per age band: what the doctor can change on the Formulation Master page.
// The values above are the document values and stay the defaults; an edited band is stored in the FormulationMaster
// collection in this same shape (quantities as { qty, unit }).
const GHRIT_VARIANTS = Array.from({ length: 6 }, (_, n) => ({ key: `ghritNm${n}`, code: `GH-NM-${n}`, label: `मेध्य घृत (GH-NM-${n})`, units: ['ml'], optional: true, ghritVariant: true }));
const MASTER_ITEMS = [
  { key: 'ghrit', label: 'मेध्य घृत (Medhya Ghrit)', units: ['ml'], optional: true },
  ...GHRIT_VARIANTS,
  { key: 'shivaLeh', label: 'शिवा-लेह (Shiva-Leh)', units: ['g', 'spoon'] },
  { key: 'honey', label: 'शहद (honey, patient\'s own)', units: ['ml'] },
  { key: 'ra', label: 'RA-SW-PD-28 (noon-night mix)', units: ['tablet'] },
  { key: 'ry33', label: 'RY-33 (noon-night mix)', units: ['tablet'] },
  { key: 'ry19', label: 'RY-19 (noon-night mix)', units: ['tablet'] },
  { key: 'ch014', label: 'CH-SD-014 (noon-night mix)', units: ['spoon'] },
  { key: 'ch071', label: 'CH-SD-071 (noon-night mix)', units: ['spoon'] },
  { key: 'sirup', label: 'मेध्य सिरप (Medhya Syrup)', units: ['ml'] },
  { key: 'nasya', label: 'बुद्धिवर्धक घृत / नस्य (Nasya)', units: ['drop', 'ml'], optional: true },
  { key: 'oil', label: 'मेध्य Oil (Medhya Oil)', units: ['ml'] },
];
const MASTER_DOSES = [
  { key: 'ghrit', label: 'मेध्य घृत - dose (goes inside the morning chit text)' },
  { key: 'shivaLeh', label: 'शिवा-लेह - chit text' },
  { key: 'mix', label: 'दोपहर-रात - pinches (goes inside the chit text)' },
  { key: 'sirup', label: 'मेध्य सिरप - dose (goes inside the night chit text)' },
  { key: 'nasya', label: 'नस्य - chit text', optional: true },
];
const SPLIT_DAYS = [180, 30, 150, 60, 120];
const PENDING_KEYS = ['shivaLeh', 'mix', 'nasya'];
const toObj = (pair) => (pair ? { qty: pair[0], unit: pair[1] } : null);
function defaultMasterFor(ageBand) {
  if (!BANDS.includes(ageBand)) return null;
  return {
    ageBand, version: 0, source: 'document', updatedAt: null, updatedByName: '',
    quantities: { ...Object.fromEntries(Object.entries(SIX_MONTH[ageBand]).map(([k, pair]) => [k, toObj(pair)])), ...Object.fromEntries(GHRIT_VARIANTS.map((v) => [v.key, null])) },
    doses: Object.fromEntries(MASTER_DOSES.map((d) => [d.key, DOSE[d.key][ageBand] || ''])),
    shivaLehSplit: Object.fromEntries(SPLIT_DAYS.map((d) => [String(d), [...(SHIVA_LEH_SPLIT[ageBand][d] || [d])]])),
    tabletGrams: { ...TABLET_GRAMS },
    pendingNotes: { ...PENDING_NOTES },
  };
}
// Validates a master sent from the page; returns the clean editable fields (same shape as defaultMasterFor minus meta).
function normalizeMaster(input = {}, ageBand) {
  const base = defaultMasterFor(ageBand);
  if (!base) fail('Unknown age group');
  const quantities = {};
  for (const item of MASTER_ITEMS) {
    // A key left out keeps the document value; an empty box clears it (allowed only for optional items).
    const v = input.quantities?.[item.key] === undefined ? base.quantities[item.key] : input.quantities[item.key];
    if (v == null || v === '' || (typeof v === 'object' && (v.qty === '' || v.qty == null))) {
      if (!item.optional) fail(`Enter the six-month quantity of ${item.label}`);
      quantities[item.key] = null; continue;
    }
    const qty = numberOf(typeof v === 'object' ? v.qty : v, `${item.label} quantity`);
    if (item.ghritVariant && qty <= 0) fail(`Enter a positive quantity of ${item.label}`);
    const unit = String((typeof v === 'object' && v.unit) || base.quantities[item.key]?.unit || item.units[0]).trim();
    if (!item.units.includes(unit)) fail(`${item.label}: unit must be ${item.units.join(' or ')}`);
    quantities[item.key] = { qty, unit };
  }
  const doses = {};
  for (const d of MASTER_DOSES) {
    const text = String(input.doses?.[d.key] ?? base.doses[d.key] ?? '').trim().slice(0, 500);
    if (!text && !d.optional) fail(`Enter the dose text for ${d.label}`);
    doses[d.key] = text;
  }
  const shivaLehSplit = {};
  for (const days of SPLIT_DAYS) {
    const raw = input.shivaLehSplit?.[String(days)] ?? base.shivaLehSplit[String(days)];
    const parts = (Array.isArray(raw) ? raw : String(raw).split(/[,+]/)).map((x) => String(x).trim()).filter(Boolean).map((x) => { const n = Number(x); if (!Number.isInteger(n) || n <= 0) fail(`शिवा-लेह packs for ${days} days must be whole days`); return n; });
    if (!parts.length) fail(`Enter the शिवा-लेह packs for ${days} days`);
    const sum = parts.reduce((a, b) => a + b, 0);
    if (sum !== days) fail(`शिवा-लेह packs for ${days} days add up to ${sum}, not ${days}`);
    shivaLehSplit[String(days)] = parts;
  }
  const tabletGrams = {};
  for (const k of Object.keys(TABLET_GRAMS)) {
    const g = numberOf(input.tabletGrams?.[k] ?? base.tabletGrams[k], `${k.toUpperCase()} grams per tablet`);
    if (g <= 0) fail(`${k.toUpperCase()} grams per tablet must be above 0`);
    tabletGrams[k] = g;
  }
  const pendingNotes = Object.fromEntries(PENDING_KEYS.map((k) => [k, String(input.pendingNotes?.[k] ?? base.pendingNotes[k] ?? '').trim().slice(0, 500)]));
  return { quantities, doses, shivaLehSplit, tabletGrams, pendingNotes };
}

// One supply of medicine: every line with quantity, stock code, bottles, chits and dose, plus the papers that go with it.
// `master` is the (possibly doctor-edited) band master; without it the document values are used.
function formulationFor({ ageBand, plan, part }, master = null) {
  const key = `${plan}:${part}`;
  // A custom supply (months / days chosen in post counselling) starts from the band's master as a sample, scaled to its
  // days (six-month quantities x days / 180); the doctor corrects, adds or removes medicines at the formulation check.
  // Only an age group without a master (0-3 years) starts empty.
  const custom = customLength(plan);
  if (custom && !BANDS.includes(ageBand)) return customSheet({ ageBand, plan, part: 'full', months: custom.total / 30, days: custom.total });
  const fraction = custom ? custom.total / 180 : PART_FRACTION[key];
  if (CUSTOM_BANDS.includes(ageBand) && fraction) return customSheet({ ageBand, plan, part });
  if (!BANDS.includes(ageBand) || !fraction) return null;
  const m = master && master.ageBand === ageBand ? master : defaultMasterFor(ageBand);
  const pairOf = (v) => (v == null ? null : Array.isArray(v) ? v : [Number(v.qty), v.unit]);
  const six = Object.fromEntries(Object.entries(m.quantities).map(([k, v]) => [k, pairOf(v)]));
  const DOSE_OF = (k) => m.doses?.[k] || '';
  const TG = m.tabletGrams || TABLET_GRAMS;
  const PN = m.pendingNotes || PENDING_NOTES;
  const SPLIT = m.shivaLehSplit || {};
  const months = custom ? custom.total / 30 : PART_MONTHS[key];
  const days = custom ? custom.total : months * 30;
  const first = part !== 'rest';
  const q = Object.fromEntries(Object.entries(six).map(([k, pair]) => [k, scale(pair, fraction)]));
  const line = (n, itemKey, name, when, pair, extra = {}) => ({
    n, key: itemKey, name, when, qty: pair ? pair[0] : 0, unit: pair ? pair[1] : '', packed: Boolean(pair) && extra.packed !== false,
    days, containers: extra.containers || (pair ? [days] : []), ...extra,
  });
  const lines = [
    ...(() => {
      const selected = GHRIT_VARIANTS.filter((v) => q[v.key]);
      const choices = selected.length ? selected : q.ghrit ? [{ key: 'ghrit', label: 'मेध्य घृत', code: STOCK.MEDHYA_GHRIT }] : [];
      return choices.map((v, i) => line(i + 1, v.key, v.label, 'सुबह (खाली पेट)', q[v.key], { stockCode: v.code, bottles: bottles(q[v.key][0]), dose: `सुबह खाली पेट: ${DOSE_OF('ghrit')}, दिन में एक बार। ऊपर से हल्का गुनगुना पानी आवश्यकतानुसार पीजिए, पेट भरकर नहीं।`, chitNo: i + 1 }));
    })(),
    line(2, 'shivaLeh', 'शिवा-लेह', 'सुबह -- शाम', q.shivaLeh, { stockCode: STOCK.SHIVA_LEH, containers: SPLIT[String(days)] || [days], dose: DOSE_OF('shivaLeh'), chitNo: 2, honey: q.honey, pending: PN.shivaLeh || undefined }),
    line(3, 'mix', 'दोपहर-रात की दवाई', 'दोपहर -- रात', [round(q.ra[0] * TG.ra + q.ry33[0] * TG.ry33 + q.ry19[0] * TG.ry19), 'g'], {
      dose: `${DOSE_OF('mix')} दवाई + 3-4 घूँट गुनगुने पानी के साथ लीजिए।`, chitNo: 3, note: NOTE_WATER, pending: PN.mix || undefined,
      components: [
        { code: STOCK.RA, name: 'RA-SW-PD-28', qty: q.ra[0], unit: 'tablet', grams: round(q.ra[0] * TG.ra) },
        { code: STOCK.RY33, name: 'RY-33', qty: q.ry33[0], unit: 'tablet', grams: round(q.ry33[0] * TG.ry33) },
        { code: STOCK.RY19, name: 'RY-19', qty: q.ry19[0], unit: 'tablet', grams: round(q.ry19[0] * TG.ry19) },
        { code: STOCK.CH014, name: 'CH-SD-014', qty: q.ch014[0], unit: 'spoon', pinches: q.ch014[0] * 30 },
        { code: STOCK.CH071, name: 'CH-SD-071', qty: q.ch071[0], unit: 'spoon', pinches: q.ch071[0] * 30 },
      ],
    }),
    line(4, 'sirup', 'मेध्य सिरप', 'रात (सोते समय)', q.sirup, { stockCode: STOCK.SIRUP, bottles: bottles(q.sirup[0]), dose: `रात में सोते समय: ${DOSE_OF('sirup')} सिरप + उतना ही उबालकर ठंडा किया पानी मिलाएँ। दिन में एक बार।`, chitNo: 4 }),
    line(5, 'nasya', 'बुद्धिवर्धक घृत / चयनित नस्य', 'नाक में', q.nasya, q.nasya ? { stockCode: STOCK.NASYA, dose: DOSE_OF('nasya'), chitNo: 5, pending: PN.nasya || undefined } : { packed: false, note: '4 वर्ष से कम: नाक के अंदर ड्रॉप नहीं देना।', containers: [] }),
    line(6, 'abhyang', 'अभ्यंग Oil', 'मालिश', null, { packed: false, fromHome: true, firstOnly: true, note: 'सरसों, नारियल, तिल या औषधीय तेल हल्के हाथों से लगाएँ। तेल घर से लेना है; पैक में नहीं देना।', containers: [] }),
    line(7, 'oil', 'मेध्य Oil', 'प्रतिदिन सुबह', q.oil, { stockCode: STOCK.OIL, bottles: bottles(q.oil[0]), dose: 'प्रतिदिन सुबह मेध्य Oil से सिर की जड़ों की मालिश करें।', chitNo: 7 }),
  ].filter((l) => !(l.firstOnly && !first));
  // Each selected variant has its own line and chit; retain stable medicine keys.
  if (GHRIT_VARIANTS.some((v) => q[v.key])) lines.forEach((l, i) => { l.n = i + 1; if (l.chitNo) l.chitNo = i + 1; });
  return {
    ageBand, ageBandLabel: AGE_BANDS[ageBand], plan, part, months, days, first,
    title: custom ? `${days % 30 ? `${days} DAY` : `${days / 30} MONTH`} FORMULATION | CUSTOM SUPPLY` : `${plan === '6M' ? 'SIX MONTH' : `${months} MONTH`} FORMULATION${plan === '6M' ? '' : part === 'first' ? ' | PART 1' : ' | PART 2'}`,
    // A custom supply: the master is only the sample of this sheet.
    ...(custom ? { customSupply: true } : {}),
    lines,
    honey: q.honey ? { qty: q.honey[0], unit: q.honey[1], note: 'शहद औषधि से अलग है; मरीज स्वयं लेता है, क्लिनिक से पैक नहीं होगा।' } : null,
    papers: first ? TREATMENT_PAPERS : [],
    papersNote: first ? 'Treatment Papers केवल पहली आपूर्ति में।' : 'Treatment Papers पहली आपूर्ति में दिए जा चुके हैं; दोबारा नहीं देने हैं।',
    pending: lines.map((l) => l.pending).filter(Boolean),
    edited: false,
    // Which master built this sheet (version 0 = the document values).
    master: { version: m.version || 0, source: m.source || 'document', updatedAt: m.updatedAt || null, updatedByName: m.updatedByName || '' },
  };
}

// 0-3 years: the same sheet with no medicines yet; they are added for this child (applyOverrides "add" lines).
// A custom supply (months and days chosen in post counselling) is the same, for its own days.
function customSheet({ ageBand, plan, part, months = PART_MONTHS[`${plan}:${part}`], days = months * 30 }) {
  const first = part !== 'rest';
  const customPlan = Boolean(customLength(plan));
  return {
    ageBand, ageBandLabel: AGE_BANDS[ageBand] || '', plan, part, months, days, first,
    title: customPlan ? `${days % 30 ? `${days} DAY` : `${days / 30} MONTH`} FORMULATION | CUSTOM SUPPLY` : `${plan === '6M' ? 'SIX MONTH' : `${months} MONTH`} FORMULATION${plan === '6M' ? '' : part === 'first' ? ' | PART 1' : ' | PART 2'} | CUSTOM`,
    lines: [], honey: null,
    papers: first ? TREATMENT_PAPERS : [],
    papersNote: first ? 'Treatment Papers केवल पहली आपूर्ति में।' : 'Treatment Papers पहली आपूर्ति में दिए जा चुके हैं; दोबारा नहीं देने हैं।',
    pending: [], edited: false, custom: true,
    master: { version: 0, source: 'custom', updatedAt: null, updatedByName: '' },
  };
}

// A new (blank) sheet for any age group and supply: no medicines yet, every one is added for this patient.
function blankSheetFor({ ageBand, plan, part }) {
  const custom = customLength(plan);
  const sheet = custom ? customSheet({ ageBand, plan, part: 'full', months: custom.total / 30, days: custom.total }) : customSheet({ ageBand, plan, part });
  return { ...sheet, blank: true };
}
// An age group with no Formulation Master of its own (0-3 years) takes its development sheet from the nearest one.
const SAMPLE_BAND = { '0-3': '3-4' };
const sampleBandOf = (ageBand) => (BANDS.includes(ageBand) ? ageBand : SAMPLE_BAND[ageBand] || '');
// A development sheet: the ready sheet of the Formulation Master (of the nearest age group when it has none), to correct.
function templateSheetFor({ ageBand, plan, part }, master = null) {
  const band = sampleBandOf(ageBand);
  if (!band) return blankSheetFor({ ageBand, plan, part });
  const sheet = formulationFor({ ageBand: band, plan, part }, master);
  if (!sheet || band === ageBand) return sheet;
  return { ...sheet, ageBand, ageBandLabel: AGE_BANDS[ageBand] || '', sampleFrom: { ageBand: band, label: AGE_BANDS[band] } };
}

// What has to be drawn from stock for this supply (stock code -> quantity in the stock item's unit), bottles included.
function stockNeeds(formulation) {
  const needs = [];
  for (const l of formulation.lines) {
    if (!l.packed) continue;
    if (l.components) l.components.forEach((c) => needs.push({ code: c.code, name: c.name, qty: c.qty, unit: c.unit, for: l.name }));
    else if (l.stockCode) needs.push({ code: l.stockCode, name: l.name, qty: l.qty, unit: l.unit, for: l.name });
    // A medicine with a formula in Stocks: the medicine goes down and so does every component, as the sheet shows them.
    if (!l.components && l.stockCode) (l.formulaComponents || []).forEach((c) => { if (c.qty > 0) needs.push({ code: c.code, name: c.name, qty: c.qty, unit: c.unit, for: l.name, formulaOf: l.stockCode }); });
    (l.extraComponents || []).forEach((c) => needs.push({ code: c.code, name: c.name, qty: c.qty, unit: c.unit, for: l.name }));
    if (l.bottles) needs.push({ code: STOCK.BOTTLE, name: 'BT-100 bottle', qty: l.bottles, unit: 'piece', for: l.name });
  }
  // Same code used by several lines -> one row.
  const merged = new Map();
  for (const n of needs) {
    const prev = merged.get(n.code);
    if (prev) { prev.qty = round(prev.qty + n.qty); if (!prev.for.split(', ').includes(n.for)) prev.for = `${prev.for}, ${n.for}`; if (n.formulaOf && !prev.formulaOf) prev.formulaOf = n.formulaOf; } else merged.set(n.code, { ...n });
  }
  return [...merged.values()];
}

// The chits to print and confirm for this supply (Chit Book cards).
// The number of every medicine as the sheet shows it: removed medicines leave the sheet and the rest count 1, 2, 3 ...
// (ghrit medicines first), unless the doctor set a number by hand.
const isGhritLine = (l) => l.key === 'ghrit' || /^ghritNm\d$/.test(l.key || '') || Boolean(l.ghritVariantCode) || /^GH-NM-[0-5]$/.test(l.stockCode || '');
function sheetNumbers(formulation) {
  const shown = (formulation?.lines || []).filter((l) => !l.removed);
  const ordered = [...shown.filter(isGhritLine), ...shown.filter((l) => !isGhritLine(l))];
  return new Map(ordered.map((l, i) => [l.key, l.displayNumber ?? i + 1]));
}

function chitsFor(formulation, patientName = '') {
  const chits = [];
  const numbers = sheetNumbers(formulation);
  for (const l of formulation.lines) {
    if (!l.packed || !l.chitNo || l.removed) continue;
    l.containers.forEach((days, i) => chits.push({
      key: `${l.key}-${i + 1}`, itemKey: l.key, chitNo: numbers.get(l.key) ?? l.chitNo, n: i + 1, of: l.containers.length,
      name: l.name, when: l.when, dose: l.dose, days, note: l.note || '', patientName,
    }));
  }
  return chits;
}

// A corrected sheet: the doctor / department changes quantities, dose text, pack split or mix components for this
// patient. The master value is kept beside every change (`original`) so the correction stays visible.
const TABLET_GRAMS_BY_CODE = { [STOCK.RA]: TABLET_GRAMS.ra, [STOCK.RY33]: TABLET_GRAMS.ry33, [STOCK.RY19]: TABLET_GRAMS.ry19 };
const ADD_UNITS = ['g', 'ml', 'tablet', 'spoon', 'drop', 'piece'];
// An extra component is picked from Stocks, where a component can also be kept in these units.
const COMPONENT_ADD_UNITS = [...ADD_UNITS, 'kg', 'mg', 'litre', 'capsule', 'packet'];
// Preserve each selected instruction so reopening a prescription keeps its dropdown and quantities.
function doseValues(input) {
  if (input.doseEntries === undefined) {
    const dose = String(input.dose || '').trim();
    if (dose.length > 12000) fail('Dose text is too long');
    return { dose };
  }
  if (!Array.isArray(input.doseEntries) || !input.doseEntries.length || input.doseEntries.length > 20) fail('Select between 1 and 20 dose instructions');
  const doseEntries = input.doseEntries.map((entry) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) fail('Invalid dose instruction');
    const dose = String(entry.dose || '').trim();
    if ((!dose && input.doseEntries.length > 1) || dose.length > 500) fail('Complete every dose instruction (maximum 500 characters each)');
    const text = (key, max = 500) => String(entry[key] || '').trim().slice(0, max);
    const doseFieldLabels = Array.isArray(entry.doseFieldLabels) ? entry.doseFieldLabels.slice(0, 250).map((label) => String(label || '').trim().slice(0, 120)) : [];
    return { id: text('id', 80), dose, doseTemplate: text('doseTemplate', 80), dosePattern: text('dosePattern'), doseSpoons: text('doseSpoons', 40), doseWaterCups: text('doseWaterCups', 40), customDose: text('customDose'), doseFieldLabels, ...(entry.doseEdited === true ? { doseEdited: true } : {}), doseQuantities: Array.isArray(entry.doseQuantities) ? entry.doseQuantities.slice(0, 250).map((q) => String(q).trim().slice(0, 40)) : [] };
  });
  return { doseEntries, dose: doseEntries.map((entry) => entry.dose).filter(Boolean).join('\n') };
}
function normalizeExtraComponents(input, reference = []) {
  if (!Array.isArray(input) || input.length > 50) fail('Add up to 50 extra components per medicine');
  const codes = new Set();
  return input.map((item) => {
    if (!item || typeof item !== 'object') fail('Select a component from Stocks');
    const code = String(item.code || '').trim().toUpperCase();
    const name = String(item.name || '').trim();
    const unit = String(item.unit || '').trim();
    if (!code || code.length > 40 || !name || name.length > 120 || !COMPONENT_ADD_UNITS.includes(unit)) fail('Select a component from Stocks with a valid name and unit');
    if (codes.has(code)) fail(`Component ${code} is repeated; edit its quantity instead`);
    codes.add(code);
    const qty = numberOf(item.qty, `${name} quantity`);
    if (!(qty > 0)) fail(`Enter a positive quantity for ${name}`);
    const existing = reference.find((component) => component.code === code && component.unit === unit);
    const perTablet = unit === 'tablet' ? (existing?.qty && existing?.grams ? existing.grams / existing.qty : TABLET_GRAMS_BY_CODE[code]) : undefined;
    return { code, name, unit, qty, ...(perTablet ? { grams: round(qty * perTablet) } : unit === 'g' ? { grams: qty } : {}), ...([STOCK.CH014, STOCK.CH071].includes(code) && unit === 'spoon' ? { pinches: qty * 30 } : {}) };
  });
}

// Pack days as typed, any way ("15, 15", "15 15", "15+15", "4 chamaach"): the text is kept as typed (packsText, shown
// on the sheet) and the numbers in it are the days of each pack (one chit each). Not required: empty, or no number in
// it, is one pack for the whole supply.
const packsTextOf = (raw) => String(Array.isArray(raw) ? raw.join(', ') : raw ?? '').trim().slice(0, 120);
function packDaysOf(raw, wholeSupplyDays) {
  const parts = Array.isArray(raw) ? raw : (String(raw ?? '').match(/\d+(?:\.\d+)?/g) || []);
  const days = parts.map((d) => Math.round(Number(d))).filter((v) => Number.isFinite(v) && v > 0);
  return days.length ? days : [wholeSupplyDays];
}

// A medicine added for this patient only (not in the master): name, timing, quantity, dose and packs.
function addedLine(o, formulation, n, byName) {
  const variant = o.ghritVariantCode ? GHRIT_VARIANTS.find((v) => v.code === o.ghritVariantCode) : null;
  if (o.ghritVariantCode && !variant) fail('Unknown ghrit variant');
  const name = String(o.name || '').trim().slice(0, 120);
  if (!name) fail('Enter the name of the medicine to add');
  const unit = String(o.unit || '').trim();
  // A formulation or component from Stocks can also be in kg, mg, litre, capsule or packet (user, 2026-12-17).
  if (!COMPONENT_ADD_UNITS.includes(unit)) fail(`Select the unit of ${name}`);
  if (variant && unit !== 'ml') fail('Keep the selected ghrit variant ml unit');
  const qty = numberOf(o.qty, `${name} quantity`);
  if (!(qty > 0)) fail(`Enter the total quantity of ${name}`);
  const days = formulation.days;
  const containers = packDaysOf(o.containers, days);
  const packsText = packsTextOf(o.containers);
  const chitNo = Math.max(0, ...formulation.lines.map((l) => Number(l.chitNo) || 0)) + 1;
  const at = new Date().toISOString();
  return {
    n, key: `added-${Date.now().toString(36)}-${n}`, name, when: String(o.when || '').trim().slice(0, 80), qty, unit, packed: true, days,
    containers: containers.length ? containers : [days], ...(packsText ? { packsText } : {}), ...doseValues(o), chitNo,
    stockCode: String(o.stockCode || '').trim().toUpperCase().slice(0, 40) || undefined,
    ...(o.extraComponents !== undefined ? { extraComponents: normalizeExtraComponents(o.extraComponents) } : {}),
    // Components of the medicine's formula changed while adding it: put on the line when the formula is attached.
    ...(Array.isArray(o.formulaComponents) && o.formulaComponents.length ? { formulaEdits: o.formulaComponents.filter((c) => c && c.code && c.qty !== '' && c.qty != null).map((c) => ({ code: String(c.code).trim().toUpperCase().slice(0, 40), qty: numberOf(c.qty, `${String(c.code).trim()} quantity`) })) } : {}),
    ...(variant ? { ghritVariantCode: variant.code, bottles: bottles(qty) } : {}),
    added: { byName, at }, edited: { byName, at, changes: ['added for this patient'] },
  };
}

// A medicine whose name ends with a Stocks code in brackets ("मेध्य घृत (GH-NM-03)") draws from that item. Only medicines
// added for the patient and the ghrit choices follow their name (the master medicines keep their fixed items), and only
// to an item that is in Stocks. Returns the new lines and what changed; lines not changed are the same objects.
// The code is the last bracket of the name; the closing bracket may be missing ("मेध्य घृत (GH-NM-03").
const NAME_CODE = /\(\s*([A-Za-z0-9]+(?:-[A-Za-z0-9]+)+)\s*\)?\s*$/;
const codeInName = (name) => { const m = NAME_CODE.exec(String(name || '')); return m ? m[1].toUpperCase() : ''; };
function linkByName(lines = [], stockByCode = new Map()) {
  const changes = [];
  const next = lines.map((l) => {
    if (l.removed || l.components || !(l.added || l.ghritVariantCode || /^ghritNm\d$/.test(l.key || ''))) return l;
    const code = codeInName(l.name);
    const item = code ? stockByCode.get(code) : null;
    if (!item || item.code === l.stockCode || stockByCode.get(String(l.stockCode || '').toUpperCase()) === item) return l;
    changes.push(`${l.name}: ${l.stockCode || 'no item'} -> ${item.code}`);
    return { ...l, stockCode: item.code };
  });
  return { lines: next, changes };
}

// Packed sheet medicines that do not say which Stocks item they come from (a custom 0-3 years formulation, a
// medicine the doctor added without a stock code). The Medicine Department picks the item at preparation, or
// records that it was made without Stocks.
function unlinkedLines(formulation) {
  if (!formulation) return [];
  return (formulation.lines || [])
    .filter((l) => l.packed && !l.fromHome && !l.removed && !l.components && !l.stockCode)
    .map((l) => ({ key: l.key, name: l.name, qty: l.qty, unit: l.unit, when: l.when || '' }));
}

// A medicine added at serial number N goes to that place on the sheet: the medicine that was N becomes N + 1 and every
// one below it moves down one (numbers set by hand too). A number past the end puts it last.
function placeAt(lines, line, serial) {
  const before = sheetNumbers({ lines });
  const target = Math.min(serial, before.size + 1);
  const want = new Map([...before].map(([key, n]) => [key, n >= target ? n + 1 : n]));
  want.set(line.key, target);
  // In the list it goes just before the medicine that had that number (or the next one after it).
  const anchor = lines.filter((l) => !l.removed && before.get(l.key) >= target).sort((a, b) => before.get(a.key) - before.get(b.key))[0];
  const at = anchor ? lines.indexOf(anchor) : lines.length;
  const next = [...lines.slice(0, at), line, ...lines.slice(at)];
  // Where the sheet order alone (ghrit first, numbers set by hand) would not give these numbers, they are kept by hand.
  const got = sheetNumbers({ lines: next });
  return next.map((l) => (want.has(l.key) && got.get(l.key) !== want.get(l.key) ? { ...l, displayNumber: want.get(l.key) } : l));
}
const serialOf = (value) => {
  if (value === undefined || value === null || value === '') return null;
  const serial = Number(value);
  if (!Number.isSafeInteger(serial) || serial < 1 || serial > 9999) fail('Enter a serial number from 1 to 9999');
  return serial;
};

function applyOverrides(formulation, overrides = [], { byName = '' } = {}) {
  if (!formulation) fail('There is no formulation sheet to edit');
  const list = Array.isArray(overrides) ? overrides : [];
  const byKey = new Map(list.filter((o) => !o.add).map((o) => [o.key, o]));
  const kept = formulation.lines.filter((line) => {
    // A medicine added for this patient and removed again simply goes.
    const o = byKey.get(line.key);
    return !(line.added && o && (o.removed === true || o.removed === 'true'));
  });
  const lines = kept.map((line) => {
    const o = byKey.get(line.key);
    if (!o) return line;
    // Removed / restored for this patient (a master medicine stays on the sheet, struck through).
    if (o.removed !== undefined && !line.added) {
      const removed = o.removed === true || o.removed === 'true';
      if (removed !== Boolean(line.removed)) {
        const original = line.original || { name: line.name, qty: line.qty, unit: line.unit, dose: line.dose || '', containers: [...(line.containers || [])], components: line.components ? line.components.map((c) => ({ ...c })) : undefined, packed: line.packed };
        if (removed) return { ...line, original: { ...original, packed: original.packed ?? line.packed }, removed: true, packed: false, edited: { byName, at: new Date().toISOString(), changes: ['removed for this patient'] } };
        const { removed: _gone, ...rest } = line;
        return { ...rest, packed: line.original?.packed ?? true, edited: { byName, at: new Date().toISOString(), changes: ['restored'] } };
      }
      if (removed) return line;
    }
    const next = { ...line, original: line.original || { name: line.name, qty: line.qty, unit: line.unit, dose: line.dose || '', containers: [...(line.containers || [])], components: line.components ? line.components.map((c) => ({ ...c })) : undefined } };
    const changes = [];
    if (o.extraComponents !== undefined) {
      const extraComponents = normalizeExtraComponents(o.extraComponents, line.components);
      if (JSON.stringify(extraComponents) !== JSON.stringify(line.extraComponents || [])) { next.extraComponents = extraComponents; changes.push('extra components'); }
    }
    if (o.displayNumber !== undefined) {
      const displayNumber = Number(o.displayNumber);
      if (!Number.isSafeInteger(displayNumber) || displayNumber < 1 || displayNumber > 9999) fail('Enter a medicine number from 1 to 9999');
      if (displayNumber !== (line.displayNumber ?? line.n)) { next.displayNumber = displayNumber; changes.push('medicine number'); }
    }
    if (o.name !== undefined) {
      if (typeof o.name !== 'string' || !o.name.trim() || o.name.trim().length > 120) fail('Enter a medicine name of 1 to 120 characters');
      const name = o.name.trim();
      if (name !== line.name) {
        next.name = name;
        next.original = { ...next.original, name: next.original.name ?? line.name };
        changes.push('name');
      }
    }
    if (o.packed !== undefined && !line.fromHome) { const packed = o.packed === true || o.packed === 'true'; if (packed !== line.packed) { next.packed = packed; changes.push(packed ? 'packed' : 'not packed'); } }
    if (o.dose !== undefined || o.doseEntries !== undefined) {
      const values = doseValues(o);
      if (values.dose !== (line.dose || '') || (o.doseEntries !== undefined && JSON.stringify(values.doseEntries) !== JSON.stringify(line.doseEntries))) {
        Object.assign(next, values);
        if (o.doseEntries === undefined) delete next.doseEntries;
        changes.push('dose');
      }
    }
    // A medicine added for this patient can be linked to (or unlinked from) a Stocks item.
    if (o.stockCode !== undefined && line.added) {
      const code = String(o.stockCode || '').trim().toUpperCase().slice(0, 40);
      if (code !== (line.stockCode || '')) { next.stockCode = code || undefined; changes.push(code ? `stock item ${code}` : 'not from Stocks'); }
    }
    if (o.containers !== undefined) {
      const containers = packDaysOf(o.containers, line.days || formulation.days);
      const typed = packsTextOf(o.containers);
      // What the box showed before: the text typed last time, else the pack days.
      const shownBefore = line.packsText ?? (line.containers || []).join(', ');
      const daysChanged = containers.join('+') !== (line.containers || []).join('+');
      if (daysChanged) next.containers = containers;
      if (typed !== shownBefore) next.packsText = typed;
      if (daysChanged || typed !== shownBefore) changes.push('packs');
    }
    if (line.components) {
      if (Array.isArray(o.components)) {
        const byCode = new Map(o.components.map((c) => [c.code, c]));
        next.components = line.components.map((c) => {
          const edit = byCode.get(c.code);
          if (!edit) return c;
          if (edit.name !== undefined && (typeof edit.name !== 'string' || !edit.name.trim() || edit.name.trim().length > 120)) {
            fail('Enter a component name of 1 to 120 characters');
          }
          const name = edit.name === undefined ? c.name : edit.name.trim();
          const qty = edit.qty === undefined || edit.qty === '' ? c.qty : numberOf(edit.qty, `${name} quantity`);
          if (name !== c.name) changes.push(`component name: ${c.name} → ${name}`);
          if (qty === c.qty) return name === c.name ? c : { ...c, name };
          changes.push(name);
          const perTablet = c.qty && c.grams ? c.grams / c.qty : TABLET_GRAMS_BY_CODE[c.code];
          return { ...c, name, qty, grams: perTablet ? round(qty * perTablet) : c.grams, pinches: c.pinches !== undefined ? qty * 30 : undefined };
        });
      }
      if (o.extraComponents !== undefined || next.components.some((component, index) => component.qty !== line.components[index].qty)) {
        next.qty = round([...next.components, ...(next.extraComponents || [])].reduce((sum, c) => sum + (c.grams || 0), 0));
      }
    } else if (line.formula && line.formulaComponents) {
      // A medicine with a formula in Stocks. `qty` here is the quantity the formula is applied to; the components follow
      // it, except the ones changed by hand for this patient (an empty box puts that one back on the formula). The
      // medicine's total is that quantity plus what was added to the components of its own kind of unit (ml to ml, g to g).
      const base = o.qty !== undefined && o.qty !== '' ? numberOf(o.qty, `${line.name} quantity`) : Number(line.baseQty ?? line.qty);
      if (base !== Number(line.baseQty ?? line.qty)) changes.push('quantity');
      const edits = new Map((Array.isArray(o.formulaComponents) ? o.formulaComponents : []).map((c) => [String(c?.code || '').toUpperCase(), c]));
      next.baseQty = base;
      next.formulaComponents = line.formulaComponents.map((c) => {
        const formulaQty = formulaAmount({ ...line, baseQty: base }, c);
        const edit = edits.get(c.code);
        let qty = c.changed ? Number(c.qty) : formulaQty;
        if (edit && edit.qty !== undefined) qty = edit.qty === '' || edit.qty === null ? formulaQty : numberOf(edit.qty, `${c.name} quantity`);
        if (edit && qty !== Number(c.qty)) changes.push(c.name);
        const { changed: _was, ...rest } = c;
        return { ...rest, base: formulaQty, qty, ...(qty !== formulaQty ? { changed: true } : {}) };
      });
      const total = lineTotal(next);
      if (total !== line.qty) { next.qty = total; if (line.bottles !== undefined) { next.bottles = bottles(total); delete next.bottlesBy; } }
    } else if (o.qty !== undefined && o.qty !== '' && line.unit) {
      const qty = numberOf(o.qty, `${line.name} quantity`);
      if (qty !== line.qty) { next.qty = qty; changes.push('quantity'); if (line.bottles !== undefined) { next.bottles = bottles(qty); delete next.bottlesBy; } }
    }
    if (!changes.length) return line;
    next.edited = { byName, at: new Date().toISOString(), changes };
    return next;
  });
  // Added medicines go last, or at the serial number given (the ones from there move down one).
  let sheet = lines;
  list.filter((o) => o.add).forEach((o) => {
    const serial = serialOf(o.serialNumber);
    const line = addedLine(o, { ...formulation, lines: sheet }, sheet.length + 1, byName);
    sheet = serial ? placeAt(sheet, line, serial) : [...sheet, line];
  });
  return { ...formulation, lines: sheet, edited: sheet.some((l) => l.edited), pending: sheet.map((l) => l.pending).filter(Boolean) };
}

module.exports = { packDaysOf, packsTextOf, codeInName, linkByName, applyOverrides, formulationFor, blankSheetFor, templateSheetFor, sampleBandOf, stockNeeds, unlinkedLines, chitsFor, sheetNumbers, defaultMasterFor, normalizeMaster, BANDS, CUSTOM_BANDS, MASTER_ITEMS, MASTER_DOSES, SPLIT_DAYS, PENDING_KEYS, SIX_MONTH, STOCK, TREATMENT_PAPERS, SHIVA_LEH_SPLIT, PART_FRACTION, NOTE_WATER };
