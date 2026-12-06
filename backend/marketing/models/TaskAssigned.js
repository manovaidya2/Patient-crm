import mongoose from "mongoose";

const taskAssignedSchema = new mongoose.Schema(
  {
    text: { type: String, required: true, trim: true },
    ownerRole: String,
    ownerUser: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    dueDate: { type: String, required: true },
    priority: { type: String, enum: ["normal", "high"], default: "normal" },
    done: { type: Boolean, default: false },
    doneAt: Date,
    link: String,
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

export default mongoose.model("TaskAssigned", taskAssignedSchema);
