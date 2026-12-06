import mongoose from "mongoose";

// Manual KPI entries (only for KPIs whose source key is "manual").
const kpiLogSchema = new mongoose.Schema(
  {
    role: { type: String, required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    kpi: { type: String, required: true },
    periodStart: { type: String, required: true },
    value: { type: Number, required: true },
    note: String,
    enteredBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);
kpiLogSchema.index({ role: 1, user: 1, kpi: 1, periodStart: 1 }, { unique: true });

export default mongoose.model("KpiLog", kpiLogSchema);
