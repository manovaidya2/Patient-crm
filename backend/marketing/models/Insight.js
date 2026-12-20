import mongoose from "mongoose";
import { ROLE_KEYS } from "../config/roles.js";
import { todayIST } from "../utils/dates.js";

export const decisions = ["Add", "Update", "Stop or delete", "Test", "Keep"];
const date = (s) =>
  /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
const text = { type: String, trim: true, maxlength: 4000, default: "" };
const schema = new mongoose.Schema(
  {
    ins: { ...text, required: true },
    ev: text,
    pl: text,
    act: text,
    out: text,
    dt: { type: String, enum: decisions, default: "Test", required: true },
    ow: { type: String, enum: ROLE_KEYS, default: "head", required: true },
    due: { type: String, default: "", validate: (v) => v === "" || date(v) },
    st: { type: String, enum: ["Planned", "Done", "Dropped"], default: "Planned", required: true },
    d: { type: String, default: () => todayIST(), required: true, validate: date },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true },
);
schema.index({ d: -1, createdAt: -1 });
export default mongoose.model("MarketingInsight", schema);
