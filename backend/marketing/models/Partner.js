import mongoose from "mongoose";

export const PARTNER_STAGES = ["found", "contacted", "meeting", "agreed", "active", "referring"];

const partnerSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    type: String,
    city: String,
    stage: { type: String, enum: PARTNER_STAGES, default: "found" },
    referrals: { type: Number, default: 0 }, // from CRM source = partner name
    nextStep: String,
    nextDate: String,
    notes: String,
    stageLog: [{ _id: false, stage: String, at: Date }],
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

export default mongoose.model("Partner", partnerSchema);
