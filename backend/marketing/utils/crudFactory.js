export const listDocuments = (Model, options = {}) => async (req, res) => {
  const page = Math.max(Number(req.query.page) || 1, 1);
  const limit = Math.min(Math.max(Number(req.query.limit) || 10, 1), 100);
  const skip = (page - 1) * limit;
  const search = req.query.search?.trim();
  const filter = { ...options.filter };

  Object.entries(req.query).forEach(([key, value]) => {
    if (["page", "limit", "search", "sort"].includes(key) || value === "") return;
    filter[key] = value;
  });

  if (search && options.searchFields?.length) {
    filter.$or = options.searchFields.map((field) => ({ [field]: new RegExp(search, "i") }));
  }

  const [items, total] = await Promise.all([
    Model.find(filter)
      .populate(options.populate || [])
      .sort(req.query.sort || options.sort || "-createdAt")
      .skip(skip)
      .limit(limit),
    Model.countDocuments(filter),
  ]);

  res.json({
    success: true,
    data: {
      items,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit) || 1,
      },
    },
  });
};

export const getDocument = (Model, options = {}) => async (req, res) => {
  const item = await Model.findById(req.params.id).populate(options.populate || []);

  if (!item) {
    return res.status(404).json({ success: false, message: "Record not found." });
  }

  res.json({ success: true, data: { item } });
};

export const createDocument = (Model, options = {}) => async (req, res) => {
  const payload = options.mapCreate ? options.mapCreate(req) : req.body;
  const item = await Model.create(payload);

  res.status(201).json({ success: true, message: "Record created successfully.", data: { item } });
};

export const updateDocument = (Model, options = {}) => async (req, res) => {
  const payload = options.mapUpdate ? options.mapUpdate(req) : req.body;
  const item = await Model.findByIdAndUpdate(req.params.id, payload, {
    new: true,
    runValidators: true,
  });

  if (!item) {
    return res.status(404).json({ success: false, message: "Record not found." });
  }

  res.json({ success: true, message: "Record updated successfully.", data: { item } });
};

export const deleteDocument = (Model) => async (req, res) => {
  const item = await Model.findByIdAndDelete(req.params.id);

  if (!item) {
    return res.status(404).json({ success: false, message: "Record not found." });
  }

  res.json({ success: true, message: "Record deleted successfully." });
};
