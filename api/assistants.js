const { json, requireAuth, serverConfig, configErrorMessage, apiHeaders, readError } = require("../lib/security.js");

module.exports = async function handler(req, res) {
  if (req.method !== "GET") return json(res, 405, { ok: false, error: "Method not allowed." });
  if (!requireAuth(req, res)) return;

  const config = serverConfig();
  if (!config.ok) return json(res, 503, { ok: false, error: configErrorMessage(config.reason) });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(config.base + "/assistants/search", {
      method: "POST",
      headers: apiHeaders(config.token),
      body: JSON.stringify({ limit: 100 }),
      redirect: "manual",
      signal: controller.signal
    });
    if (!response.ok || response.status >= 300) {
      const detail = await readError(response);
      return json(res, 502, {
        ok: false,
        error: "Could not fetch assistants from Decepticon.",
        detail
      });
    }
    const raw = await response.json();
    const seen = new Set();
    const assistants = [];
    if (Array.isArray(raw)) {
      for (const item of raw) {
        if (!item || typeof item !== "object") continue;
        const graphId = typeof item.graph_id === "string" ? item.graph_id : "";
        const assistantId = typeof item.assistant_id === "string" ? item.assistant_id : graphId;
        const key = graphId || assistantId;
        if (!key || seen.has(key)) continue;
        seen.add(key);
        assistants.push({
          assistant_id: assistantId || key,
          graph_id: graphId || key,
          name: typeof item.name === "string" && item.name.trim() ? item.name.trim() : key,
          description: typeof item.description === "string" ? item.description.trim() : "",
          is_intake: key === "decepticon_intake",
          metadata: item.metadata && typeof item.metadata === "object" ? item.metadata : {}
        });
      }
    }
    assistants.sort((a, b) => {
      if (a.is_intake !== b.is_intake) return a.is_intake ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    return json(res, 200, { ok: true, assistants });
  } catch (error) {
    const timedOut = error && error.name === "AbortError";
    return json(res, timedOut ? 504 : 502, {
      ok: false,
      error: timedOut ? "Timed out fetching assistants from Decepticon." : "Failed to connect to Decepticon."
    });
  } finally {
    clearTimeout(timeout);
  }
};
