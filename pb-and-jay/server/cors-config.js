// Origin allowlist for CORS, from CORS_ORIGINS (comma-separated).
// Defaults to local dev origins only.
const DEV_ORIGINS = ['http://localhost:5173', 'http://localhost:3001', 'http://127.0.0.1:5173'];

export function parseAllowedOrigins(raw = process.env.CORS_ORIGINS) {
  const list = (raw ?? '').split(',').map(s => s.trim().replace(/\/+$/, '')).filter(Boolean);
  return list.length ? list : DEV_ORIGINS;
}

export function buildCorsOptions(raw = process.env.CORS_ORIGINS) {
  const allowed = parseAllowedOrigins(raw);
  return {
    origin(origin, cb) {
      // No Origin header = same-origin or non-browser request; CORS doesn't apply.
      if (!origin || allowed.includes(origin)) return cb(null, true);
      cb(null, false);
    },
  };
}
