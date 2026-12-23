const { requireManager, sendJson, getActiveGeminiKey } = require("../_lib/core");

module.exports = async (req, res) => {
  if (req.method !== "GET") return sendJson(res, 405, { ok: false, error: "Method not allowed" });
  if (!requireManager(req, res)) return;
  const activeKey = await getActiveGeminiKey();
  return sendJson(res, 200, {
    mode: activeKey ? "gemini" : "local",
    model: activeKey ? "gemini-2.5-flash" : "NEXORA Local AI Engine v1.0"
  });
};
