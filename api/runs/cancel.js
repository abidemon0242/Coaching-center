const {
  UUID_PATTERN,
  body,
  json,
  sameOrigin,
  requireAuth,
  serverConfig,
  configErrorMessage,
  apiHeaders,
  readError
} = require("../../lib/security.js");

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return json(res, 405, { ok: false, error: "Method not allowed." });
  if (!sameOrigin(req)) return json(res, 403, { ok: false, error: "Request origin rejected." });
  if (!requireAuth(req, res)) return;

  const config = serverConfig();
  if (!config.ok) return json(res, 503, { ok: false, error: configErrorMessage(config.reason) });

  let input;
  try { input = await body(req); } catch { return json(res, 400, { ok: false, error: "Invalid request body." }); }
  const threadId = typeof input.threadId === "string" ? input.threadId.trim() : "";
  let runId = typeof input.runId === "string" ? input.runId.trim() : "";
  if (!UUID_PATTERN.test(threadId)) {
    return json(res, 400, { ok: false, error: "Invalid conversation identifier." });
  }
  if (runId && !UUID_PATTERN.test(runId)) {
    return json(res, 400, { ok: false, error: "Invalid run identifier." });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);

  try {
    if (!runId) {
      const listResp = await fetch(config.base + "/threads/" + encodeURIComponent(threadId) + "/runs?limit=5", {
        headers: apiHeaders(config.token, false),
        redirect: "manual",
        signal: controller.signal
      });
      if (listResp.ok && listResp.status < 300) {
        const runs = await listResp.json();
        const active = Array.isArray(runs)
          ? runs.find((item) => item && ["pending", "running"].includes(String(item.status || "").toLowerCase()))
          : null;
        if (active && typeof active.run_id === "string" && UUID_PATTERN.test(active.run_id)) {
          runId = active.run_id;
        }
      }
    }

    if (!runId) {
      return json(res, 200, { ok: true, cancelled: false, message: "No active run was found to cancel." });
    }

    const cancelResp = await fetch(
      config.base + "/threads/" + encodeURIComponent(threadId) + "/runs/" + encodeURIComponent(runId) + "/cancel",
      {
        method: "POST",
        headers: apiHeaders(config.token),
        body: JSON.stringify({ wait: 0, action: "interrupt" }),
        redirect: "manual",
        signal: controller.signal
      }
    );
    if (!cancelResp.ok && cancelResp.status !== 204 && cancelResp.status !== 404) {
      const detail = await readError(cancelResp);
      return json(res, 502, { ok: false, error: "Could not cancel the active run.", detail });
    }

    return json(res, 200, { ok: true, cancelled: true, runId, message: "Cancellation requested." });
  } catch (error) {
    const timedOut = error && error.name === "AbortError";
    return json(res, timedOut ? 504 : 502, {
      ok: false,
      error: timedOut ? "Cancel request timed out." : "Could not reach Decepticon to cancel the run."
    });
  } finally {
    clearTimeout(timeout);
  }
};
