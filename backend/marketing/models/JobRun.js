import mongoose from "mongoose";

// Ingestion / scheduled job log (spec §5): start, end, rows read, rows written, errors.
const jobRunSchema = new mongoose.Schema({
  job: { type: String, required: true, index: true },
  startedAt: { type: Date, default: Date.now },
  endedAt: Date,
  status: { type: String, enum: ["running", "ok", "failed", "skipped"], default: "running" },
  rowsRead: { type: Number, default: 0 },
  rowsWritten: { type: Number, default: 0 },
  errorText: String,
  note: String,
});

export default mongoose.model("JobRun", jobRunSchema);
