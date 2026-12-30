const {
  hashPassword,
  getSessionUser,
  sendJson,
  readBody,
  neonSql,
  ensureSchema
} = require("../_lib/core");

module.exports = async (req, res) => {
  if (req.method !== "POST") return sendJson(res, 405, { ok: false, error: "Method not allowed" });
  const user = getSessionUser(req);
  if (!user) return sendJson(res, 401, { ok: false, error: "Authentication required" });

  try {
    await ensureSchema();
    const body = await readBody(req);
    const currentPassword = String(body.currentPassword || "");
    const newPassword = String(body.newPassword || "");

    if (!currentPassword || !newPassword) {
      return sendJson(res, 400, { ok: false, error: "Current password and new password are required" });
    }
    if (newPassword.length < 6) {
      return sendJson(res, 400, { ok: false, error: "New password must be at least 6 characters" });
    }

    const resUser = await neonSql(
      `SELECT id, password_hash AS "passwordHash" FROM nx_users WHERE id = $1 LIMIT 1;`,
      [user.id]
    );
    const dbUser = resUser.rows?.[0];
    if (!dbUser) {
      return sendJson(res, 404, { ok: false, error: "User not found" });
    }
    if (dbUser.passwordHash !== hashPassword(currentPassword)) {
      return sendJson(res, 401, { ok: false, error: "Current password is incorrect" });
    }

    await neonSql(
      `UPDATE nx_users SET password_hash = $1 WHERE id = $2;`,
      [hashPassword(newPassword), user.id]
    );

    return sendJson(res, 200, { ok: true, message: "Password updated successfully" });
  } catch (err) {
    return sendJson(res, 500, { ok: false, error: err.message || "Server error" });
  }
};
