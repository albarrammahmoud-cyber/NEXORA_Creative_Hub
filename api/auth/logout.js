const { sendJson } = require("../_lib/core");

module.exports = async (req, res) => {
  if (req.method !== "POST") return sendJson(res, 405, { ok: false, error: "Method not allowed" });
  return sendJson(res, 200, { ok: true });
};
