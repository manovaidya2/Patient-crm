import express from "express";
import { requirePage, ownerOnly } from "../middleware/access.js";
import { asyncHandler as h } from "../utils/asyncHandler.js";
import { audit } from "../services/auditService.js";
import { clearSamples, exportWorkspace, replaceWorkspace, sampleStatus } from "../services/marketingData.js";
const router = express.Router();
router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});
router.get(
  "/status",
  requirePage("settings"),
  h(async (req, res) => res.json({ success: true, data: await sampleStatus() })),
);
router.use(requirePage("settings", "e"), ownerOnly);
router.get(
  "/export",
  h(async (req, res) => {
    const data = await exportWorkspace();
    await audit(req, "export", "marketing_data", { label: data.records + " records exported" });
    res.json({ success: true, data });
  }),
);
router.post(
  "/clear-sample",
  h(async (req, res) => {
    if (req.body?.confirm !== "clear-sample")
      return res.status(400).json({ success: false, message: "Confirm sample removal first." });
    res.json({ success: true, data: await clearSamples(req.user) });
  }),
);
// Parse large restores only after authentication and owner authorization.
router.post(
  "/replace",
  express.json({ type: "application/vnd.manovaidya.backup+json", limit: "45mb" }),
  h(async (req, res) => {
    res.json({ success: true, data: await replaceWorkspace(req.user, req.body || {}) });
  }),
);
export default router;
