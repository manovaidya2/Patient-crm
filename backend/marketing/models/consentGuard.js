import Testimonial from "./Testimonial.js";

// Data-layer rule (spec §11): a testimonial whose consent is not "Yes" can never be attached.
export const consentGuard = (schema) => {
  schema.pre("save", async function check(next) {
    if (!this.isModified("testimonials") || !this.testimonials?.length) return next();
    const bad = await Testimonial.countDocuments({ _id: { $in: this.testimonials }, consent: { $ne: "Yes" } });
    if (bad) {
      const err = new Error("A testimonial without verified consent cannot be attached.");
      err.statusCode = 422;
      return next(err);
    }
    next();
  });
};
