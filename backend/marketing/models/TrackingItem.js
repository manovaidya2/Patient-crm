import mongoose from "mongoose";

const trackingItemSchema = new mongoose.Schema(
  {
    text: { type: String, required: true },
    why: String,
    inProgress: { type: Boolean, default: false },
    done: { type: Boolean, default: false },
    order: Number,
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

export default mongoose.model("TrackingItem", trackingItemSchema);
