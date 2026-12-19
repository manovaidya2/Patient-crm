import mongoose from "mongoose";

const playbookRuleSchema = new mongoose.Schema(
  {
    platform: { type: String, default: "all" },
    formats: [String],
    step: { type: String, required: true },
    text: { type: String, required: true },
    required: { type: Boolean, default: false },
    status: { type: String, enum: ["approved", "pending", "rejected"], default: "approved" }, // new required rules need Head approval
    source: String,
    templateIndex: { type: Number, min: 0, immutable: true, unique: true, sparse: true },
    finding: { type: mongoose.Schema.Types.ObjectId, ref: "LibraryItem", immutable: true, unique: true, sparse: true },
    active: { type: Boolean, default: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

export default mongoose.model("PlaybookRule", playbookRuleSchema);
