import "../config/loadEnv.js";
import mongoose from "mongoose";
import { ROLE_KEYS } from "../config/roles.js";

// Copy legacy Marketing accounts out of the shared users collection without
// changing their IDs or password hashes. Safe to run again after deployment.
async function run() {
  await mongoose.connect(process.env.MONGO_URI);
  try {
    const source = mongoose.connection.db.collection("users");
    const target = mongoose.connection.db.collection("marketing_users");
    const users = await source.find({ role: { $in: ROLE_KEYS } }).toArray();
    let copied = 0;
    for (const user of users) {
      const result = await target.updateOne(
        { _id: user._id },
        { $setOnInsert: user },
        { upsert: true },
      );
      copied += result.upsertedCount;
    }
    console.log(`Marketing users copied: ${copied}; already present: ${users.length - copied}`);
  } finally {
    await mongoose.disconnect();
  }
}

run().catch((error) => {
  console.error("Marketing user migration failed:", error.message);
  process.exitCode = 1;
});
