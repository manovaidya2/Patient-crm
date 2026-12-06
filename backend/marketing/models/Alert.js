import mongoose from "mongoose";

const alertSchema = new mongoose.Schema({
  key: { type: String, unique: true, sparse: true },
  type: { type: String, required: true },
  severity: { type: String, enum: ["info", "warn", "bad"], default: "warn" },
  targetRole: String,
  targetUser: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  text: { type: String, required: true },
  link: String,
  createdAt: { type: Date, default: Date.now },
  acknowledgedAt: Date,
  acknowledgedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
});

export default mongoose.model("Alert", alertSchema);
