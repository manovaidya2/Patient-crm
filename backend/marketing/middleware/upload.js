import fs from "fs";
import multer from "multer";
import path from "path";

const uploadDir = "./uploads";
const allowedExtensions = new Set([
  ".pdf",
  ".doc",
  ".docx",
  ".ppt",
  ".pptx",
  ".xls",
  ".xlsx",
  ".jpg",
  ".jpeg",
  ".png",
  ".gif",
  ".svg",
  ".mp4",
  ".mp3",
  ".zip",
  ".webp",
]);

if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir);
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadDir);
  },

  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    let prefix = "file";

    if (file.fieldname === "logo") {
      prefix = "logo";
    } else if (file.fieldname === "documents") {
      prefix = "doc";
    } else if (file.fieldname === "photo") {
      prefix = "photo";
    } else if (file.fieldname === "signature") {
      prefix = "signature";
    }

    const uniqueName = `${prefix}-${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`;

    cb(null, uniqueName);
  },
});

const fileFilter = (req, file, cb) => {
  const ext = path.extname(file.originalname).toLowerCase();

  if (!allowedExtensions.has(ext)) {
    return cb(new Error("Unsupported file type."));
  }

  cb(null, true);
};

export const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 50 * 1024 * 1024,
  },
});
