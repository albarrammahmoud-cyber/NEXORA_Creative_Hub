const crypto = require("crypto");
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
    const name = String(body.name || "").trim();
    const password = String(body.password || "");

    if (!email || !name || password.length < 6) {
      return sendJson(res, 400, { ok: false, error: "Name, valid email, and password (min 6 chars) required" });
    }

    const existing = await neonSql("SELECT id FROM nx_users WHERE LOWER(email) = $1 LIMIT 1;", [email]);
    if (existing.rows && existing.rows.length > 0) {
      return sendJson(res, 409, { ok: false, error: "Email already registered" });
    }

    const id = `USR-CLIENT-${crypto.randomInt(100, 9999)}`;
    const createdAt = new Date().toISOString().slice(0, 10);
    await neonSql(
      `INSERT INTO nx_users (id, name_ar, name_en, email, password_hash, role, created_at)
       VALUES ($1, $2, $3, $4, $5, 'client', $6);`,
      [id, name, name, email, hashPassword(password), createdAt]
    );

    const safeUser = { id, nameAr: name, nameEn: name, email, role: "client" };
    const token = createSessionToken(safeUser);
    return sendJson(res, 201, { ok: true, token, user: safeUser });
  } catch (err) {
    return sendJson(res, 500, { ok: false, error: err.message || "Server error" });
  }
};
