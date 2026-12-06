import mongoose from "mongoose";

const testimonialSchema = new mongoose.Schema(
  {
    who: { type: String, required: true, trim: true }, // first name only in public
    type: { type: String, default: "Quote" },
    condition: String,
    quote: String,
    source: String,
    consent: { type: String, enum: ["Yes", "No", "Verify"], default: "Verify" },
    consentBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    consentAt: Date,
    funnel: String,
    lastUsed: String,
    uses: { type: Number, default: 0 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

export default mongoose.model("Testimonial", testimonialSchema);
