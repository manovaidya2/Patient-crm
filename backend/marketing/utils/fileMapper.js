export const mapUploadFile = (file) => {
  if (!file) return undefined;

  return {
    originalName: file.originalname,
    filename: file.filename,
    path: `/uploads/${file.filename}`,
    mimetype: file.mimetype,
    size: file.size,
  };
};

export const mapUploadFiles = (files = []) => files.map(mapUploadFile).filter(Boolean);
