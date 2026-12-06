const memoryCache = new Map();

export const cached = async (key, ttlSeconds, loader) => {
  const entry = memoryCache.get(key);
  if (entry && entry.expiresAt > Date.now()) return entry.value;
  if (entry) memoryCache.delete(key);

  const value = await loader();
  memoryCache.set(key, {
    value,
    expiresAt: Date.now() + ttlSeconds * 1000,
  });
  return value;
};

export const clearSchoolCache = async () => {
  for (const key of memoryCache.keys()) {
    if (key.startsWith("school:")) memoryCache.delete(key);
  }
};

export const cacheStatus = () => "Memory";
