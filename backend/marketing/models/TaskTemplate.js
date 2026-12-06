import mongoose from "mongoose";
import { ROLE_KEYS } from "../config/roles.js";

// One table for platform checklist tasks, recurring role tasks and Performance OS tasks (R.1 decision).
const taskTemplateSchema = new mongoose.Schema(
  {
    text: { type: String, required: true, trim: true },
    frequency: { type: String, enum: ["d", "w", "m"], required: true },
    ownerRole: { type: String, enum: ROLE_KEYS, required: true, index: true },
    source: { type: String, enum: ["platform", "recurring", "performance"], default: "recurring" },
    platform: String,
    group: { type: String, default: "Recurring task" },
    proof: { type: String, enum: ["tick", "number", "link", "note", "keywords"], default: "tick" },
    autoRule: { type: String, default: null },
    active: { type: Boolean, default: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

export default mongoose.model("TaskTemplate", taskTemplateSchema);
