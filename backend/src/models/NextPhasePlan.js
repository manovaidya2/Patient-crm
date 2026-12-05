const mongoose = require('mongoose');

// "Ready for Next Phase" (asked 2026-12-05): a phase whose Care Schedule medicine runs out within 10 days (or whose
// sessions are all closed). The PCC calls the parents about the next phase, writes whether they are ready, and books the
// next phase's appointment straight into Reception's Appointment Management. One record per patient + phase, made at
// the first thing the PCC saves (utils/nextPhase.js, controllers/nextPhaseController.js).
const READINESS = ['ready', 'later', 'doctor_review', 'not_continuing'];
const OUTCOMES = ['connected', 'not_connected', 'busy', 'switched_off', 'wrong_number', 'callback'];

const nextPhasePlanSchema = new mongoose.Schema(
  {
    patient: { type: mongoose.Schema.Types.ObjectId, ref: 'Patient', required: true, index: true },
    patientName: { type: String, trim: true, default: '' },
    patientCode: { type: String, trim: true, default: '' },
    phase: { type: Number, required: true }, // the phase that is ending
    readiness: {
      type: new mongoose.Schema({
        status: { type: String, enum: READINESS, required: true },
        note: { type: String, trim: true, default: '' },
        at: { type: Date, default: Date.now },
        byName: { type: String, trim: true, default: '' },
      }, { _id: false }),
      default: undefined,
    },
    calls: {
      type: [new mongoose.Schema({
        calledAt: { type: Date, required: true },
        outcome: { type: String, enum: OUTCOMES, required: true },
        minutes: { type: Number, default: null },
        note: { type: String, trim: true, default: '' },
        at: { type: Date, default: Date.now },
        byName: { type: String, trim: true, default: '' },
      })],
      default: [],
    },
    // The next phase's appointment, made in Appointment Management (its live date / arrival are read from that entry).
    appointment: {
      type: new mongoose.Schema({
        entry: { type: mongoose.Schema.Types.ObjectId, ref: 'AppointmentManagementEntry', default: null },
        appointmentCode: { type: String, trim: true, default: '' },
        date: { type: String, trim: true, default: '' }, // YYYY-MM-DD
        time: { type: String, trim: true, default: '' }, // HH:MM
        mode: { type: String, trim: true, default: '' },
        note: { type: String, trim: true, default: '' },
        at: { type: Date, default: Date.now },
        byName: { type: String, trim: true, default: '' },
      }, { _id: false }),
      default: undefined,
    },
    log: { type: [new mongoose.Schema({ at: { type: Date, default: Date.now }, byName: String, text: String }, { _id: false })], default: [] },
  },
  { timestamps: true },
);
nextPhasePlanSchema.index({ patient: 1, phase: 1 }, { unique: true });

module.exports = mongoose.model('NextPhasePlan', nextPhasePlanSchema);
module.exports.READINESS = READINESS;
module.exports.OUTCOMES = OUTCOMES;
