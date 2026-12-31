const crypto = require("node:crypto");

const COOKIE = "dc_site_session";
const SESSION_SECONDS = 6 * 60 * 60;
const MAX_BODY_BYTES = 16 * 1024;
const LOGIN_WINDOW_MS = 10 * 60 * 1000;
const MAX_LOGIN_ATTEMPTS = 10;
const MAX_TRACKED_IPS = 5000;
const loginAttempts = new Map();

function json(res, status, data) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(JSON.stringify(data));
}

async function body(req, maxBytes = MAX_BODY_BYTES) {
  if (req.body && typeof req.body === "object") {
    const encoded = JSON.stringify(req.body);
    if (Buffer.byteLength(encoded, "utf8") > maxBytes) {
      throw new RangeError("Request body is too large.");
    }
    return req.body;
  }

  if (typeof req.body === "string") {
    if (Buffer.byteLength(req.body, "utf8") > maxBytes) {
      throw new RangeError("Request body is too large.");
    }
    return req.body ? JSON.parse(req.body) : {};
  }

  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.from(chunk);
    size += buffer.length;
    if (size > maxBytes) {
      throw new RangeError("Request body is too large.");
    }
    chunks.push(buffer);
  }

  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : {};
}

function sameOrigin(req) {
  const headers = req.headers || {};
  const origin = headers.origin;
  const host = String(headers["x-forwarded-host"] || headers.host || "")
    .split(",")[0]
    .trim();

  if (!origin || !host) return false;

  try {
    const hostUrl = new URL("https://" + host);
    const hostname = hostUrl.hostname.toLowerCase();
    const isLocal = ["localhost", "127.0.0.1", "[::1]", "::1"].includes(hostname);
    const forwardedProto = String(headers["x-forwarded-proto"] || "")
      .split(",")[0]
      .trim()
      .toLowerCase();
    const protocol = forwardedProto || (req.socket?.encrypted || !isLocal ? "https" : "http");

    if (protocol !== "http" && protocol !== "https") return false;

    const expectedOrigin = new URL(protocol + "://" + host).origin;
    return new URL(origin).origin === expectedOrigin;
  } catch {
    return false;
  }
}

function getSecret() {
  const value = process.env.SESSION_SIGNING_SECRET || "";
  return value.length >= 32 ? value : null;
}

function signature(payload, secret) {
  return crypto.createHmac("sha256", secret).update(payload).digest("base64url");
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function cookieValue(req) {
  const raw = req.headers.cookie || "";
  for (const item of raw.split(";")) {
    const index = item.indexOf("=");
    if (index < 0) continue;
    if (item.slice(0, index).trim() === COOKIE) return item.slice(index + 1).trim();
  }
  return "";
}

function validSession(req) {
  const secret = getSecret();
  if (!secret) return false;

  const value = cookieValue(req);
  const pieces = value.split(".");
  if (pieces.length !== 2) return false;

  const expected = signature(pieces[0], secret);
  if (!safeEqual(pieces[1], expected)) return false;

  try {
    const payload = JSON.parse(Buffer.from(pieces[0], "base64url").toString("utf8"));
    return Number.isFinite(payload.exp) && payload.exp > Date.now();
  } catch {
    return false;
  }
}

function setSession(res) {
  const secret = getSecret();
  if (!secret) throw new Error("SESSION_SIGNING_SECRET is not configured.");

  const payload = Buffer.from(JSON.stringify({
    exp: Date.now() + SESSION_SECONDS * 1000
  })).toString("base64url");
  const value = payload + "." + signature(payload, secret);
  const secure = process.env.NODE_ENV === "production" || process.env.VERCEL === "1" ? "; Secure" : "";

  res.setHeader(
    "Set-Cookie",
    COOKIE + "=" + value + "; Path=/; HttpOnly; SameSite=Strict; Max-Age=" + SESSION_SECONDS + secure
  );
}

function clearSession(res) {
  const secure = process.env.NODE_ENV === "production" || process.env.VERCEL === "1" ? "; Secure" : "";
  res.setHeader("Set-Cookie", COOKIE + "=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0" + secure);
}

function requireAuth(req, res) {
  if (!validSession(req)) {
    json(res, 401, { ok: false, error: "Sign in to continue." });
    return false;
  }
  return true;
}

function clientIp(req) {
  return String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "unknown")
    .split(",")[0]
    .trim();
}

function loginAllowed(req) {
  const ip = clientIp(req);
  const now = Date.now();

  for (const [key, item] of loginAttempts) {
    if (now - item.started > LOGIN_WINDOW_MS) loginAttempts.delete(key);
  }

  const item = loginAttempts.get(ip);
  if (!item || now - item.started > LOGIN_WINDOW_MS) {
    if (loginAttempts.size >= MAX_TRACKED_IPS) {
      const oldestKey = loginAttempts.keys().next().value;
      if (oldestKey !== undefined) loginAttempts.delete(oldestKey);
    }
    loginAttempts.set(ip, { started: now, count: 0 });
    return { allowed: true, ip };
  }

  return { allowed: item.count < MAX_LOGIN_ATTEMPTS, ip };
}

function failedLogin(ip) {
  const item = loginAttempts.get(ip) || { started: Date.now(), count: 0 };
  item.count += 1;
  loginAttempts.set(ip, item);

  if (loginAttempts.size > MAX_TRACKED_IPS) {
    const oldestKey = loginAttempts.keys().next().value;
    if (oldestKey !== undefined) loginAttempts.delete(oldestKey);
  }
}

function clearLoginAttempts(ip) {
  loginAttempts.delete(ip);
}

module.exports = {
  body,
  json,
  sameOrigin,
  safeEqual,
  setSession,
  clearSession,
  validSession,
  requireAuth,
  loginAllowed,
  failedLogin,
  clearLoginAttempts
};
