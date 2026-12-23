const { getSessionUser, sendJson } = require("../_lib/core");

module.exports = async (req, res) => {
  if (req.method !== "GET") return sendJson(res, 405, { ok: false, error: "Method not allowed" });
  const user = getSessionUser(req);
  if (!user) return sendJson(res, 401, { ok: false, user: null });
  return sendJson(res, 200, { ok: true, user });
};
