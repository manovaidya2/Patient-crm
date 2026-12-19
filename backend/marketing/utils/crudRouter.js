import express from "express";
import { requirePage } from "../middleware/access.js";
import { audit } from "../services/auditService.js";
import { assertNoClaims } from "../services/claimScanner.js";
import { asyncHandler } from "./asyncHandler.js";

const STRIP = ["_id", "createdAt", "updatedAt", "__v", "createdBy"];
const clean = (body, allow) => {
  const out = {};
  for (const [k, v] of Object.entries(body || {})) {
    if (STRIP.includes(k)) continue;
    if (allow && !allow.includes(k)) continue;
    out[k] = v;
  }
  return out;
};

// Audited CRUD for simple tables. Every create, edit and delete writes an audit row.
export const crudRouter = (Model, opts) => {
  const { page, editPage = page, entity, viewLevel = "v", editLevel = "e", claimFields = [], filter = () => ({}), sort = "-createdAt", allow, beforeSave, populate } = opts;
  const router = express.Router();
  const scan = async (body) => claimFields.length && (await assertNoClaims(claimFields.map((f) => body[f])));

  router.get(
    "/",
    requirePage(page, viewLevel),
    asyncHandler(async (req, res) => {
      const q = { ...filter(req) };
      for (const [k, v] of Object.entries(req.query)) if (!["limit", "sort", "search"].includes(k) && typeof v === "string" && v !== "" && /^[\w.]+$/.test(k)) q[k] = v;
      if (req.query.search && opts.searchField) q[opts.searchField] = new RegExp(String(req.query.search).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      const items = await Model.find(q).populate(populate || []).sort(typeof req.query.sort === "string" ? req.query.sort : sort).limit(Math.min(Number(req.query.limit) || 500, 2000));
      res.json({ success: true, data: { items } });
    })
  );

  router.post(
    "/",
    requirePage(editPage, editLevel),
    asyncHandler(async (req, res) => {
      const body = { ...filter(req), ...clean(req.body, allow), createdBy: req.user._id };
      await scan(body);
      if (beforeSave) await beforeSave(req, body, null);
      const item = await Model.create(body);
      await audit(req, "create", entity, { after: item });
      res.status(201).json({ success: true, data: { item } });
    })
  );

  router.patch(
    "/:id",
    requirePage(editPage, editLevel),
    asyncHandler(async (req, res) => {
      const item = await Model.findById(req.params.id);
      if (!item) return res.status(404).json({ success: false, message: "Record not found." });
      const before = item.toObject();
      const body = clean(req.body, allow);
      await scan({ ...before, ...body });
      if (beforeSave) await beforeSave(req, body, item);
      item.set(body);
      await item.save();
      await audit(req, "edit", entity, { before, after: item });
      res.json({ success: true, data: { item } });
    })
  );

  router.delete(
    "/:id",
    requirePage(editPage, editLevel),
    asyncHandler(async (req, res) => {
      if (opts.canDelete && !opts.canDelete(req)) return res.status(403).json({ success: false, message: "You cannot delete this record." });
      const item = await Model.findByIdAndDelete(req.params.id);
      if (!item) return res.status(404).json({ success: false, message: "Record not found." });
      await audit(req, "delete", entity, { before: item });
      res.json({ success: true, message: "Deleted." });
    })
  );

  return router;
};
