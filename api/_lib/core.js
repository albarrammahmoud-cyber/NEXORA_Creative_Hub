const crypto = require("crypto");

// ============================================================================
// NEXORA Creative Hub — Serverless Core (Neon HTTP SQL + Stateless HMAC Auth)
// ============================================================================

const PASSWORD_SALT = "NEXORA_SALT_2026";
let schemaInitialized = false;

function getNeonConnString() {
  return (process.env.NEON_DATABASE_URL || process.env.DATABASE_URL || "").trim();
}

function getNeonHost(connStr) {
  if (!connStr) return "";
  try {
    return new URL(connStr).host;
  } catch (_) {
    const m = String(connStr).match(/@([^/:?]+)/);
    return m ? m[1] : "";
  }
}

function getSessionSecret() {
  const base = process.env.SESSION_SECRET || getNeonConnString() || "nexora-fallback-secret-2026";
  return crypto.createHash("sha256").update(`NX_SESSION:${base}`).digest("hex");
}

function hashPassword(plainPassword) {
  return crypto
    .createHash("sha256")
    .update(`${PASSWORD_SALT}:${String(plainPassword || "")}`)
    .digest("hex");
}

function base64UrlEncode(str) {
  return Buffer.from(str, "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function base64UrlDecode(b64url) {
  let b64 = String(b64url || "").replace(/-/g, "+").replace(/_/g, "/");
  while (b64.length % 4) b64 += "=";
  return Buffer.from(b64, "base64").toString("utf8");
}

function createSessionToken(user) {
  const payload = {
    id: user.id,
    nameAr: user.nameAr,
    nameEn: user.nameEn,
    email: user.email,
    role: user.role,
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000 // 7 days
  };
  const data = base64UrlEncode(JSON.stringify(payload));
  const sig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(data)
    .digest("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
  return `${data}.${sig}`;
}

function verifySessionToken(token) {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  const expected = crypto
    .createHmac("sha256", getSessionSecret())
    .update(data)
    .digest("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");

  try {
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const payload = JSON.parse(base64UrlDecode(data));
    if (!payload || !payload.exp || Date.now() > payload.exp) return null;
    return {
      id: payload.id,
      nameAr: payload.nameAr,
      nameEn: payload.nameEn,
      email: payload.email,
      role: payload.role
    };
  } catch (_) {
    return null;
  }
}

function getSessionUser(req) {
  const auth = req.headers.authorization || req.headers.Authorization || "";
  if (typeof auth !== "string" || !auth.startsWith("Bearer ")) return null;
  return verifySessionToken(auth.slice(7).trim());
}

function requireManager(req, res) {
  const user = getSessionUser(req);
  if (!user || user.role !== "manager") {
    sendJson(res, 403, { ok: false, error: "Forbidden: Manager permissions required" });
    return null;
  }
  return user;
}

function sendJson(res, statusCode, obj) {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(obj));
}

async function readBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") {
    try { return JSON.parse(req.body); } catch (_) { return {}; }
  }
  return new Promise((resolve) => {
    let raw = "";
    req.on("data", (chunk) => { raw += chunk; });
    req.on("end", () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch (_) { resolve({}); }
    });
    req.on("error", () => resolve({}));
  });
}

function maskApiKey(k) {
  const s = String(k || "").trim();
  if (!s) return "";
  if (s.length <= 8) return "••••••••";
  return `${s.slice(0, 4)}••••••••${s.slice(-4)}`;
}

async function neonSql(query, params = [], connOverride = "") {
  const conn = (connOverride || getNeonConnString()).trim();
  if (!conn) throw new Error("NEON_DATABASE_URL is not configured.");
  const host = getNeonHost(conn);
  if (!host) throw new Error("Invalid PostgreSQL connection string.");

  const resp = await fetch(`https://${host}/sql`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Accept": "application/json",
      "Neon-Connection-String": conn
    },
    body: JSON.stringify({ query, params })
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => "");
    throw new Error(`Neon SQL error (${resp.status}): ${errText || resp.statusText}`);
  }
  return resp.json();
}

async function ensureSchema(connOverride = "") {
  if (!connOverride && schemaInitialized) return true;
  const conn = (connOverride || getNeonConnString()).trim();
  if (!conn) return false;

  await neonSql(
    `CREATE TABLE IF NOT EXISTS nx_requests (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      service TEXT NOT NULL DEFAULT '',
      business TEXT NOT NULL DEFAULT '',
      budget TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'تم الاستلام',
      created_at TEXT NOT NULL
    );`,
    [],
    conn
  );

  await neonSql(
    `CREATE TABLE IF NOT EXISTS nx_users (
      id TEXT PRIMARY KEY,
      name_ar TEXT NOT NULL,
      name_en TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'client',
      created_at TEXT NOT NULL
    );`,
    [],
    conn
  );

  await neonSql(
    `CREATE TABLE IF NOT EXISTS nx_ai_roles (
      role_id TEXT PRIMARY KEY,
      sort_order INTEGER NOT NULL,
      title_ar TEXT NOT NULL,
      title_en TEXT NOT NULL,
      scope_ar TEXT NOT NULL,
      scope_en TEXT NOT NULL,
      provider_options JSONB NOT NULL DEFAULT '[]'::jsonb,
      alternatives JSONB NOT NULL DEFAULT '[]'::jsonb,
      updated_at TEXT NOT NULL DEFAULT ''
    );`,
    [],
    conn
  );

  // Ensure default seed users exist if table is empty
  const uCountRes = await neonSql("SELECT COUNT(*)::int AS cnt FROM nx_users;", [], conn);
  if (Number(uCountRes.rows?.[0]?.cnt || 0) === 0) {
    const seedUsers = [
      {
        id: "USR-ADMIN-01",
        nameAr: "د.م. محمود البرام — مدير المشروع",
        nameEn: "Dr. Eng. Mahmoud El-Barram — Project Manager",
        email: "admin@nexora.local",
        passwordHash: hashPassword("Admin@2026"),
        role: "manager",
        createdAt: "2026-12-19"
      },
      {
        id: "USR-CLIENT-01",
        nameAr: "عميل تجريبي — شركة النخبة",
        nameEn: "Demo Client — Al-Nokhba Trading",
        email: "client@nexora.local",
        passwordHash: hashPassword("Client@2026"),
        role: "client",
        createdAt: "2026-12-19"
      }
    ];
    for (const u of seedUsers) {
      await neonSql(
        `INSERT INTO nx_users (id, name_ar, name_en, email, password_hash, role, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (id) DO NOTHING;`,
        [u.id, u.nameAr, u.nameEn, u.email, u.passwordHash, u.role, u.createdAt],
        conn
      );
    }
  }

  if (!connOverride) schemaInitialized = true;
  return true;
}

function nowStamp() {
  return new Date().toISOString().slice(0, 16).replace("T", " ");
}

async function getActiveGeminiKey() {
  if (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim()) {
    return process.env.GEMINI_API_KEY.trim();
  }
  try {
    if (!getNeonConnString()) return "";
    await ensureSchema();
    const res = await neonSql("SELECT alternatives FROM nx_ai_roles ORDER BY sort_order ASC;");
    for (const row of res.rows || []) {
      const alts = Array.isArray(row.alternatives) ? row.alternatives : [];
      for (const alt of alts) {
        if (alt && alt.enabled && alt.apiKey && /gemini/i.test(String(alt.provider || ""))) {
          return String(alt.apiKey).trim();
        }
      }
    }
  } catch (_) {}
  return "";
}

module.exports = {
  getNeonConnString,
  getNeonHost,
  hashPassword,
  createSessionToken,
  verifySessionToken,
  getSessionUser,
  requireManager,
  sendJson,
  readBody,
  maskApiKey,
  neonSql,
  ensureSchema,
  nowStamp,
  getActiveGeminiKey
};
