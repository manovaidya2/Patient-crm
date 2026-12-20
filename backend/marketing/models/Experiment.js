import mongoose from "mongoose";

const experimentSchema = new mongoose.Schema(
  {
    title: { type: String, required: true },
    hypothesis: { type: String, required: true },
    platform: String,
    metric: String,
    start: String,
    end: String,
    outcome: { type: String, enum: ["", "Analysed", "Adopted", "Dropped"], default: "" },
    status: { type: String, enum: ["Planned", "Running", "Concluded"], default: "Planned" },
    result: String,
    decidedAt: Date,
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

export default mongoose.model("Experiment", experimentSchema);
