const { json, requireAuth, serverConfig, configErrorMessage, apiHeaders } = require("../lib/security.js");

function normalizeAssistants(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const output = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const graphId = typeof item.graph_id === "string" ? item.graph_id : "";
    const assistantId = typeof item.assistant_id === "string" ? item.assistant_id : graphId;
    const id = graphId || assistantId;
    if (!id || seen.has(id)) continue;
    seen.add(id);
    output.push({
      assistant_id: assistantId || id,
      graph_id: graphId || id,
      name: typeof item.name === "string" && item.name.trim() ? item.name.trim() : id,
      description: typeof item.description === "string" ? item.description.trim() : "",
      is_intake: (graphId || id) === "decepticon_intake"
    });
  }
  return output.sort((a, b) => {
    if (a.is_intake !== b.is_intake) return a.is_intake ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET") return json(res, 405, { ok: false, error: "Method not allowed." });
  if (!requireAuth(req, res)) return;

  const config = serverConfig();
  if (!config.ok) {
    return json(res, 200, {
      ok: true,
      state: "not_configured",
      assistants: [],
      message: configErrorMessage(config.reason)
    });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const health = await fetch(config.base + "/ok", {
      headers: apiHeaders(config.token, false),
      redirect: "manual",
      signal: controller.signal
    });
    if (!health.ok || health.status >= 300) {
      return json(res, 200, {
        ok: true,
        state: "offline",
        assistants: [],
        message: "The configured Decepticon server did not pass its health check (HTTP " + health.status + ")."
      });
    }

    const response = await fetch(config.base + "/assistants/search", {
      method: "POST",
      headers: apiHeaders(config.token),
      body: JSON.stringify({ limit: 100 }),
      redirect: "manual",
      signal: controller.signal
    });
    if (!response.ok || response.status >= 300) {
      return json(res, 200, {
        ok: true,
        state: "graph_unavailable",
        assistants: [],
        message: "Decepticon is reachable, but its assistant catalog could not be queried (HTTP " + response.status + ")."
      });
    }

    const rawAssistants = await response.json();
    const assistants = normalizeAssistants(rawAssistants);
    if (!assistants.length) {
      return json(res, 200, {
        ok: true,
        state: "graph_unavailable",
        assistants: [],
        message: "Decepticon is online, but no assistants or graphs were returned by /assistants/search."
      });
    }

    const hasIntake = assistants.some((item) => item.is_intake);
    const hasExecution = assistants.some((item) => !item.is_intake);
    const defaultAssistant = hasIntake ? "decepticon_intake" : assistants[0].graph_id;

    return json(res, 200, {
      ok: true,
      state: "connected",
      assistant: defaultAssistant,
      assistants,
      capabilities: {
        intake: hasIntake,
        execution: hasExecution,
        count: assistants.length
      },
      server_mode: hasExecution ? "full" : "intake_only",
      message: hasExecution
        ? "Connected to Decepticon (" + assistants.length + " assistants available)."
        : "Connected to Decepticon intake. No additional execution graphs were advertised by this server."
    });
  } catch (error) {
    const timedOut = error && error.name === "AbortError";
    return json(res, 200, {
      ok: true,
      state: "offline",
      assistants: [],
      message: timedOut
        ? "Decepticon did not respond before the health-check timeout."
        : "Could not reach the configured Decepticon server."
    });
  } finally {
    clearTimeout(timeout);
  }
};
