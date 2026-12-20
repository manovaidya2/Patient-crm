import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { validateField, workspaceFields, writeField } from "./services/performanceWorkspace.js";

const Field = mongoose.model("PerformanceWorkspaceField");
const account = (role) => ({
  user: { _id: new mongoose.Types.ObjectId(), role },
  access: { perfos: "e", myday: "e", settings: "e" },
});
const owner = account("owner"),
  head = account("head"),
  staff = account("writer");
const id = String(staff.user._id);

test("workspace enforces personal, manager and Owner field boundaries", () => {
  const permissions = (req, kind, person, value) => () => validateField(req, kind, person, "current", value);
  assert.throws(permissions(staff, "rating", id, 98), { statusCode: 403 });
  assert.throws(permissions(head, "decision", id, {}), { statusCode: 403 });
  assert.throws(permissions(head, "pay", id, 100), { statusCode: 403 });
  assert.throws(permissions(head, "rules", "global", {}), { statusCode: 403 });
  assert.throws(permissions(owner, "numbers", id, { vals: {} }), { statusCode: 403 });
  assert.throws(permissions(staff, "numbers", id, { vals: { leads: -1 } }), { statusCode: 422 });
  assert.doesNotThrow(permissions(staff, "numbers", id, { vals: { leads: 8 } }));
  assert.doesNotThrow(permissions(head, "rating", id, 83));
  assert.doesNotThrow(permissions(owner, "pay", id, 8000));
  assert.throws(permissions({ ...owner, access: { settings: "v" } }, "roles", "global", []), { statusCode: 403 });
});

test("Head cannot load pay, frozen payouts or final decisions", async (t) => {
  t.mock.method(Field, "find", (q) => {
    assert.deepEqual(q.kind.$nin, ["pay", "lock", "decision"]);
    assert.ok(!q.person.$in.includes(String(owner.user._id)));
    return { select: () => ({ lean: () => [] }) };
  });
  await workspaceFields(head.user, [staff.user._id]);
});

test("closed periods and stale edits cannot overwrite newer values", async (t) => {
  const save = t.mock.method(Field, "findOneAndUpdate", async () => null);
  const body = { kind: "lock", key: "2026-12", person: String(owner.user._id), value: { rows: [] }, revision: 1 };
  await assert.rejects(writeField({ ...owner, body }), { statusCode: 409 });
  assert.equal(save.mock.callCount(), 0);
  await assert.rejects(writeField({ ...owner, body: { ...body, kind: "pay", person: id, value: 100 } }), {
    statusCode: 409,
  });
  assert.equal(save.mock.callCount(), 1);
});

test("recurring task approval must come from a different manager and keeps the requested date", async (t) => {
  const ext = { status: "requested", newDue: 300, reason: "Waiting for review" };
  const body = {
    kind: "charterTask",
    person: id,
    key: id + "|marketing_t1|2026-12-19",
    revision: 1,
    value: { due: 100, ext: { ...ext, status: "approved", newDue: 900 } },
  };
  t.mock.method(Field, "findById", () => ({ lean: () => ({ value: { ext } }) }));
  t.mock.method(Field, "findOneAndUpdate", async (q, update) => {
    assert.equal(update.$set.value.ext.newDue, 300);
    assert.equal(q.revision, 1);
    return { revision: 2 };
  });
  await assert.rejects(writeField({ ...staff, body }), { statusCode: 403 });
  assert.equal(await writeField({ ...head, body }), 2);
});
