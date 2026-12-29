// The child's photo on a Records Room entry. It is uploaded once, in Appointment Management (Reception details
// "Upload Child Image"); the Records Room only reads it from there by the entry's Patient ID / Appointment ID
// (user, 2026-12-29). Nothing is copied and nothing is saved on the Records Room entry.
const mongoose = require('mongoose');
const { RECEPTION_IDS, CHILD_IMAGE_ID, childImageColumnId } = require('./receptionFlow');
const { looseKey, looseSource } = require('./recordRoomMatch');

const UPLOAD_URL = /^\/uploads\/[a-zA-Z0-9/_\-.]+$/;
const COLUMN_CACHE_MS = 5 * 60 * 1000;
const mapValue = (map, id) => String((map?.get ? map.get(id) : map?.[id]) ?? '').trim();

// The appointment whose child image belongs to this Records Room entry (no database):
//  - the appointment typed in the entry's Appointment ID box, when that appointment has an image;
//  - else the newest appointment of the same Patient ID that has one. The Patient ID is typed by hand, so spaces,
//    dashes and capitals do not matter, and an ID typed into the Appointment ID box counts too.
const pickChildImage = (record, entries, columnId, patientCode = '') => {
  const appointmentKey = looseKey(record.appointmentId);
  const patientKeys = [record.patientId, record.appointmentId, patientCode].map(looseKey).filter((key) => key.length >= 3);
  const found = (entries || []).map((entry) => {
    const url = mapValue(entry.values, columnId);
    if (!UPLOAD_URL.test(url)) return null;
    const sameAppointment = appointmentKey.length >= 3 && looseKey(entry.appointmentCode) === appointmentKey;
    const samePatient = patientKeys.includes(looseKey(mapValue(entry.values, RECEPTION_IDS.patientId)));
    return sameAppointment || samePatient ? { entry, url, sameAppointment } : null;
  }).filter(Boolean);
  found.sort((a, b) => Number(b.sameAppointment) - Number(a.sameAppointment)
    || String(b.entry.appointmentDate || '').localeCompare(String(a.entry.appointmentDate || ''))
    || String(b.entry._id || '').localeCompare(String(a.entry._id || '')));
  const best = found[0];
  if (!best) return null;
  return {
    url: best.url,
    appointmentCode: best.entry.appointmentCode || '',
    appointmentDate: best.entry.appointmentDate || '',
    patientId: mapValue(best.entry.values, RECEPTION_IDS.patientId),
  };
};

// The child image column is looked up in the column settings, at most once in five minutes.
let columnCache = { id: '', at: 0 };
const childImageColumn = async () => {
  if (columnCache.id && Date.now() - columnCache.at < COLUMN_CACHE_MS) return columnCache.id;
  const columns = await require('../models/AppointmentManagementColumn').find({}).select('label type isActive').lean();
  // A switched-off column still holds the images uploaded while it was on.
  columnCache = { id: childImageColumnId(columns) || CHILD_IMAGE_ID, at: Date.now() };
  return columnCache.id;
};

// Map of Records Room entry id -> child image (only entries that have one). Never throws: the Records Room still
// opens without the photo.
const childImagesFor = async (records) => {
  const images = new Map();
  try {
    const list = (records || []).filter(Boolean);
    // No database connection (e.g. unit tests): nothing to look up, and never wait for one.
    if (!list.length || mongoose.connection.readyState !== 1) return images;
    const refs = [...new Set(list.map((record) => record.patient).filter(Boolean).map(String))];
    const [columnId, patients] = await Promise.all([
      childImageColumn(),
      // A linked patient is also found by their present Patient ID (the typed one may be an old spelling).
      refs.length ? require('../models/Patient').find({ _id: { $in: refs } }).select('patientCode').lean() : [],
    ]);
    const codeOf = new Map(patients.map((patient) => [String(patient._id), patient.patientCode || '']));
    const patientIdPath = `values.${RECEPTION_IDS.patientId}`;
    const imagePath = `values.${columnId}`;
    const clauses = [];
    const seen = new Set();
    const add = (field, value) => {
      const source = looseSource(value);
      if (!source || seen.has(`${field}:${source}`)) return;
      seen.add(`${field}:${source}`);
      clauses.push({ [field]: { $regex: source, $options: 'i' } });
    };
    list.forEach((record) => {
      [record.patientId, record.appointmentId, codeOf.get(String(record.patient || ''))].forEach((value) => add(patientIdPath, value));
      add('appointmentCode', record.appointmentId);
    });
    if (!clauses.length) return images;
    const entries = await require('../models/AppointmentManagementEntry')
      .find({ [imagePath]: { $regex: '^/uploads/' }, $or: clauses })
      .select(`appointmentCode appointmentDate ${patientIdPath} ${imagePath}`).lean();
    list.forEach((record) => {
      const image = pickChildImage(record, entries, columnId, codeOf.get(String(record.patient || '')));
      if (image) images.set(String(record._id), image);
    });
  } catch (error) {
    console.error('Child image could not be loaded for the Records Room:', error.message);
  }
  return images;
};

const childImageFor = async (record) => (await childImagesFor([record])).get(String(record?._id)) || null;

module.exports = { pickChildImage, childImagesFor, childImageFor };
