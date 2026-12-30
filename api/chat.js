const { body, json, sameOrigin, requireAuth, serverConfig, apiHeaders } = require("../lib/security.js");

const ASSISTANT = "decepticon_intake";
const THREAD_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function readError(response) {
  try {
    const value = await response.text();
    return value.slice(0, 1000);
  } catch {
    return "";
  }
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return json(res, 405, { ok: false, error: "Method not allowed." });
  if (!sameOrigin(req)) return json(res, 403, { ok: false, error: "Request origin rejected." });
  if (!requireAuth(req, res)) return;

  const config = serverConfig();
  if (!config.ok) return json(res, 503, { ok: false, error: "Decepticon server is not configured yet." });

  let input;
  try { input = await body(req); } catch { return json(res, 400, { ok: false, error: "Invalid request body." }); }
  const message = typeof input.message === "string" ? input.message.trim() : "";
  let threadId = typeof input.threadId === "string" ? input.threadId : "";
  if (!message || message.length > 8000) {
    return json(res, 400, { ok: false, error: "Enter a message between 1 and 8,000 characters." });
  }
  if (threadId && !THREAD_PATTERN.test(threadId)) {
    return json(res, 400, { ok: false, error: "Invalid conversation identifier." });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 240000);
  const headers = apiHeaders(config.token);

  try {
    if (!threadId) {
      const created = await fetch(config.base + "/threads", {
        method: "POST",
        headers,
        body: JSON.stringify({
          metadata: {
            assistantId: ASSISTANT,
            title: message.slice(0, 90),
            lastUsed: new Date().toISOString(),
            engagement_name: "",
            workspace_path: "/workspace"
          }
        }),
        redirect: "manual",
        signal: controller.signal
      });
      if (!created.ok || created.status >= 300) {
        return json(res, 502, { ok: false, error: "Decepticon could not create a conversation. Check its server version and configuration." });
      }
      const createdData = await created.json();
      threadId = createdData && typeof createdData.thread_id === "string" ? createdData.thread_id : "";
      if (!THREAD_PATTERN.test(threadId)) {
        return json(res, 502, { ok: false, error: "Decepticon returned an invalid conversation identifier." });
      }
    } else {
      const existing = await fetch(config.base + "/threads/" + encodeURIComponent(threadId), {
        headers: { "x-api-key": config.token },
        redirect: "manual",
        signal: controller.signal
      });
      if (!existing.ok || existing.status >= 300) {
        return json(res, 404, { ok: false, error: "Conversation not found on the connected Decepticon server. Start a new chat." });
      }
      const saved = await existing.json();
      const metadata = saved && saved.metadata && typeof saved.metadata === "object" ? saved.metadata : {};
      if (metadata.assistantId !== ASSISTANT || metadata.engagement_name !== "" || metadata.workspace_path !== "/workspace") {
        return json(res, 403, { ok: false, error: "This conversation is not an eligible Decepticon intake session." });
      }
    }

    const upstream = await fetch(config.base + "/threads/" + encodeURIComponent(threadId) + "/runs/stream", {
      method: "POST",
      headers,
      body: JSON.stringify({
        assistant_id: ASSISTANT,
        input: { messages: [{ role: "user", content: message }] },
        stream_mode: ["values", "messages", "updates", "custom"],
        stream_subgraphs: true,
        stream_resumable: true
      }),
      redirect: "manual",
      signal: controller.signal
    });

    if (!upstream.ok || upstream.status >= 300 || !upstream.body) {
      const detail = await readError(upstream);
      return json(res, 502, {
        ok: false,
        error: "Decepticon rejected the chat request. Verify that the intake graph is available.",
        detail: detail.replace(/(api[_-]?key|token|password)\s*[:=]\s*[^\s,;]+/ig, "$1=[redacted]").slice(0, 500)
      });
    }

    res.statusCode = 200;
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.setHeader("X-Decepticon-Thread-Id", threadId);
    res.setHeader("X-Content-Type-Options", "nosniff");

    const reader = upstream.body.getReader();
    while (true) {
      const item = await reader.read();
      if (item.done) break;
      if (!res.destroyed) {
        if (!res.write(Buffer.from(item.value))) {
          await new Promise((resolve) => res.once("drain", resolve));
        }
      }
    }
    if (!res.destroyed) res.end();
  } catch (error) {
    if (!res.headersSent) {
      const timedOut = error && error.name === "AbortError";
      return json(res, timedOut ? 504 : 502, { ok: false, error: timedOut ? "Decepticon took too long to respond." : "The Decepticon connection failed." });
    }
    if (!res.destroyed) res.end();
  } finally {
    clearTimeout(timeout);
  }
};
