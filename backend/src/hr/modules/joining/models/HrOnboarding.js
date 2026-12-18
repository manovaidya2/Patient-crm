const mongoose = require('mongoose');

// One joiner's onboarding checklist ticks (item keys from the library).
const hrOnboardingSchema = new mongoose.Schema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'HrEmployee', required: true, unique: true },
    done: [{ _id: false, key: { type: String, required: true }, at: { type: Date, default: Date.now }, byName: { type: String, trim: true, default: '' } }],
  },
  { timestamps: true, collection: 'hr_onboarding' }
);

module.exports = mongoose.models.HrOnboarding || mongoose.model('HrOnboarding', hrOnboardingSchema);
