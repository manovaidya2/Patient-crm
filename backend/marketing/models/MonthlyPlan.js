import mongoose from "mongoose";

// Monthly plan + slot template (spec §7.1).
const monthlyPlanSchema = new mongoose.Schema(
  {
    month: { type: String, required: true, unique: true },
    theme: String,
    focus: String,
    goals: String,
    campaigns: String,
    specialDays: String,
    slotTemplate: [
      {
        platform: String,
        format: String,
        productionType: String,
        weekdays: [Number], // 0 Sunday ... 6 Saturday
        doctorReview: Boolean,
      },
    ],
    status: { type: String, enum: ["Draft", "Slots created", "Approved"], default: "Draft" },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    approvedAt: Date,
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

export default mongoose.model("MonthlyPlan", monthlyPlanSchema);
