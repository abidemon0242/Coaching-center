const {
  body,
  json,
  sameOrigin,
  safeEqual,
  setSession,
  loginAllowed,
  failedLogin,
  clearLoginAttempts
} = require("../../lib/security.js");

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    return json(res, 405, { ok: false, error: "Method not allowed." });
  }
  if (!sameOrigin(req)) {
    return json(res, 403, { ok: false, error: "Request origin rejected." });
  }

  const limit = loginAllowed(req);
  if (!limit.allowed) {
    return json(res, 429, { ok: false, error: "Too many sign-in attempts. Try again later." });
  }

  const expected = process.env.SITE_ACCESS_PASSWORD || "";
  const configured = process.env.SESSION_SIGNING_SECRET || "";
  if (expected.length < 16 || configured.length < 32) {
    return json(res, 503, { ok: false, error: "Site access is not configured by the owner yet." });
  }

  let input;
  try {
    input = await body(req);
  } catch {
    return json(res, 400, { ok: false, error: "Invalid request." });
  }

  const password = typeof input.password === "string" ? input.password : "";
  if (!safeEqual(password, expected)) {
    failedLogin(limit.ip);
    return json(res, 401, { ok: false, error: "Incorrect password." });
  }

  try {
    setSession(res);
    clearLoginAttempts(limit.ip);
    return json(res, 200, { ok: true });
  } catch {
    return json(res, 503, { ok: false, error: "Session service is unavailable." });
  }
};
