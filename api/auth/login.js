const {
  hashPassword,
  createSessionToken,
  sendJson,
  readBody,
  neonSql,
  ensureSchema
} = require("../_lib/core");

module.exports = async (req, res) => {
  if (req.method !== "POST") return sendJson(res, 405, { ok: false, error: "Method not allowed" });
  try {
    await ensureSchema();
    const body = await readBody(req);
    const email = String(body.email || "").trim().toLowerCase();
    const passwordHash = hashPassword(body.password);

    const result = await neonSql(
      `SELECT id, name_ar AS "nameAr", name_en AS "nameEn", email, password_hash AS "passwordHash", role
       FROM nx_users WHERE LOWER(email) = $1 LIMIT 1;`,
      [email]
    );
    const user = result.rows?.[0];
    if (!user || user.passwordHash !== passwordHash) {
      return sendJson(res, 401, { ok: false, error: "Invalid email or password" });
    }

    const safeUser = {
      id: user.id,
      nameAr: user.nameAr,
      nameEn: user.nameEn,
      email: user.email,
      role: user.role
    };
    const token = createSessionToken(safeUser);
    return sendJson(res, 200, { ok: true, token, user: safeUser });
  } catch (err) {
    return sendJson(res, 500, { ok: false, error: err.message || "Server error" });
  }
};
