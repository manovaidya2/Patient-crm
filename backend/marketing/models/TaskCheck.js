import mongoose from "mongoose";

const taskCheckSchema = new mongoose.Schema(
  {
    template: { type: mongoose.Schema.Types.ObjectId, ref: "TaskTemplate", required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    role: String,
    periodKey: { type: String, required: true },
    date: String,
    doneAt: { type: Date, default: Date.now },
    proofType: String,
    proofValue: String,
    bySystem: { type: Boolean, default: false },
    verification: { type: String, enum: ["none", "pending", "pass", "fail"], default: "none" },
    verifyReason: String,
    verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    note: String,
  },
  { timestamps: true }
);
taskCheckSchema.index({ template: 1, user: 1, periodKey: 1 }, { unique: true });
taskCheckSchema.index({ user: 1, periodKey: 1 });
taskCheckSchema.index({ user: 1, date: 1, proofValue: 1 });
taskCheckSchema.index({ user: 1, bySystem: 1, doneAt: -1 });
taskCheckSchema.index({ verification: 1, doneAt: -1 });

export default mongoose.model("TaskCheck", taskCheckSchema);
