import test from "node:test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";
import net from "node:net";
import mongoose from "mongoose";

// Start a private single-node replica set. Never use the configured CRM database.
const binary = process.env.MONGOD_BINARY;
test(
  "Marketing reset and signed backup restore are scoped, atomic and reject stale data",
  { skip: !binary && "Set MONGOD_BINARY to a local mongod executable" },
  async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mv-backup-test-"));
    const free = net.createServer().listen(0, "127.0.0.1");
    await once(free, "listening");
    const port = free.address().port;
    free.close();
    const mongo = spawn(
      binary,
      [
        "--replSet",
        "rsTest",
        "--dbpath",
        dir,
        "--port",
        String(port),
        "--bind_ip",
        "127.0.0.1",
        "--wiredTigerCacheSizeGB",
        "0.25",
        "--logpath",
        path.join(dir, "log.txt"),
      ],
      { windowsHide: true },
    );

    try {
      const uri = "mongodb://127.0.0.1:" + port + "/backup_test";
      process.env.MARKETING_BACKUP_KEY = "local-throwaway-test-key";
      const client = new mongoose.mongo.MongoClient(uri + "?directConnection=true", { serverSelectionTimeoutMS: 8000 });
      await client.connect();
      await client
        .db("admin")
        .command({ replSetInitiate: { _id: "rsTest", members: [{ _id: 0, host: "127.0.0.1:" + port }] } });
      await client.close();
      await mongoose.connect(uri + "?replicaSet=rsTest", {
        autoIndex: false,
        autoCreate: false,
        serverSelectionTimeoutMS: 11000,
      });
      const { exportWorkspace, replaceWorkspace, clearSamples, sampleStatus } =
        await import("./services/marketingData.js");
      const { default: Daily } = await import("./models/DailyChannel.js");
      const { default: Setting } = await import("./models/Setting.js");
      const { default: Campaign } = await import("./models/Campaign.js");
      await Daily.create([
        { date: "2026-01-01", channel: "meta", sample: true },
        { date: "2026-01-01", channel: "google", sample: true },
        { date: "2026-01-02", channel: "meta", sample: false },
      ]);
      await Campaign.create({ name: "Sample", platform: "meta", extId: "demo-lead-hub-1" });
      await Setting.create([
        { key: "marketing", data: { targetQualPerDay: 130 } },
        { key: "unrelated", data: { x: 1 } },
      ]);

      const user = { name: "Owner", role: "owner", _id: new mongoose.Types.ObjectId() };
      const before = JSON.parse(JSON.stringify(await exportWorkspace()));
      assert.equal(before.records, 5);
      assert.deepEqual(await sampleStatus(), { days: 1, campaigns: 1, proposals: 0 });
      assert.equal((await clearSamples(user)).removed, 3);
      assert.equal(await Daily.countDocuments(), 1);
      await assert.rejects(
        () => replaceWorkspace(user, { action: "reset", confirm: "reset", revision: before.revision }),
        /changed/,
      );
      const current = await exportWorkspace();
      const reset = await replaceWorkspace(user, { action: "reset", confirm: "reset", revision: current.revision });
      assert.equal(reset.written, 252);
      assert.equal(await Daily.countDocuments(), 180);
      const after = await exportWorkspace();
      const restore = (backup) =>
        replaceWorkspace(user, { action: "import", confirm: "import", revision: after.revision, backup });
      await assert.rejects(() => restore({ ...before, records: 99 }), /modified/);
      await restore(before);
      assert.equal(await Daily.countDocuments(), 3);
      assert.equal(await Setting.countDocuments(), 2);
      assert.equal((await exportWorkspace()).revision, before.revision);
      await Daily.create({
        date: "2026-01-03",
        channel: "meta",
        sample: true,
        corrections: [{ field: "spend", from: 1, to: 2 }],
      });
      await clearSamples(user);
      assert.equal(await Daily.countDocuments(), 2);
      const revision = (await exportWorkspace()).revision;
      const original = Daily.collection.insertMany;
      Daily.collection.insertMany = async () => {
        throw Error("Test interruption");
      };
      try {
        await assert.rejects(
          () => replaceWorkspace(user, { action: "reset", confirm: "reset", revision }),
          /Test interruption/,
        );
      } finally {
        Daily.collection.insertMany = original;
      }
      assert.equal((await exportWorkspace()).revision, revision);
    } finally {
      await mongoose.disconnect();
      if (mongo.exitCode === null) {
        mongo.kill();
        await once(mongo, "close");
      }
      if (path.dirname(dir) === os.tmpdir() && path.basename(dir).startsWith("mv-backup-test-"))
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
    }
  },
);
