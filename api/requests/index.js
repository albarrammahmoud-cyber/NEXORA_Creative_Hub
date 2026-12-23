const crypto = require("crypto");
const {
  getSessionUser,
  sendJson,
  readBody,
  neonSql,
  ensureSchema,
  nowStamp
} = require("../_lib/core");

module.exports = async (req, res) => {
  try {
    await ensureSchema();

    if (req.method === "GET") {
      const user = getSessionUser(req);
      if (!user) return sendJson(res, 200, []);

      if (user.role === "manager") {
        const result = await neonSql(
          `SELECT id, name, email, phone, service, business, budget, notes, status, created_at AS "createdAt"
           FROM nx_requests ORDER BY created_at DESC;`
        );
        return sendJson(res, 200, result.rows || []);
      }

      const mine = await neonSql(
        `SELECT id, name, email, phone, service, business, budget, notes, status, created_at AS "createdAt"
         FROM nx_requests WHERE LOWER(email) = $1 ORDER BY created_at DESC;`,
        [String(user.email || "").toLowerCase()]
      );
      return sendJson(res, 200, mine.rows || []);
    }

    if (req.method === "POST") {
      const body = await readBody(req);
      const id = `NX-2026-${crypto.randomInt(1005, 9999)}`;
      const entry = {
        id,
        name: String(body.name || ""),
        email: String(body.email || ""),
        phone: String(body.phone || ""),
        service: String(body.service || ""),
        business: String(body.business || ""),
        budget: String(body.budget || ""),
        notes: String(body.notes || ""),
        status: "تم الاستلام",
        createdAt: nowStamp()
      };
      await neonSql(
        `INSERT INTO nx_requests (id, name, email, phone, service, business, budget, notes, status, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10);`,
        [
          entry.id, entry.name, entry.email, entry.phone, entry.service,
          entry.business, entry.budget, entry.notes, entry.status, entry.createdAt
        ]
      );
      return sendJson(res, 201, entry);
    }

    return sendJson(res, 405, { ok: false, error: "Method not allowed" });
  } catch (err) {
    return sendJson(res, 500, { ok: false, error: err.message || "Server error" });
  }
};
