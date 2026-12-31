const crypto = require("node:crypto");

const COOKIE = "dc_site_session";
const SESSION_SECONDS = 6 * 60 * 60;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ASSISTANT_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;
const ENGAGEMENT_PATTERN = /^[a-zA-Z0-9 ._-]{0,120}$/;
const WORKFLOW_PATTERN = /^[a-zA-Z0-9._-]{0,80}$/;
const MODEL_PROFILE_PATTERN = /^[a-zA-Z0-9._:/-]{0,80}$/;

const loginAttempts = new Map();

function json(res, status, data) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(JSON.stringify(data));
}

async function body(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") return req.body ? JSON.parse(req.body) : {};
  const chunks = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk));
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : {};
}

function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const host = req.headers["x-forwarded-host"] || req.headers.host;
    return new URL(origin).host === host;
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
  const payload = Buffer.from(JSON.stringify({ exp: Date.now() + SESSION_SECONDS * 1000 })).toString("base64url");
  const value = payload + "." + signature(payload, secret);
  const secure = process.env.NODE_ENV === "production" || process.env.VERCEL === "1" ? "; Secure" : "";
  res.setHeader("Set-Cookie", COOKIE + "=" + value + "; Path=/; HttpOnly; SameSite=Strict; Max-Age=" + SESSION_SECONDS + secure);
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
  const item = loginAttempts.get(ip);
  if (!item || now - item.started > 10 * 60 * 1000) {
    loginAttempts.set(ip, { started: now, count: 0 });
    return { allowed: true, ip };
  }
  return { allowed: item.count < 10, ip };
}

function failedLogin(ip) {
  const item = loginAttempts.get(ip) || { started: Date.now(), count: 0 };
  item.count += 1;
  loginAttempts.set(ip, item);
}

function clearLoginAttempts(ip) {
  loginAttempts.delete(ip);
}

function serverConfig() {
  const raw = (process.env.DECEPTICON_SERVER_URL || "").trim();
  const token = (process.env.DECEPTICON_SERVER_TOKEN || process.env.DECEPTICON_QUANTUM_REMOTE_API_TOKEN || "").trim();
  if (!raw || !token) return { ok: false, reason: "missing" };
  try {
    const parsed = new URL(raw);
    const local = ["localhost", "127.0.0.1", "::1"].includes(parsed.hostname);
    if (parsed.username || parsed.password || parsed.search || parsed.hash) {
      return { ok: false, reason: "invalid_url" };
    }
    if (parsed.protocol !== "https:" && !(local && parsed.protocol === "http:")) {
      return { ok: false, reason: "https_required" };
    }
    const base = parsed.origin + parsed.pathname.replace(/\/+$/, "");
    return { ok: true, base, token };
  } catch {
    return { ok: false, reason: "invalid_url" };
  }
}

function configErrorMessage(reason) {
  if (reason === "https_required") return "DECEPTICON_SERVER_URL must use HTTPS (HTTP is only allowed for localhost).";
  if (reason === "invalid_url") return "DECEPTICON_SERVER_URL is not a valid base URL (remove credentials, query strings, and fragments).";
  return "The website is ready, but DECEPTICON_SERVER_URL and DECEPTICON_SERVER_TOKEN are not configured yet.";
}

function apiHeaders(token, includeJson = true) {
  const headers = { "x-api-key": token };
  if (includeJson) headers["Content-Type"] = "application/json";
  return headers;
}

function redactSecrets(text) {
  return String(text || "")
    .replace(/(authorization\s*:\s*bearer\s+)[^\s,;"]+/ig, "$1[redacted]")
    .replace(/(bearer\s+)[A-Za-z0-9._~+/=-]{12,}/ig, "$1[redacted]")
    .replace(/(x-api-key|api[_-]?key|token|password|secret)(\s*[:=]\s*)[^\s,;"]+/ig, "$1$2[redacted]");
}

async function readError(response, maxLen = 500) {
  try {
    const value = await response.text();
    return redactSecrets(value.slice(0, 1200)).slice(0, maxLen);
  } catch {
    return "";
  }
}

function validateAssistantId(value) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  return ASSISTANT_PATTERN.test(trimmed) ? trimmed : "";
}

function validateEngagementName(value) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  return ENGAGEMENT_PATTERN.test(trimmed) ? trimmed : null;
}

function validateWorkspacePath(value) {
  if (typeof value !== "string") return "/workspace";
  const trimmed = value.trim();
  if (!trimmed) return "/workspace";
  if (!trimmed.startsWith("/workspace") || trimmed.includes("..") || trimmed.includes("\0") || /[\r\n]/.test(trimmed)) {
    return null;
  }
  if (trimmed.length > 240) return null;
  return trimmed;
}

function validateWorkflowId(value) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  return WORKFLOW_PATTERN.test(trimmed) ? trimmed : null;
}

function validateModelProfile(value) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  return MODEL_PROFILE_PATTERN.test(trimmed) ? trimmed : null;
}

module.exports = {
  UUID_PATTERN,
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
  clearLoginAttempts,
  serverConfig,
  configErrorMessage,
  apiHeaders,
  redactSecrets,
  readError,
  validateAssistantId,
  validateEngagementName,
  validateWorkspacePath,
  validateWorkflowId,
  validateModelProfile
};
