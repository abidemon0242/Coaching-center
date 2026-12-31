const {
  UUID_PATTERN,
  body,
  json,
  sameOrigin,
  requireAuth,
  serverConfig,
  configErrorMessage,
  apiHeaders,
  readError,
  validateAssistantId,
  validateEngagementName,
  validateWorkspacePath,
  validateWorkflowId,
  validateModelProfile
} = require("../lib/security.js");

function parseQuery(req) {
  try {
    return new URL(req.url || "/", "http://localhost").searchParams;
  } catch {
    return new URLSearchParams();
  }
}

function summarizeThread(thread) {
  if (!thread || typeof thread !== "object") return null;
  const metadata = thread.metadata && typeof thread.metadata === "object" ? thread.metadata : {};
  return {
    thread_id: thread.thread_id || "",
    status: thread.status || "idle",
    created_at: thread.created_at || null,
    updated_at: thread.updated_at || null,
    metadata: {
      assistantId: metadata.assistantId || metadata.assistant_id || "decepticon_intake",
      title: typeof metadata.title === "string" ? metadata.title : "",
      engagement_name: typeof metadata.engagement_name === "string" ? metadata.engagement_name : "",
      workspace_path: typeof metadata.workspace_path === "string" ? metadata.workspace_path : "/workspace",
      workflow_id: typeof metadata.workflow_id === "string" ? metadata.workflow_id : "",
      model_profile: typeof metadata.model_profile === "string" ? metadata.model_profile : "",
      lastUsed: metadata.lastUsed || thread.updated_at || thread.created_at || null
    }
  };
}

module.exports = async function handler(req, res) {
  if (!requireAuth(req, res)) return;
  if (req.method !== "GET" && !sameOrigin(req)) {
    return json(res, 403, { ok: false, error: "Request origin rejected." });
  }

  const config = serverConfig();
  if (!config.ok) return json(res, 503, { ok: false, error: configErrorMessage(config.reason) });

  const params = parseQuery(req);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);

  try {
    if (req.method === "GET") {
      const threadId = (params.get("threadId") || "").trim();
      if (threadId) {
        if (!UUID_PATTERN.test(threadId)) {
          return json(res, 400, { ok: false, error: "Invalid conversation identifier." });
        }
        const [metaResp, stateResp] = await Promise.all([
          fetch(config.base + "/threads/" + encodeURIComponent(threadId), {
            headers: apiHeaders(config.token, false),
            redirect: "manual",
            signal: controller.signal
          }),
          fetch(config.base + "/threads/" + encodeURIComponent(threadId) + "/state", {
            headers: apiHeaders(config.token, false),
            redirect: "manual",
            signal: controller.signal
          })
        ]);
        if (!metaResp.ok || metaResp.status >= 300) {
          return json(res, metaResp.status === 404 ? 404 : 502, {
            ok: false,
            error: "Conversation not found on the connected Decepticon server."
          });
        }
        const thread = await metaResp.json();
        const state = stateResp.ok && stateResp.status < 300 ? await stateResp.json() : null;
        return json(res, 200, {
          ok: true,
          thread: summarizeThread(thread),
          state: state && typeof state === "object" ? {
            values: state.values || {},
            next: Array.isArray(state.next) ? state.next : [],
            tasks: Array.isArray(state.tasks) ? state.tasks : [],
            interrupts: Array.isArray(state.interrupts) ? state.interrupts : [],
            checkpoint: state.checkpoint || null
          } : null
        });
      }

      const limit = Math.max(1, Math.min(100, Number.parseInt(params.get("limit") || "40", 10) || 40));
      const offset = Math.max(0, Number.parseInt(params.get("offset") || "0", 10) || 0);
      const response = await fetch(config.base + "/threads/search", {
        method: "POST",
        headers: apiHeaders(config.token),
        body: JSON.stringify({ limit, offset }),
        redirect: "manual",
        signal: controller.signal
      });
      if (!response.ok || response.status >= 300) {
        const detail = await readError(response);
        return json(res, 502, { ok: false, error: "Could not list conversations from Decepticon.", detail });
      }
      const list = await response.json();
      const threads = Array.isArray(list) ? list.map(summarizeThread).filter(Boolean) : [];
      threads.sort((a, b) => {
        const ta = Date.parse(a.metadata.lastUsed || a.updated_at || a.created_at || 0) || 0;
        const tb = Date.parse(b.metadata.lastUsed || b.updated_at || b.created_at || 0) || 0;
        return tb - ta;
      });
      return json(res, 200, { ok: true, threads });
    }

    if (req.method === "POST") {
      let input;
      try { input = await body(req); } catch { return json(res, 400, { ok: false, error: "Invalid request body." }); }
      const assistantId = validateAssistantId(input.assistantId || "decepticon_intake");
      if (!assistantId) return json(res, 400, { ok: false, error: "Invalid assistant identifier." });
      const engagementName = validateEngagementName(input.engagementName || "");
      if (engagementName === null) return json(res, 400, { ok: false, error: "Invalid engagement name." });
      const workspacePath = validateWorkspacePath(input.workspacePath || "");
      if (workspacePath === null) return json(res, 400, { ok: false, error: "Workspace path must start with /workspace." });
      const workflowId = validateWorkflowId(input.workflowId || "");
      if (workflowId === null) return json(res, 400, { ok: false, error: "Invalid workflow identifier." });
      const modelProfile = validateModelProfile(input.modelProfile || "");
      if (modelProfile === null) return json(res, 400, { ok: false, error: "Invalid model profile." });
      const title = typeof input.title === "string" ? input.title.trim().slice(0, 120) : "New session";

      const response = await fetch(config.base + "/threads", {
        method: "POST",
        headers: apiHeaders(config.token),
        body: JSON.stringify({
          metadata: {
            assistantId,
            title: title || "New session",
            lastUsed: new Date().toISOString(),
            engagement_name: engagementName,
            workspace_path: workspacePath,
            workflow_id: workflowId,
            model_profile: modelProfile
          }
        }),
        redirect: "manual",
        signal: controller.signal
      });
      if (!response.ok || response.status >= 300) {
        const detail = await readError(response);
        return json(res, 502, { ok: false, error: "Decepticon could not create the session.", detail });
      }
      const created = await response.json();
      return json(res, 200, { ok: true, thread: summarizeThread(created) });
    }

    if (req.method === "PATCH") {
      let input;
      try { input = await body(req); } catch { return json(res, 400, { ok: false, error: "Invalid request body." }); }
      const threadId = typeof input.threadId === "string" ? input.threadId.trim() : "";
      if (!UUID_PATTERN.test(threadId)) return json(res, 400, { ok: false, error: "Invalid conversation identifier." });

      const metadata = { lastUsed: new Date().toISOString() };
      if (typeof input.title === "string") metadata.title = input.title.trim().slice(0, 120);
      if (typeof input.engagementName === "string") {
        const val = validateEngagementName(input.engagementName);
        if (val === null) return json(res, 400, { ok: false, error: "Invalid engagement name." });
        metadata.engagement_name = val;
      }
      if (typeof input.workspacePath === "string") {
        const val = validateWorkspacePath(input.workspacePath);
        if (val === null) return json(res, 400, { ok: false, error: "Workspace path must start with /workspace." });
        metadata.workspace_path = val;
      }
      if (typeof input.assistantId === "string") {
        const val = validateAssistantId(input.assistantId);
        if (!val) return json(res, 400, { ok: false, error: "Invalid assistant identifier." });
        metadata.assistantId = val;
      }
      if (typeof input.workflowId === "string") {
        const val = validateWorkflowId(input.workflowId);
        if (val === null) return json(res, 400, { ok: false, error: "Invalid workflow identifier." });
        metadata.workflow_id = val;
      }
      if (typeof input.modelProfile === "string") {
        const val = validateModelProfile(input.modelProfile);
        if (val === null) return json(res, 400, { ok: false, error: "Invalid model profile." });
        metadata.model_profile = val;
      }

      const response = await fetch(config.base + "/threads/" + encodeURIComponent(threadId), {
        method: "PATCH",
        headers: apiHeaders(config.token),
        body: JSON.stringify({ metadata }),
        redirect: "manual",
        signal: controller.signal
      });
      if (!response.ok || response.status >= 300) {
        const detail = await readError(response);
        return json(res, 502, { ok: false, error: "Could not update conversation metadata.", detail });
      }
      const updated = await response.json();
      return json(res, 200, { ok: true, thread: summarizeThread(updated) });
    }

    if (req.method === "DELETE") {
      const threadId = (params.get("threadId") || "").trim();
      if (!UUID_PATTERN.test(threadId)) {
        return json(res, 400, { ok: false, error: "Invalid conversation identifier." });
      }
      const response = await fetch(config.base + "/threads/" + encodeURIComponent(threadId), {
        method: "DELETE",
        headers: apiHeaders(config.token, false),
        redirect: "manual",
        signal: controller.signal
      });
      if (!response.ok && response.status !== 204 && response.status !== 404) {
        const detail = await readError(response);
        return json(res, 502, { ok: false, error: "Could not delete conversation on Decepticon.", detail });
      }
      return json(res, 200, { ok: true, deleted: threadId });
    }

    return json(res, 405, { ok: false, error: "Method not allowed." });
  } catch (error) {
    const timedOut = error && error.name === "AbortError";
    return json(res, timedOut ? 504 : 502, {
      ok: false,
      error: timedOut ? "Decepticon thread request timed out." : "The Decepticon connection failed."
    });
  } finally {
    clearTimeout(timeout);
  }
};
