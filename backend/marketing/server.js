import cors from "cors";
import "./config/loadEnv.js";
import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import mongoose from "mongoose";
import { fileURLToPath } from "node:url";
import connectDB from "./index.js";
import { loadAccess } from "./middleware/access.js";
import { protect } from "./middleware/auth.js";
import adminRoutes from "./routes/adminRoutes.js";
import { initializeTracking } from "./services/trackingService.js";
import adRoutes from "./routes/adRoutes.js";
import authRoutes from "./routes/authRoutes.js";
import contentRoutes from "./routes/contentRoutes.js";
import leadRoutes from "./routes/leadRoutes.js";
import seoRoutes from "./routes/seoRoutes.js";
import studioRoutes from "./routes/studioRoutes.js";
import taskRoutes from "./routes/taskRoutes.js";
import workRoutes from "./routes/workRoutes.js";
import publishingRoutes from "./routes/publishingRoutes.js";
import strategyRoutes from "./routes/strategyRoutes.js";
import performanceRoutes from "./routes/performanceRoutes.js";
import { alertsFor, strategyRequestsFor } from "./services/alertService.js";
import { startScheduler } from "./services/jobService.js";
import { asyncHandler } from "./utils/asyncHandler.js";

if (!process.env.JWT_SECRET || process.env.JWT_SECRET === "change_this_secret") {
  console.warn("WARNING: set a strong JWT_SECRET in backend/.env before going live.");
}

const app = express();
const marketingFrontend = fileURLToPath(new URL("../../frontend/marketing/dist/", import.meta.url));
const parentOrigins = (process.env.MARKETING_PARENT_ORIGINS || process.env.CLIENT_URL || "http://localhost:5173,http://localhost:5174,http://localhost:5175,http://127.0.0.1:5173,http://127.0.0.1:5174,http://127.0.0.1:5175")
  .split(",").map((origin) => origin.trim().replace(/\/$/, "")).filter(origin => /^https?:\/\/[^/\s*]+$/.test(origin));

const allowedOrigins = process.env.CORS_ORIGIN
  ? process.env.CORS_ORIGIN.split(",").map((origin) => origin.trim()).filter(Boolean)
  : ["http://localhost:5173", "http://localhost:5174", "http://localhost:5175"];

app.use((req, res, next) => cors({
  origin: (origin, cb) => {
    let sameHost = false;
    try {
      sameHost = new URL(origin).host === req.get("host");
    } catch { /* Requests without an Origin header are allowed below. */ }
    if (!origin || sameHost || allowedOrigins.includes("*") || allowedOrigins.includes(origin)) {
      return cb(null, true);
    }
    return cb(new Error("Not allowed by CORS"));
  },
  credentials: true,
})(req, res, next));
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
    xFrameOptions: false,
    contentSecurityPolicy: {
      directives: {
        frameAncestors: ["'self'", ...parentOrigins],
        styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
        fontSrc: ["'self'", "https://fonts.gstatic.com"],
        upgradeInsecureRequests: null,
      },
    },
  })
);
app.use(express.static(marketingFrontend));
app.use(
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: Number(process.env.RATE_LIMIT_MAX || 500),
    standardHeaders: true,
    legacyHeaders: false,
  })
);
app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ limit: "50mb", extended: true }));
app.use("/uploads", express.static(fileURLToPath(new URL("./uploads/", import.meta.url))));

let initialized = false;
const ready = () => initialized && mongoose.connection.readyState === 1;
app.get("/api/health", (req, res) => {
  res.status(ready() ? 200 : 503).json({
    status: ready() ? "OK" : "Unavailable",
    mongodb: mongoose.connection.readyState === 1 ? "Connected" : "Disconnected",
  });
});

app.use("/api", (req, res, next) => {
  if (ready()) return next();
  res.set("Retry-After", "15").status(503).json({ success: false, message: "Marketing is connecting. Please try again shortly." });
});

// Marketing module API. Every route below requires a signed-in user; page access is checked per route.
app.use("/api/auth", authRoutes);
app.use("/api", protect, loadAccess);
app.get("/api/alerts", asyncHandler(async (req, res) => {
  const [items, strategyRequests] = await Promise.all([
    alertsFor(req.user, { access: req.access }),
    strategyRequestsFor(req.user, req.access),
  ]);
  res.json({ success: true, data: { items, strategyRequests } });
}));
app.use("/api/admin", adminRoutes);
app.use("/api/tasks", taskRoutes);
app.use("/api/leads", leadRoutes);
app.use("/api/ads", adRoutes);
app.use("/api/content", contentRoutes);
app.use("/api/studio", studioRoutes);
app.use("/api/seo", seoRoutes);
app.use("/api/work", workRoutes);
app.use("/api/publishing", publishingRoutes);
app.use("/api/strategy", strategyRoutes);
app.use("/api/performance", performanceRoutes);

app.use((req, res) => {
  res.status(404).json({ success: false, message: "API route not found." });
});

app.use((err, req, res, next) => {
  let status = err.statusCode || 500;
  let message = err.message;
  if (err.name === "ValidationError") {
    status = 422;
    message = Object.values(err.errors).map((e) => e.message).join(" ");
  } else if (err.name === "CastError") {
    status = 400;
    message = "Invalid id.";
  } else if (err.code === 11000) {
    status = 409;
    message = "This record already exists.";
  } else if (err.name === "JsonWebTokenError" || err.name === "TokenExpiredError") {
    status = 401;
    message = "Please sign in again.";
  }
  if (status >= 500) console.error("ERROR:", err.message);
  res.status(status).json({ success: false, message, ...(err.claims ? { claims: err.claims } : {}) });
});

// Let the parent mount static files and health checks during a database outage.
let starting = false;
export function startMarketing() {
  if (starting || initialized) return;
  starting = true;
  initialize().catch(error => {
    console.error("Marketing initialization failed; retrying in 15s:", error.name, error.code || "");
    starting = false;
    setTimeout(startMarketing, 15000).unref();
  });
}

async function initialize() {
  if (mongoose.connection.readyState !== 1) await connectDB();
  await initializeTracking();
  startScheduler();
  initialized = true;
  console.log("Marketing MongoDB connected");
}

export default app;
