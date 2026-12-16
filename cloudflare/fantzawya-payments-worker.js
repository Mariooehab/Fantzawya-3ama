const ALLOWED_ORIGINS = new Set([
  "https://fantzawaya3ama.site",
  "https://www.fantzawaya3ama.site",
  "https://mariooehab.github.io",
  "http://localhost:5500",
  "http://127.0.0.1:5500"
]);
const MONTHLY_AMOUNT = 1900;
const MONTHLY_DAYS = 30;
const HMAC_FIELDS = [
  "amount_cents", "created_at", "currency", "error_occured",
  "has_parent_transaction", "id", "integration_id", "is_3d_secure",
  "is_auth", "is_capture", "is_refunded", "is_standalone_payment",
  "is_voided", "order.id", "owner", "pending", "source_data.pan",
  "source_data.sub_type", "source_data.type", "success"
];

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
async function createPayment(request, env, user) {
  if (!env.PAYMOB_SECRET_KEY || !env.PAYMOB_PUBLIC_KEY || !env.PAYMOB_INTEGRATION_ID) {
    return json({ error: "Paymob credentials are incomplete in Worker settings." }, 503);
  }
  const body = await readJson(request);
  if (body.plan !== "monthly") return json({ error: "This subscription plan is not available." }, 400);
  const phone = String(body.phone || "").trim();
  if (!/^\+?[0-9\s()-]{8,20}$/.test(phone)) return json({ error: "Enter a valid phone number." }, 400);
  if (!user.email) return json({ error: "Your account needs an email address to pay." }, 400);

  const orderId = "FZ-" + crypto.randomUUID();
  await env.DB.prepare(`INSERT INTO payment_orders (id, user_id, plan, amount, currency, status)
    VALUES (?, ?, 'monthly', ?, 'EGP', 'pending')`).bind(orderId, user.uid, MONTHLY_AMOUNT).run();

  const nameParts = (user.displayName || "Fantzawya Member").trim().split(/\s+/);
  const firstName = String(nameParts.shift() || "Fantzawya").slice(0, 50);
  const lastName = String(nameParts.join(" ") || "Member").slice(0, 50);
  const payload = {
    amount: MONTHLY_AMOUNT,
    currency: "EGP",
    payment_methods: [...new Set([env.PAYMOB_INTEGRATION_ID, env.PAYMOB_WALLET_INTEGRATION_ID].filter(Boolean).map(Number).filter(Number.isSafeInteger))],
    items: [{ name: "Fantzawya Premium - Monthly", amount: MONTHLY_AMOUNT, description: "One month ad-free Premium subscription", quantity: 1 }],
    billing_data: {
      apartment: "NA", first_name: firstName, last_name: lastName, street: "NA",
      building: "NA", phone_number: phone, city: "Cairo", country: "EG",
      email: user.email, floor: "NA", state: "Cairo"
    },
    special_reference: orderId,
    expiration: 3600,
    notification_url: "https://fantzawya-payments.01283618091mahmoud.workers.dev/api/paymob/webhook",
    redirection_url: "https://fantzawaya3ama.site/#profile"
  };
  let paymobResponse, result;
  try {
    paymobResponse = await fetch("https://accept.paymob.com/v1/intention/", {
      method: "POST",
      headers: { "Authorization": "Token " + env.PAYMOB_SECRET_KEY, "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    result = await paymobResponse.json();
  } catch (error) {
    console.error("Paymob intention request failed:", error);
    return json({ error: "Could not connect to Paymob. Try again shortly." }, 502);
  }
  if (!paymobResponse.ok || !result.client_secret || !result.intention_order_id) {
    console.error("Paymob intention rejected:", paymobResponse.status, result);
    return json({ error: result.detail || "Paymob could not create this payment. Check the integration ID and test credentials." }, 502);
  }
  await env.DB.prepare("UPDATE payment_orders SET provider_order_id = ? WHERE id = ?")
    .bind(String(result.intention_order_id), orderId).run();
  const checkoutUrl = "https://accept.paymob.com/unifiedcheckout/?publicKey=" +
    encodeURIComponent(env.PAYMOB_PUBLIC_KEY) + "&clientSecret=" + encodeURIComponent(result.client_secret);
  return json({ success: true, checkoutUrl, orderReference: orderId });
}
function readPath(obj, path) {
  return path.split(".").reduce((value, key) => value && typeof value === "object" ? value[key] : undefined, obj);
}
function hmacValue(value) {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "true" : "false";
  return String(value);
}
function bytesToHex(bytes) {
  return [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, "0")).join("");
}
async function verifyPaymobHmac(obj, supplied, secret) {
  if (!supplied || !secret) return false;
  const message = HMAC_FIELDS.map(field => hmacValue(readPath(obj, field))).join("");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-512" }, false, ["sign"]);
  const signature = bytesToHex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message)));
  const a = signature.toLowerCase(), b = String(supplied).toLowerCase();
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
async function processPaymobWebhook(request, env) {
  const url = new URL(request.url);
  const raw = await request.text();
  let body;
  try { body = JSON.parse(raw); } catch { return json({ error: "Invalid callback body." }, 400); }
  const obj = body.obj || body;
  const suppliedHmac = url.searchParams.get("hmac") || body.hmac;
  if (!await verifyPaymobHmac(obj, suppliedHmac, env.PAYMOB_HMAC_SECRET)) {
    return json({ error: "Invalid Paymob signature." }, 401);
  }
  if (body.type && body.type !== "TRANSACTION") return json({ received: true, ignored: true });
  const transactionId = String(obj.id || "");
  const providerOrderId = String(obj.order?.id || "");
  if (!transactionId || !providerOrderId) return json({ error: "Missing transaction/order ID." }, 400);

  const order = await env.DB.prepare(`SELECT id, user_id, plan, amount, currency, status
    FROM payment_orders WHERE provider_order_id = ? LIMIT 1`).bind(providerOrderId).first();
  if (!order) return json({ error: "Order not found." }, 404);
  if (order.status !== "pending") return json({ received: true, alreadyProcessed: true });

  const amount = Number(obj.amount_cents);
  const allowedIntegrationIds = [env.PAYMOB_INTEGRATION_ID, env.PAYMOB_WALLET_INTEGRATION_ID]
    .filter(Boolean).map(Number).filter(Number.isSafeInteger);
  const integrationMatches = allowedIntegrationIds.includes(Number(obj.integration_id));
  const isPaid = obj.success === true && obj.pending === false && obj.is_refunded !== true &&
    obj.is_voided !== true && obj.currency === "EGP" && amount === Number(order.amount) &&
    order.currency === "EGP" && integrationMatches;

  const existingEvent = await env.DB.prepare("SELECT id FROM webhook_events WHERE id = ?").bind(transactionId).first();
  if (existingEvent) return json({ received: true, duplicate: true });

  await env.DB.prepare("INSERT INTO webhook_events (id, processed) VALUES (?, 0)").bind(transactionId).run();
  if (!isPaid) {
    await env.DB.prepare("UPDATE payment_orders SET status = 'failed', transaction_id = ? WHERE id = ? AND status = 'pending'")
      .bind(transactionId, order.id).run();
    await env.DB.prepare("UPDATE webhook_events SET processed = 1 WHERE id = ?").bind(transactionId).run();
    return json({ received: true, paid: false });
  }

  const now = new Date();
  const previous = await env.DB.prepare(`SELECT expires_at FROM subscriptions
    WHERE user_id = ? AND status = 'active' AND expires_at > ?
    ORDER BY expires_at DESC LIMIT 1`).bind(order.user_id, now.toISOString()).first();
  const start = previous ? new Date(previous.expires_at) : now;
  const expires = new Date(start.getTime() + MONTHLY_DAYS * 86400000);
  const subId = "sub_" + order.id;

  await env.DB.batch([
    env.DB.prepare("UPDATE payment_orders SET status = 'paid', transaction_id = ? WHERE id = ? AND status = 'pending'")
      .bind(transactionId, order.id),
    env.DB.prepare(`INSERT INTO subscriptions (id, user_id, plan, status, amount, currency, starts_at, expires_at)
      VALUES (?, ?, 'monthly', 'active', ?, 'EGP', ?, ?)
      ON CONFLICT(id) DO UPDATE SET status = 'active', starts_at = excluded.starts_at, expires_at = excluded.expires_at`)
      .bind(subId, order.user_id, order.amount, start.toISOString(), expires.toISOString()),
    env.DB.prepare("UPDATE webhook_events SET processed = 1 WHERE id = ?").bind(transactionId)
  ]);
  return json({ received: true, paid: true });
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
  await env.DB.prepare(`INSERT INTO subscriptions
    (id, user_id, plan, status, amount, currency, starts_at, expires_at)
    VALUES (?, ?, 'manual', 'active', 0, 'EGP', ?, ?)`)
    .bind(id, uid, startsAt.toISOString(), expiresAt.toISOString()).run();
  return json({ success: true, userId: uid, startsAt: startsAt.toISOString(), expiresAt: expiresAt.toISOString() });
}
async function revokeManualPremium(request, env) {
  const body = await readJson(request);
  const uid = String(body.userId || "").trim();
  if (!validUid(uid)) return json({ error: "Enter a valid user UID." }, 400);
  const result = await env.DB.prepare("UPDATE subscriptions SET status='cancelled' WHERE user_id=? AND status='active' AND plan='manual'")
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
export default {
  async fetch(request, env) {
    const headers = corsHeaders(request);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    try {
      const path = new URL(request.url).pathname;
      let response;
      if (request.method === "GET" && path === "/") return json({ service: "Fantzawya Payments API", status: "online", version: 2 }, 200, headers);
      if (request.method === "POST" && path === "/api/paymob/webhook") {
        response = await processPaymobWebhook(request, env);
      } else if (request.method === "POST" && path === "/api/create-payment") {
        const user = await verifyFirebaseUser(request, env);
        response = await createPayment(request, env, user);
      } else if (request.method === "GET" && path === "/api/me/status") {
        const user = await verifyFirebaseUser(request, env);
        response = json({ success: true, ...(await getAdFreeStatus(user.uid, env)) });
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