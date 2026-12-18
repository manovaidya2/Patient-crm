const mongoose = require('mongoose');

// One person's row in the skills matrix: a rating 1 (new) to 5 (expert) per skill.
const hrSkillRatingSchema = new mongoose.Schema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'HrEmployee', required: true, unique: true },
    ratings: [{ _id: false, skill: { type: String, trim: true, required: true }, rating: { type: Number, min: 1, max: 5, required: true } }],
    updatedByName: { type: String, trim: true, default: '' },
  },
  { timestamps: true, collection: 'hr_skill_ratings' }
);

module.exports = mongoose.models.HrSkillRating || mongoose.model('HrSkillRating', hrSkillRatingSchema);
