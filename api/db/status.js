const {
  requireManager,
  sendJson,
  getNeonConnString,
  getNeonHost,
  ensureSchema
} = require("../_lib/core");

module.exports = async (req, res) => {
  if (req.method !== "GET") return sendJson(res, 405, { ok: false, error: "Method not allowed" });
  if (!requireManager(req, res)) return;
  const conn = getNeonConnString();
  if (!conn) {
    return sendJson(res, 200, {
      driver: "local",
      connected: false,
      host: "Set NEON_DATABASE_URL in Vercel Env",
      hasEnvUrl: false
    });
  }
  try {
    await ensureSchema();
    return sendJson(res, 200, {
      driver: "neon",
      connected: true,
      host: getNeonHost(conn),
      hasEnvUrl: true
    });
  } catch (err) {
    return sendJson(res, 200, {
      driver: "neon",
      connected: false,
      host: getNeonHost(conn),
      hasEnvUrl: true,
      error: err.message
    });
  }
};
