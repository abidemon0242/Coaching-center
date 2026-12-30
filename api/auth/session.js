const { json, validSession } = require("../../../lib/security.js");

module.exports = function handler(req, res) {
  if (req.method !== "GET") return json(res, 405, { ok: false, error: "Method not allowed." });
  return json(res, 200, { ok: true, authenticated: validSession(req) });
};
