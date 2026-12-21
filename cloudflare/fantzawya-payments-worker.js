const ALLOWED_ORIGINS = new Set([
  "https://fantzawaya3ama.site",
  "https://www.fantzawaya3ama.site",
  "https://mariooehab.github.io",
  "http://localhost:5500",
  "http://127.0.0.1:5500"
]);
const MONTHLY_AMOUNT = 1900;
const MONTHLY_DAYS = 30;
function corsHeaders(request) {
  const origin = request.headers.get("Origin") || "";
  return {
    "Access-Control-Allow-Origin": ALLOWED_ORIGINS.has(origin) ? origin : "https://fantzawaya3ama.site",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
}
function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store", ...headers
  }});
}
function bearer(request) {
  const m = (request.headers.get("Authorization") || "").match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : null;
}
async function verifyFirebaseUser(request, env) {
  const idToken = bearer(request);
  if (!idToken) throw new Error("AUTH_REQUIRED");
  const response = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" + encodeURIComponent(env.FIREBASE_API_KEY), {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idToken })
  });
  if (!response.ok) throw new Error("INVALID_AUTH");
  const data = await response.json();
  const user = data.users?.[0];
  if (!user || user.disabled === true || !user.localId) throw new Error("INVALID_AUTH");
  return { uid: user.localId, email: user.email || "", displayName: user.displayName || "" };
}
async function listPremiumAmong(request, env) {
  const body = await readJson(request);
  const uids = Array.isArray(body.uids) ? [...new Set(body.uids)].slice(0, 50) : [];
  if (!uids.length || !uids.every(validUid)) return json({ error: "Send between 1 and 50 valid user ids." }, 400);
  const marks = uids.map(() => "?").join(",");
  const result = await env.DB.prepare(`SELECT DISTINCT user_id FROM subscriptions
    WHERE status = 'active' AND expires_at > ? AND user_id IN (${marks})`)
    .bind(new Date().toISOString(), ...uids).all();
  return json({ premiumUids: (result.results || []).map(row => row.user_id) });
}
async function eraseMyPremiumData(env, uid) {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM subscriptions WHERE user_id = ?").bind(uid),
    env.DB.prepare("DELETE FROM ad_exemptions WHERE user_id = ?").bind(uid)
  ]);
  return json({ success: true });
}
async function requireOwner(request, env) {
  const user = await verifyFirebaseUser(request, env);
  if (!env.OWNER_UID || user.uid !== env.OWNER_UID) throw new Error("OWNER_ONLY");
  return user;
}
async function readJson(request) {
  try { return await request.json(); } catch { throw new Error("INVALID_JSON"); }
}
function validUid(uid) {
  return typeof uid === "string" && uid.length >= 10 && uid.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(uid);
}
async function getAdFreeStatus(uid, env) {
  const now = new Date().toISOString();
  const [exemption, subscription] = await Promise.all([
    env.DB.prepare(`SELECT user_id, reason, granted_at, expires_at FROM ad_exemptions
      WHERE user_id = ? AND active = 1 AND (expires_at IS NULL OR expires_at > ?) LIMIT 1`).bind(uid, now).first(),
    env.DB.prepare(`SELECT id, plan, status, starts_at, expires_at FROM subscriptions
      WHERE user_id = ? AND status = 'active' AND expires_at > ?
      ORDER BY expires_at DESC LIMIT 1`).bind(uid, now).first()
  ]);
  return {
    premiumActive: Boolean(subscription),
    subscription: subscription ? {
      plan: subscription.plan, startsAt: subscription.starts_at, expiresAt: subscription.expires_at
    } : null,
    exemptFromAds: Boolean(exemption),
    exemption: exemption ? {
      reason: exemption.reason, grantedAt: exemption.granted_at, expiresAt: exemption.expires_at
    } : null,
    adsDisabled: Boolean(subscription || exemption)
  };
}
async function grantManualPremium(request, env, owner) {
  const body = await readJson(request);
  const uid = String(body.userId || "").trim();
  const days = Number(body.days);
  if (!validUid(uid)) return json({ error: "Enter a valid user UID." }, 400);
  if (!Number.isInteger(days) || ![30, 90, 180, 365].includes(days)) {
    return json({ error: "Choose 30, 90, 180 or 365 days." }, 400);
  }
  const now = new Date();
  const previous = await env.DB.prepare(`SELECT expires_at FROM subscriptions
    WHERE user_id = ? AND status = 'active' AND expires_at > ?
    ORDER BY expires_at DESC LIMIT 1`).bind(uid, now.toISOString()).first();
  const startsAt = previous ? new Date(previous.expires_at) : now;
  const expiresAt = new Date(startsAt.getTime() + days * 86400000);
  const id = "manual_" + crypto.randomUUID();
  const plan = days === 365 ? "yearly" : "monthly";
  await env.DB.prepare(`INSERT INTO subscriptions
    (id, user_id, plan, status, amount, currency, starts_at, expires_at)
    VALUES (?, ?, ?, 'active', 0, 'EGP', ?, ?)`)
    .bind(id, uid, plan, startsAt.toISOString(), expiresAt.toISOString()).run();
  return json({ success: true, userId: uid, startsAt: startsAt.toISOString(), expiresAt: expiresAt.toISOString() });
}
async function revokeManualPremium(request, env) {
  const body = await readJson(request);
  const uid = String(body.userId || "").trim();
  if (!validUid(uid)) return json({ error: "Enter a valid user UID." }, 400);
  const result = await env.DB.prepare("UPDATE subscriptions SET status='cancelled' WHERE user_id=? AND status='active' AND id LIKE 'manual_%'")
    .bind(uid).run();
  return json({ success: true, revoked: (result.meta?.changes || 0) > 0 });
}
async function listPremiumSubscriptions(env) {
  const now = new Date().toISOString();
  const result = await env.DB.prepare(`SELECT id, user_id, plan, status, starts_at, expires_at
    FROM subscriptions WHERE status='active' AND expires_at > ?
    ORDER BY expires_at DESC LIMIT 500`).bind(now).all();
  return json({ subscriptions: result.results || [] });
}
async function grantExemption(request, env, owner) {
  const body = await readJson(request);
  const uid = String(body.userId || "").trim();
  const reason = String(body.reason || "").trim();
  const permanent = body.permanent === true;
  const days = Number(body.days);
  if (!validUid(uid)) return json({ error: "Enter a valid user UID." }, 400);
  if (!reason || reason.length > 300) return json({ error: "Reason is required (maximum 300 characters)." }, 400);
  let expiresAt = null;
  if (!permanent) {
    if (!Number.isInteger(days) || days < 1 || days > 3650) return json({ error: "Duration must be between 1 and 3650 days." }, 400);
    expiresAt = new Date(Date.now() + days * 86400000).toISOString();
  }
  await env.DB.prepare(`INSERT INTO ad_exemptions (user_id, reason, granted_by, granted_at, expires_at, active)
    VALUES (?, ?, ?, ?, ?, 1)
    ON CONFLICT(user_id) DO UPDATE SET reason=excluded.reason, granted_by=excluded.granted_by,
    granted_at=excluded.granted_at, expires_at=excluded.expires_at, active=1`)
    .bind(uid, reason, owner.uid, new Date().toISOString(), expiresAt).run();
  return json({ success: true, userId: uid, permanent, expiresAt });
}
async function revokeExemption(request, env) {
  const body = await readJson(request);
  const uid = String(body.userId || "").trim();
  if (!validUid(uid)) return json({ error: "Enter a valid user UID." }, 400);
  const result = await env.DB.prepare("UPDATE ad_exemptions SET active=0 WHERE user_id=? AND active=1").bind(uid).run();
  return json({ success: true, revoked: (result.meta?.changes || 0) > 0 });
}
async function listExemptions(env) {
  const result = await env.DB.prepare(`SELECT user_id, reason, granted_by, granted_at, expires_at, active
    FROM ad_exemptions WHERE active=1 AND (expires_at IS NULL OR expires_at > ?)
    ORDER BY granted_at DESC LIMIT 500`).bind(new Date().toISOString()).all();
  return json({ exemptions: result.results || [] });
}
// Best-effort rate limit per client IP (kept in memory of each Worker instance).
// For a hard limit also add a Cloudflare Rate Limiting rule in the dashboard.
const RATE_LIMIT_MAX = 60;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const rateBuckets = new Map();
function isRateLimited(request) {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const now = Date.now();
  if (rateBuckets.size > 5000) for (const [key, bucket] of rateBuckets) if (bucket.resetAt <= now) rateBuckets.delete(key);
  let bucket = rateBuckets.get(ip);
  if (!bucket || bucket.resetAt <= now) { bucket = { count: 0, resetAt: now + RATE_LIMIT_WINDOW_MS }; rateBuckets.set(ip, bucket); }
  bucket.count += 1;
  return bucket.count > RATE_LIMIT_MAX ? Math.ceil((bucket.resetAt - now) / 1000) : 0;
}
export default {
  async fetch(request, env) {
    const headers = corsHeaders(request);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    const retryAfter = isRateLimited(request);
    if (retryAfter) return json({ error: "Too many requests. Try again shortly." }, 429, { ...headers, "Retry-After": String(retryAfter) });
    try {
      const path = new URL(request.url).pathname;
      let response;
      if (request.method === "GET" && path === "/") return json({ service: "Fantzawya Payments API", status: "online", version: 3 }, 200, headers);
else if (request.method === "GET" && path === "/api/me/status") {
        const user = await verifyFirebaseUser(request, env);
        response = json({ success: true, ...(await getAdFreeStatus(user.uid, env)) });
      } else if (request.method === "POST" && path === "/api/me/erase") {
        const eraseUser = await verifyFirebaseUser(request, env);
        response = await eraseMyPremiumData(env, eraseUser.uid);
      } else if (request.method === "POST" && path === "/api/premium/badges") {
        await verifyFirebaseUser(request, env);
        response = await listPremiumAmong(request, env);
      } else if (request.method === "GET" && path === "/api/admin/subscriptions") {
        await requireOwner(request, env);
        response = await listPremiumSubscriptions(env);
      } else if (request.method === "POST" && path === "/api/admin/subscriptions/grant") {
        const owner = await requireOwner(request, env);
        response = await grantManualPremium(request, env, owner);
      } else if (request.method === "POST" && path === "/api/admin/subscriptions/revoke") {
        await requireOwner(request, env);
        response = await revokeManualPremium(request, env);
      } else if (request.method === "GET" && path === "/api/admin/exemptions") {
        await requireOwner(request, env);
        response = await listExemptions(env);
      } else if (request.method === "POST" && path === "/api/admin/exemptions/grant") {
        const owner = await requireOwner(request, env);
        response = await grantExemption(request, env, owner);
      } else if (request.method === "POST" && path === "/api/admin/exemptions/revoke") {
        await requireOwner(request, env);
        response = await revokeExemption(request, env);
      } else {
        response = json({ error: "Not found" }, 404);
      }
      return new Response(response.body, { status: response.status, headers: { ...Object.fromEntries(response.headers), ...headers } });
    } catch (error) {
      const message = error.message || "SERVER_ERROR";
      const status = message === "AUTH_REQUIRED" || message === "INVALID_AUTH" ? 401 :
        message === "OWNER_ONLY" ? 403 : message === "INVALID_JSON" ? 400 : 500;
      const publicMessage = {
        AUTH_REQUIRED: "Please sign in first.", INVALID_AUTH: "Your login session is invalid. Sign in again.",
        OWNER_ONLY: "Only the owner can perform this action.", INVALID_JSON: "Invalid JSON request."
      }[message] || "Server error.";
      if (status === 500) console.error("Payments Worker error:", error);
      return json({ error: publicMessage }, status, headers);
    }
  }
};