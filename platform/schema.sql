-- ============================================================================
-- NEXORA Creative Hub — Neon PostgreSQL Schema
-- ============================================================================

CREATE TABLE IF NOT EXISTS nx_requests (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL DEFAULT '',
  email      TEXT NOT NULL DEFAULT '',
  phone      TEXT NOT NULL DEFAULT '',
  service    TEXT NOT NULL DEFAULT '',
  business   TEXT NOT NULL DEFAULT '',
  budget     TEXT NOT NULL DEFAULT '',
  notes      TEXT NOT NULL DEFAULT '',
  status     TEXT NOT NULL DEFAULT 'تم الاستلام',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS nx_users (
  id            TEXT PRIMARY KEY,
  name_ar       TEXT NOT NULL,
  name_en       TEXT NOT NULL,
  email         TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'client',
  created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS nx_ai_roles (
  role_id          TEXT PRIMARY KEY,
  sort_order       INTEGER NOT NULL,
  title_ar         TEXT NOT NULL,
  title_en         TEXT NOT NULL,
  scope_ar         TEXT NOT NULL,
  scope_en         TEXT NOT NULL,
  provider_options JSONB NOT NULL DEFAULT '[]'::jsonb,
  alternatives     JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at       TEXT NOT NULL DEFAULT ''
);
