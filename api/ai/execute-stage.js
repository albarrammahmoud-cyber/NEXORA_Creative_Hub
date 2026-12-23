const { requireManager, sendJson, readBody } = require("../_lib/core");
const { executeNexoraAIStage } = require("../_lib/ai-engine");

module.exports = async (req, res) => {
  if (req.method !== "POST") return sendJson(res, 405, { ok: false, error: "Method not allowed" });
  if (!requireManager(req, res)) return;
  try {
    const body = await readBody(req);
    const result = await executeNexoraAIStage(body);
    return sendJson(res, 200, result);
  } catch (err) {
    return sendJson(res, 500, { ok: false, error: err.message || "AI execution error" });
  }
};
