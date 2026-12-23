const {
  requireManager,
  sendJson,
  readBody,
  getNeonHost,
  ensureSchema
} = require("../_lib/core");

module.exports = async (req, res) => {
  if (req.method !== "POST") return sendJson(res, 405, { ok: false, error: "Method not allowed" });
  if (!requireManager(req, res)) return;
  try {
    const body = await readBody(req);
    const connStr = String(body.connectionString || "").trim();
    if (!connStr || !/^postgres(ql)?:\/\//.test(connStr)) {
      return sendJson(res, 400, { ok: false, error: "Invalid PostgreSQL connection string" });
    }
    await ensureSchema(connStr);
    return sendJson(res, 200, {
      ok: true,
      driver: "neon",
      host: getNeonHost(connStr),
      note: "Connection verified! On Vercel, ensure NEON_DATABASE_URL is saved in Project Settings → Environment Variables."
    });
  } catch (err) {
    return sendJson(res, 502, { ok: false, error: err.message || "Connection failed" });
  }
};
