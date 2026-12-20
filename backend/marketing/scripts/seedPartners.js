import "../config/loadEnv.js";
import mongoose from "mongoose";
import Partner from "../models/Partner.js";
import Event from "../models/Event.js";
import { addDays, todayIST } from "../utils/dates.js";

const partners = [
  [
    "Pediatricians near Sector 27, Noida (list 20)",
    "Pediatrician",
    "Noida",
    "Build the list; prepare a one-page referral kit",
  ],
  ["Speech and occupational therapists (list 15)", "Therapist", "Noida", "Build the list; offer joint parent sessions"],
  ["Special schools and preschools (list 10)", "School", "Noida", "Teacher talk on early signs"],
  ["Parent support groups (WhatsApp and Facebook)", "Community", "NCR", "Join 5 groups and answer questions"],
  ["Gynecologists for postpartum support (list 10)", "Doctor", "Noida", "Prepare women-health referral kit"],
  ["Corporate wellness: HR heads for adult stress talks", "Corporate", "NCR", "Design a 45-minute talk"],
];
const events = [
  ["Parent workshop: Understanding Autism and ADHD", "Seminar", "Noida", 30, 80],
  ["Webinar: Early signs every parent should know", "Webinar", "Online", 21, 150],
];
if (process.env.NODE_ENV !== "development") throw Error("Use the development database for sample records.");
try {
  await mongoose.connect(process.env.MONGO_URI, {
    autoCreate: false,
    autoIndex: false,
    serverSelectionTimeoutMS: 7000,
  });
  const today = todayIST();
  async function seed(Model, rows) {
    let added = 0;
    for (const data of rows) {
      const row = new Model(data);
      await row.validate();
      const result = await Model.updateOne(
        { name: row.name },
        { $setOnInsert: { ...row.toObject(), createdAt: new Date(), updatedAt: new Date() } },
        { upsert: true, timestamps: false },
      );
      added += result.upsertedCount;
    }
    console.log(Model.modelName, added, "added");
  }
  await seed(
    Partner,
    partners.map(([name, type, city, nextStep]) => ({ name, type, city, nextStep, stage: "found" })),
  );
  await seed(
    Event,
    events.map(([name, type, city, days, goal]) => ({
      name,
      type,
      city,
      date: addDays(today, days),
      goal,
      status: "Idea",
    })),
  );
} finally {
  await mongoose.disconnect();
}
