const { json, requireAuth } = require("../../lib/security.js");

module.exports = function handler(req, res) {
  if (req.method !== "GET") {
    return json(res, 405, { ok: false, error: "Method not allowed." });
  }
  if (!requireAuth(req, res)) return;
  return json(res, 200, {
    ok: true,
    configured: Boolean(process.env.AI_PROVIDER_API_KEY && process.env.AI_PROVIDER_MODEL)
  });
};
