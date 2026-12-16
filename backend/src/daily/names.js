// A patient in words: "Arika (A-3324)". A record must never show only "Patient", so a missing name says what is missing.
const patientLabel = (p) => `${String(p?.patientName || '').trim() || 'Name not entered'}${p?.patientCode ? ` (${p.patientCode})` : ''}`;
// The same for a linked patient that may have been deleted since.
const asPatient = (p) => (p ? patientLabel(p) : 'Patient record deleted');

module.exports = { patientLabel, asPatient };
