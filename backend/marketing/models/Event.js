import mongoose from "mongoose";

const eventSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    city: String,
    type: String,
    date: String,
    goal: String,
    budget: { type: Number, default: 0 },
    budgetApproved: { by: { type: mongoose.Schema.Types.ObjectId, ref: "User" }, at: Date },
    registrations: { type: Number, default: 0 },
    attended: { type: Number, default: 0 },
    appointments: { type: Number, default: 0 },
    patients: { type: Number, default: 0 },
    cost: { type: Number, default: 0 },
    status: { type: String, enum: ["Idea", "Planned", "Approved", "Promoting", "Done", "Cancelled"], default: "Planned" },
    checklist: { type: Map, of: Boolean, default: {} },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

export default mongoose.model("Event", eventSchema);
