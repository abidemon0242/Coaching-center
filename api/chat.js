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

const MAX_MESSAGE_LENGTH = 32000;

function extractRunId(response) {
  const direct = response.headers.get("x-run-id");
  if (direct && UUID_PATTERN.test(direct.trim())) return direct.trim();
  const location = response.headers.get("content-location") || "";
  const match = location.match(/\/runs\/([0-9a-f-]{36})/i);
  return match && UUID_PATTERN.test(match[1]) ? match[1] : "";
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return json(res, 405, { ok: false, error: "Method not allowed." });
  if (!sameOrigin(req)) return json(res, 403, { ok: false, error: "Request origin rejected." });
  if (!requireAuth(req, res)) return;

  const config = serverConfig();
  if (!config.ok) return json(res, 503, { ok: false, error: configErrorMessage(config.reason) });

  let input;
  try { input = await body(req); } catch { return json(res, 400, { ok: false, error: "Invalid request body." }); }

  const message = typeof input.message === "string" ? input.message.trim() : "";
  const hasResume = input.command && typeof input.command === "object" && Object.prototype.hasOwnProperty.call(input.command, "resume");
  let threadId = typeof input.threadId === "string" ? input.threadId.trim() : "";
  const requestedAssistant = validateAssistantId(input.assistantId || "decepticon_intake");
  const engagementName = validateEngagementName(input.engagementName || "");
  const workspacePath = validateWorkspacePath(input.workspacePath || "");
  const workflowId = validateWorkflowId(input.workflowId || "");
  const modelProfile = validateModelProfile(input.modelProfile || "");

  if (!requestedAssistant) {
    return json(res, 400, { ok: false, error: "Invalid assistant identifier." });
  }
  if (engagementName === null) {
    return json(res, 400, { ok: false, error: "Invalid engagement name." });
  }
  if (workspacePath === null) {
    return json(res, 400, { ok: false, error: "Workspace path must start with /workspace." });
  }
  if (workflowId === null) {
    return json(res, 400, { ok: false, error: "Invalid workflow identifier." });
  }
  if (modelProfile === null) {
    return json(res, 400, { ok: false, error: "Invalid model profile." });
  }
  if (!hasResume && (!message || message.length > MAX_MESSAGE_LENGTH)) {
    return json(res, 400, { ok: false, error: "Enter a message between 1 and 32,000 characters." });
  }
  if (threadId && !UUID_PATTERN.test(threadId)) {
    return json(res, 400, { ok: false, error: "Invalid conversation identifier." });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 280000);
  const headers = apiHeaders(config.token);

  const onClose = () => {
    if (!res.writableEnded) controller.abort();
  };
  req.on("close", onClose);

  try {
    let activeAssistant = requestedAssistant;
    let activeEngagement = engagementName;
    let activeWorkspace = workspacePath;
    let activeWorkflow = workflowId;
    let activeModelProfile = modelProfile;

    if (!threadId) {
      const created = await fetch(config.base + "/threads", {
        method: "POST",
        headers,
        body: JSON.stringify({
          metadata: {
            assistantId: activeAssistant,
            title: (message || "Session").slice(0, 90),
            lastUsed: new Date().toISOString(),
            engagement_name: activeEngagement,
            workspace_path: activeWorkspace,
            workflow_id: activeWorkflow,
            model_profile: activeModelProfile
          }
        }),
        redirect: "manual",
        signal: controller.signal
      });
      if (!created.ok || created.status >= 300) {
        const detail = await readError(created);
        return json(res, 502, {
          ok: false,
          error: "Decepticon could not create a conversation. Check its server version and configuration.",
          detail
        });
      }
      const createdData = await created.json();
      threadId = createdData && typeof createdData.thread_id === "string" ? createdData.thread_id : "";
      if (!UUID_PATTERN.test(threadId)) {
        return json(res, 502, { ok: false, error: "Decepticon returned an invalid conversation identifier." });
      }
    } else {
      const existing = await fetch(config.base + "/threads/" + encodeURIComponent(threadId), {
        headers: apiHeaders(config.token, false),
        redirect: "manual",
        signal: controller.signal
      });
      if (!existing.ok || existing.status >= 300) {
        return json(res, 404, { ok: false, error: "Conversation not found on the connected Decepticon server. Start a new chat." });
      }
      const saved = await existing.json();
      const metadata = saved && saved.metadata && typeof saved.metadata === "object" ? saved.metadata : {};
      if (!input.assistantId && typeof metadata.assistantId === "string" && validateAssistantId(metadata.assistantId)) {
        activeAssistant = metadata.assistantId;
      }
      if (!activeEngagement && typeof metadata.engagement_name === "string") {
        activeEngagement = metadata.engagement_name;
      }
      if (activeWorkspace === "/workspace" && typeof metadata.workspace_path === "string" && validateWorkspacePath(metadata.workspace_path)) {
        activeWorkspace = metadata.workspace_path;
      }
      if (!activeWorkflow && typeof metadata.workflow_id === "string") {
        activeWorkflow = metadata.workflow_id;
      }
      if (!activeModelProfile && typeof metadata.model_profile === "string") {
        activeModelProfile = metadata.model_profile;
      }

      fetch(config.base + "/threads/" + encodeURIComponent(threadId), {
        method: "PATCH",
        headers,
        body: JSON.stringify({
          metadata: {
            ...metadata,
            assistantId: activeAssistant,
            engagement_name: activeEngagement,
            workspace_path: activeWorkspace,
            workflow_id: activeWorkflow,
            model_profile: activeModelProfile,
            lastUsed: new Date().toISOString()
          }
        }),
        redirect: "manual"
      }).catch(() => {});
    }

    const payload = {
      assistant_id: activeAssistant,
      stream_mode: ["values", "messages", "updates", "custom"],
      stream_subgraphs: true,
      stream_resumable: true
    };

    if (hasResume) {
      payload.command = { resume: input.command.resume };
    } else {
      payload.input = {
        messages: [{ role: "user", content: message }]
      };
    }

    const configurable = {};
    if (activeEngagement) configurable.engagement_name = activeEngagement;
    if (activeWorkspace) configurable.workspace_path = activeWorkspace;
    if (activeWorkflow) configurable.workflow_id = activeWorkflow;
    if (activeModelProfile) configurable.model_profile = activeModelProfile;
    if (Object.keys(configurable).length > 0) {
      payload.config = { configurable };
    }

    const upstream = await fetch(config.base + "/threads/" + encodeURIComponent(threadId) + "/runs/stream", {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      redirect: "manual",
      signal: controller.signal
    });

    if (!upstream.ok || upstream.status >= 300 || !upstream.body) {
      const detail = await readError(upstream);
      return json(res, 502, {
        ok: false,
        error: "Decepticon rejected the request for assistant '" + activeAssistant + "'.",
        detail
      });
    }

    const runId = extractRunId(upstream);
    res.statusCode = 200;
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.setHeader("X-Decepticon-Thread-Id", threadId);
    res.setHeader("X-Decepticon-Assistant-Id", activeAssistant);
    if (runId) res.setHeader("X-Decepticon-Run-Id", runId);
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
      return json(res, timedOut ? 504 : 502, {
        ok: false,
        error: timedOut ? "Decepticon took too long to respond." : "The Decepticon connection failed."
      });
    }
    if (!res.destroyed) res.end();
  } finally {
    req.off("close", onClose);
    clearTimeout(timeout);
  }
};
