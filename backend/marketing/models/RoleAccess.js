import mongoose from "mongoose";

// One row per role: page key -> level (n, v, e, a). Owner edits it in Roles & Access.
const roleAccessSchema = new mongoose.Schema(
  {
    role: { type: String, required: true, unique: true },
    pages: { type: Map, of: String, default: {} },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

export default mongoose.model("RoleAccess", roleAccessSchema);
