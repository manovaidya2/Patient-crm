import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import express from "express";
import jwt from "jsonwebtoken";
import CrmUser from "../src/models/User.js";
import User from "./models/User.js";
import RoleAccess from "./models/RoleAccess.js";
import authRoutes from "./routes/authRoutes.js";
import { ROLE_KEYS } from "./config/roles.js";
import { signToken } from "./utils/tokens.js";

test("embedded role switches preserve Super Admin identity and expiry and apply the selected permissions", async t => {
  const old = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "test-only-embedded-role";
  t.after(() => {
    if (old === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = old;
  });
  const admin = { _id: "crm1", role: "superadmin", isActive: true };
  const staff = { _id: "staff1", role: "social", isActive: true };
  t.mock.method(CrmUser, "findById", () => ({ select: () => ({ lean: async () => admin }) }));
  t.mock.method(User, "findById", async () => staff);
  t.mock.method(RoleAccess, "findOne", () => ({ lean: async () => null }));
  const app = express();
  app.use(express.json(), authRoutes);
  const server = app.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  let token = jwt.sign({ sub: admin._id, aud: "marketing-embedded" }, process.env.JWT_SECRET, { expiresIn: "5m" });
  const original = jwt.decode(token);
  const request = role => fetch("http://127.0.0.1:" + server.address().port + (role ? "/view-as" : "/me"), {
    method: role ? "POST" : "GET",
    headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    body: role ? JSON.stringify({ role }) : undefined,
  });
  assert.equal((await request("invalid")).status, 400);
  for (const role of [...ROLE_KEYS, "owner"]) {
    const { data } = await (await request(role)).json();
    token = data.token;
    const claims = jwt.verify(token, process.env.JWT_SECRET);
    assert.equal(claims.exp, original.exp);
    assert.equal(claims.iat, original.iat);
    assert.equal(claims.sub, admin._id);
    const session = (await (await request()).json()).data;
    assert.equal(session.user.role, role);
    assert.deepEqual(session.access, data.access);
    assert.equal(session.roles.length, ROLE_KEYS.length);
    if (role === "social") assert.equal(session.access.access, "n");
    if (role === "owner") assert.equal(session.access.access, "e");
  }
  assert.equal(admin.role, "superadmin");
  admin.isActive = false;
  assert.equal((await request("owner")).status, 401);
  token = signToken(staff);
  assert.equal((await request("owner")).status, 403);
});
