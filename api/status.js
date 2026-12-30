const { json, requireAuth, sameOrigin, serverConfig, apiHeaders } = require("../lib/security.js");

module.exports = async function handler(req, res) {
  if (req.method !== "GET") return json(res, 405, { ok: false, error: "Method not allowed." });
  if (!requireAuth(req, res)) return;
  const config = serverConfig();
  if (!config.ok) {
    return json(res, 200, {
      ok: true,
      state: "not_configured",
      message: "The website is ready, but a Decepticon server has not been connected."
    });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const health = await fetch(config.base + "/ok", {
      headers: { "x-api-key": config.token },
      redirect: "manual",
      signal: controller.signal
    });
    if (!health.ok || health.status >= 300) {
      return json(res, 200, { ok: true, state: "offline", message: "The configured Decepticon server did not pass its health check." });
    }

    const response = await fetch(config.base + "/assistants/search", {
      method: "POST",
      headers: apiHeaders(config.token),
      body: JSON.stringify({ graph_id: "decepticon_intake", limit: 10 }),
      redirect: "manual",
      signal: controller.signal
    });
    if (!response.ok || response.status >= 300) {
      return json(res, 200, { ok: true, state: "graph_unavailable", message: "Decepticon is reachable, but its intake assistant could not be verified." });
    }
    const assistants = await response.json();
    const found = Array.isArray(assistants) && assistants.some((item) =>
      item && typeof item === "object" && item.graph_id === "decepticon_intake"
    );
    if (!found) {
      return json(res, 200, { ok: true, state: "graph_unavailable", message: "This Decepticon server does not advertise the no-execution intake assistant. The current-source Quantum server is required." });
    }
    return json(res, 200, {
      ok: true,
      state: "connected",
      assistant: "decepticon_intake",
      message: "Connected to Decepticon intake. This chat does not run scans or execute commands."
    });
  } catch (error) {
    const timedOut = error && error.name === "AbortError";
    return json(res, 200, { ok: true, state: "offline", message: timedOut ? "Decepticon did not respond before the health-check timeout." : "Could not reach the configured Decepticon server." });
  } finally {
    clearTimeout(timeout);
  }
};
