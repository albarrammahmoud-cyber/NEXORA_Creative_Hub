const {
  requireManager,
  sendJson,
  readBody,
  maskApiKey,
  neonSql,
  ensureSchema,
  nowStamp
} = require("../_lib/core");

module.exports = async (req, res) => {
  if (!requireManager(req, res)) return;
  try {
    await ensureSchema();

    if (req.method === "GET") {
      const result = await neonSql(
        `SELECT role_id AS "roleId", sort_order AS "order", title_ar AS "titleAr", title_en AS "titleEn",
                scope_ar AS "scopeAr", scope_en AS "scopeEn", provider_options AS "providerOptions",
                alternatives, updated_at AS "updatedAt"
         FROM nx_ai_roles ORDER BY sort_order ASC;`
      );
      const safeRoles = (result.rows || []).map((r) => ({
        roleId: r.roleId,
        order: r.order,
        titleAr: r.titleAr,
        titleEn: r.titleEn,
        scopeAr: r.scopeAr,
        scopeEn: r.scopeEn,
        providerOptions: Array.isArray(r.providerOptions) ? r.providerOptions : [],
        alternatives: (Array.isArray(r.alternatives) ? r.alternatives : []).map((alt) => {
          const hasKey = Boolean(alt && alt.apiKey && String(alt.apiKey).trim());
          return {
            slot: alt.slot,
            provider: alt.provider,
            model: alt.model,
            enabled: Boolean(alt.enabled),
            hasKey,
            maskedKey: hasKey ? maskApiKey(alt.apiKey) : ""
          };
        }),
        updatedAt: r.updatedAt || ""
      }));
      return sendJson(res, 200, safeRoles);
    }

    if (req.method === "POST") {
      const body = await readBody(req);
      const roleId = String(body.roleId || "");
      const incomingAlts = Array.isArray(body.alternatives) ? body.alternatives : [];

      const existingRes = await neonSql(
        "SELECT alternatives FROM nx_ai_roles WHERE role_id = $1 LIMIT 1;",
        [roleId]
      );
      if (!existingRes.rows || existingRes.rows.length === 0) {
        return sendJson(res, 404, { ok: false, error: "AI role not found" });
      }

      const currentAlts = Array.isArray(existingRes.rows[0].alternatives)
        ? existingRes.rows[0].alternatives
        : [];
      const updatedAlts = currentAlts.map((alt) => {
        const inc = incomingAlts.find((x) => Number(x.slot) === Number(alt.slot));
        if (!inc) return alt;
        let nextKey = alt.apiKey || "";
        if (inc.clearKey === true) {
          nextKey = "";
        } else if (inc.apiKey && String(inc.apiKey).trim()) {
          nextKey = String(inc.apiKey).trim();
        }
        return {
          slot: alt.slot,
          provider: String(inc.provider || alt.provider || ""),
          model: String(inc.model || alt.model || ""),
          enabled: Boolean(inc.enabled),
          apiKey: nextKey
        };
      });

      const updatedAt = nowStamp();
      await neonSql(
        "UPDATE nx_ai_roles SET alternatives = $1::jsonb, updated_at = $2 WHERE role_id = $3;",
        [JSON.stringify(updatedAlts), updatedAt, roleId]
      );
      return sendJson(res, 200, { ok: true, roleId, updatedAt });
    }

    return sendJson(res, 405, { ok: false, error: "Method not allowed" });
  } catch (err) {
    return sendJson(res, 500, { ok: false, error: err.message || "Server error" });
  }
};
