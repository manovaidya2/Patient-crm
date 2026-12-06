import mongoose from "mongoose";

const eodReportSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    role: String,
    date: { type: String, required: true },
    done: { type: String, required: true },
    blockers: { type: String, default: "" },
    plan: { type: String, required: true },
    submittedAt: { type: Date, default: Date.now },
    late: Boolean,
  },
  { timestamps: true }
);
eodReportSchema.index({ user: 1, date: 1 }, { unique: true });

export default mongoose.model("EodReport", eodReportSchema);
