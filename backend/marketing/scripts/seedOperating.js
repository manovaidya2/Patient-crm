import "../config/loadEnv.js";
import mongoose from "mongoose";
import { records } from "../models/Publishing.js";

import { operatingSamples as rows } from "../config/operatingSamples.js";
if (process.env.NODE_ENV !== "development") throw Error("Use the development database for sample records.");
try {
  await mongoose.connect(process.env.MONGO_URI, {
    autoIndex: false,
    autoCreate: false,
    serverSelectionTimeoutMS: 7000,
  });
  const batches = Object.entries(rows).map(([kind, list]) => {
    const Model = records[kind];
    return [
      Model,
      list.map((v, i) => {
        const seedKey = "os-" + kind + "-" + i;
        const doc = new Model({ ...v, seedKey, createdAt: new Date(Date.now() + i), updatedAt: new Date() });
        const error = doc.validateSync();
        if (error) throw error;
        return { updateOne: { filter: { seedKey }, update: { $setOnInsert: doc.toObject() }, upsert: true } };
      }),
    ];
  });
  for (const [model, ops] of batches)
    console.log(model.modelName, (await model.collection.bulkWrite(ops)).upsertedCount, "added");
} finally {
  await mongoose.disconnect();
}
