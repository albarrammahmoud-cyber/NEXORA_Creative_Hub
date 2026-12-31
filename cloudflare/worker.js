// ============================================================================
// NEXORA Creative Hub — Cloudflare Workers Entrypoint
// Serves the existing static SPA (platform/) + reuses all 12 Vercel API
// handlers (api/**/*.js) directly against the SAME Neon Serverless Postgres DB.
// ============================================================================

import api from "./api-loader.cjs";

const {
  authLogin,
  authRegister,
  authMe,
  authLogout,
  authChangePassword,
  requestsIndex,
  requestsById,
  aiKeys,
  aiStatus,
  aiExecuteStage,
  dbStatus,
  dbConnect
} = api;

const EXACT_ROUTES = {
  "/api/auth/login": authLogin,
  "/api/auth/register": authRegister,
  "/api/auth/me": authMe,
  "/api/auth/logout": authLogout,
  "/api/auth/change-password": authChangePassword,
  "/api/requests": requestsIndex,
  "/api/requests/": requestsIndex,
  "/api/ai/keys": aiKeys,
  "/api/ai/status": aiStatus,
  "/api/ai/execute-stage": aiExecuteStage,
  "/api/db/status": dbStatus,
  "/api/db/connect": dbConnect
};

function syncEnvToProcess(env) {
  if (typeof process === "undefined" || !process.env) return;
  for (const key of ["NEON_DATABASE_URL", "DATABASE_URL", "GEMINI_API_KEY", "SESSION_SECRET"]) {
    if (env && typeof env[key] === "string" && env[key].trim()) {
      process.env[key] = env[key].trim();
    }
  }
}

async function callNodeHandler(handler, request, url, queryParams = {}) {
  const headersObj = {};
  request.headers.forEach((v, k) => {
    headersObj[k.toLowerCase()] = v;
  });

  let parsedBody = {};
  if (request.method !== "GET" && request.method !== "HEAD") {
    const raw = await request.text().catch(() => "");
    if (raw) {
      try {
        parsedBody = JSON.parse(raw);
      } catch (_) {
        parsedBody = raw;
      }
    }
  }

  const query = { ...queryParams };
  url.searchParams.forEach((v, k) => {
    query[k] = v;
  });

  const req = {
    method: request.method,
    url: url.pathname + url.search,
    headers: headersObj,
    query,
    body: parsedBody,
    on() {}
  };

  let statusCode = 200;
  const respHeaders = new Headers();
  let bodyText = "";

  const res = {
    get statusCode() {
      return statusCode;
    },
    set statusCode(val) {
      statusCode = Number(val) || 200;
    },
    setHeader(name, value) {
      respHeaders.set(String(name), String(value));
    },
    getHeader(name) {
      return respHeaders.get(String(name));
    },
    end(chunk) {
      if (chunk !== undefined && chunk !== null) {
        bodyText += typeof chunk === "string" ? chunk : String(chunk);
      }
    },
    json(obj) {
      respHeaders.set("Content-Type", "application/json; charset=utf-8");
      bodyText = JSON.stringify(obj);
    }
  };

  await handler(req, res);

  if (!respHeaders.has("Content-Type")) {
    respHeaders.set("Content-Type", "application/json; charset=utf-8");
  }
  return new Response(bodyText, { status: statusCode, headers: respHeaders });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const pathname = url.pathname;

    if (pathname.startsWith("/api/")) {
      syncEnvToProcess(env);

      // Exact route match
      const exact = EXACT_ROUTES[pathname];
      if (exact) {
        return callNodeHandler(exact, request, url);
      }

      // Dynamic route: /api/requests/:id
      const mReq = pathname.match(/^\/api\/requests\/([^/]+)\/?$/);
      if (mReq) {
        return callNodeHandler(requestsById, request, url, { id: decodeURIComponent(mReq[1]) });
      }

      return new Response(JSON.stringify({ ok: false, error: "API route not found" }), {
        status: 404,
        headers: { "Content-Type": "application/json; charset=utf-8" }
      });
    }

    // Serve static frontend SPA from platform/
    return env.ASSETS.fetch(request);
  }
};
