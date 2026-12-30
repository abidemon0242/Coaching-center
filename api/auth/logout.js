const { json, sameOrigin, clearSession } = require("../../../lib/security.js");

module.exports = function handler(req, res) {
  if (req.method !== "POST") return json(res, 405, { ok: false, error: "Method not allowed." });
  if (!sameOrigin(req)) return json(res, 403, { ok: false, error: "Request origin rejected." });
  clearSession(res);
  return json(res, 200, { ok: true });
};
