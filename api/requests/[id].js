const { requireManager, sendJson, readBody, neonSql, ensureSchema } = require("../_lib/core");

module.exports = async (req, res) => {
  if (req.method !== "PATCH") return sendJson(res, 405, { ok: false, error: "Method not allowed" });
  if (!requireManager(req, res)) return;
  try {
    await ensureSchema();
    const id = String(req.query?.id || (req.url || "").split("/").pop() || "").split("?")[0];
    const body = await readBody(req);
    const status = String(body.status || "");
    await neonSql("UPDATE nx_requests SET status = $1 WHERE id = $2;", [status, id]);
    return sendJson(res, 200, { ok: true, id, status });
  } catch (err) {
    return sendJson(res, 500, { ok: false, error: err.message || "Server error" });
  }
};
