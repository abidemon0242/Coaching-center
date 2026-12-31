(() => {
  const $ = (id) => document.getElementById(id);

  const loginView = $("login-view");
  const workspace = $("workspace");
  const loginForm = $("login-form");
  const loginPassword = $("login-password");
  const loginError = $("login-error");
  const sidebar = $("sidebar");
  const sidebarBackdrop = $("sidebar-backdrop");
  const menuToggle = $("menu-toggle");

  const chatView = $("chat-view");
  const reportsView = $("reports-view");
  const optionsView = $("options-view");
  const composerArea = $("composer-area");

  const navChat = $("nav-chat");
  const navReports = $("nav-reports");
  const navSettings = $("nav-settings");
  const reportsBadge = $("reports-badge");

  const chatForm = $("chat-form");
  const messageInput = $("message-input");
  const sendButton = $("send-button");
  const queueButton = $("queue-button");
  const messagesEl = $("messages");
  const setupNotice = $("setup-notice");
  const welcomeBlock = $("welcome-block");
  const streamStatus = $("stream-status");
  const streamStatusText = $("stream-status-text");
  const stopRunBtn = $("stop-run-btn");

  const connectionPill = $("connection-pill");
  const connectionLabel = $("connection-label");
  const serverModeLabel = $("server-mode-label");
  const assistantSelect = $("assistant-select");
  const activeThreadTitle = $("active-thread-title");
  const charCount = $("char-count");

  const contextStrip = $("context-strip");
  const contextModeBadge = $("context-mode-badge");
  const contextEngagement = $("context-engagement");
  const contextWorkspace = $("context-workspace");
  const contextModel = $("context-model");
  const modeWarningText = $("mode-warning-text");

  const threadFilter = $("thread-filter");
  const threadList = $("thread-list");
  const refreshThreadsBtn = $("refresh-threads");

  const interruptCard = $("interrupt-card");
  const interruptPayload = $("interrupt-payload");
  const interruptInput = $("interrupt-input");
  const interruptResumeBtn = $("interrupt-resume-btn");
  const interruptRejectBtn = $("interrupt-reject-btn");

  const queueBar = $("queue-bar");
  const queueCount = $("queue-count");
  const queueList = $("queue-list");
  const clearQueueBtn = $("clear-queue-btn");

  const optTitle = $("opt-title");
  const optAssistant = $("opt-assistant");
  const optAssistantDesc = $("opt-assistant-desc");
  const optEngagement = $("opt-engagement");
  const optWorkspace = $("opt-workspace");
  const optWorkflow = $("opt-workflow");
  const optModelProfile = $("opt-model-profile");
  const optShowActivity = $("opt-show-activity");
  const optionsStatus = $("options-status");

  const reportsContent = $("reports-content");

  const STORAGE_KEY = "decepticon_workspace_v2";
  const MAX_LEN = 32000;

  let assistants = [];
  let threads = [];
  let activeThreadId = "";
  let activeRunId = "";
  let activeAbort = null;
  let transcript = [];
  let latestServerState = null;
  let connected = false;
  let sending = false;
  let assistantNode = null;
  let messageQueue = [];
  let promptHistory = [];
  let historyIndex = -1;
  let prefs = {
    assistantId: "decepticon_intake",
    engagementName: "",
    workspacePath: "/workspace",
    workflowId: "",
    modelProfile: "",
    showActivity: true
  };
  let drafts = {};

  function readSaved() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
      activeThreadId = typeof saved.activeThreadId === "string" ? saved.activeThreadId : "";
      transcript = Array.isArray(saved.transcript) ? saved.transcript.slice(-200) : [];
      promptHistory = Array.isArray(saved.promptHistory) ? saved.promptHistory.slice(-100) : [];
      drafts = saved.drafts && typeof saved.drafts === "object" ? saved.drafts : {};
      if (saved.prefs && typeof saved.prefs === "object") {
        prefs = { ...prefs, ...saved.prefs };
      }
    } catch {
      transcript = [];
      promptHistory = [];
      drafts = {};
    }
  }

  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        activeThreadId,
        transcript: transcript.slice(-200),
        promptHistory: promptHistory.slice(-100),
        drafts,
        prefs
      }));
    } catch {}
  }

  function toggleSidebar(force) {
    const open = typeof force === "boolean" ? force : !sidebar.classList.contains("open");
    sidebar.classList.toggle("open", open);
    sidebarBackdrop.classList.toggle("hidden", !open);
  }

  function switchView(view) {
    const isChat = view === "chat";
    const isReports = view === "reports";
    const isOptions = view === "options";
    chatView.classList.toggle("hidden", !isChat);
    composerArea.classList.toggle("hidden", !isChat);
    reportsView.classList.toggle("hidden", !isReports);
    optionsView.classList.toggle("hidden", !isOptions);
    navChat.classList.toggle("active", isChat);
    navReports.classList.toggle("active", isReports);
    navSettings.classList.toggle("active", isOptions);
    toggleSidebar(false);
    if (isReports) loadThreadState();
    if (isOptions) syncOptionsForm();
  }

  function isIntakeAssistant(id) {
    return !id || id === "decepticon_intake";
  }

  function updateContextUI() {
    const isIntake = isIntakeAssistant(prefs.assistantId);
    contextStrip.classList.toggle("hidden", !connected);
    contextModeBadge.textContent = isIntake ? "INTAKE" : "EXECUTION";
    contextModeBadge.className = "mode-pill " + (isIntake ? "intake" : "execution");
    contextEngagement.textContent = prefs.engagementName ? "engagement: " + prefs.engagementName : "";
    contextEngagement.classList.toggle("hidden", !prefs.engagementName);
    contextWorkspace.textContent = prefs.workspacePath || "/workspace";
    contextModel.textContent = prefs.modelProfile ? "profile: " + prefs.modelProfile : "";
    contextModel.classList.toggle("hidden", !prefs.modelProfile);
    modeWarningText.textContent = isIntake
      ? "INTAKE ASSISTANT · PLANNING & DISCUSSION"
      : "ACTIVE ASSISTANT: " + prefs.assistantId.toUpperCase() + " · AUTHORIZED SYSTEMS ONLY";
    assistantSelect.value = prefs.assistantId;
  }

  function populateAssistantSelects() {
    const list = assistants.length
      ? assistants
      : [{ assistant_id: "decepticon_intake", graph_id: "decepticon_intake", name: "decepticon_intake", description: "", is_intake: true }];

    for (const select of [assistantSelect, optAssistant]) {
      select.replaceChildren();
      for (const item of list) {
        const option = document.createElement("option");
        option.value = item.graph_id || item.assistant_id;
        option.textContent = item.name && item.name !== item.graph_id
          ? item.name + " (" + item.graph_id + ")"
          : item.graph_id;
        select.appendChild(option);
      }
    }
    if (!list.some((item) => (item.graph_id || item.assistant_id) === prefs.assistantId)) {
      prefs.assistantId = list[0].graph_id || list[0].assistant_id;
    }
    assistantSelect.value = prefs.assistantId;
    optAssistant.value = prefs.assistantId;
    const current = list.find((item) => (item.graph_id || item.assistant_id) === prefs.assistantId);
    optAssistantDesc.textContent = current && current.description ? current.description : "";
    assistantSelect.disabled = !connected || list.length === 0;
    updateContextUI();
  }

  function syncOptionsForm() {
    const thread = threads.find((item) => item.thread_id === activeThreadId);
    optTitle.value = thread && thread.metadata && thread.metadata.title ? thread.metadata.title : "";
    optAssistant.value = prefs.assistantId;
    optEngagement.value = prefs.engagementName || "";
    optWorkspace.value = prefs.workspacePath || "/workspace";
    optWorkflow.value = prefs.workflowId || "";
    optModelProfile.value = prefs.modelProfile || "";
    optShowActivity.checked = prefs.showActivity !== false;
    optionsStatus.textContent = "";
    const current = assistants.find((item) => (item.graph_id || item.assistant_id) === prefs.assistantId);
    optAssistantDesc.textContent = current && current.description ? current.description : "";
  }

  function appendInline(parent, text) {
    const pattern = /(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\((https?:\/\/[^\s)]+)\))/g;
    let last = 0;
    let match;
    while ((match = pattern.exec(text)) !== null) {
      if (match.index > last) {
        parent.appendChild(document.createTextNode(text.slice(last, match.index)));
      }
      const token = match[0];
      if (token.startsWith("`") && token.endsWith("`")) {
        const code = document.createElement("code");
        code.className = "inline-code";
        code.textContent = token.slice(1, -1);
        parent.appendChild(code);
      } else if (token.startsWith("**") && token.endsWith("**")) {
        const strong = document.createElement("strong");
        strong.textContent = token.slice(2, -2);
        parent.appendChild(strong);
      } else if (match[2]) {
        const labelEnd = token.indexOf("](");
        const link = document.createElement("a");
        link.href = match[2];
        link.textContent = token.slice(1, labelEnd);
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        parent.appendChild(link);
      }
      last = pattern.lastIndex;
    }
    if (last < text.length) {
      parent.appendChild(document.createTextNode(text.slice(last)));
    }
  }

  function renderMarkdown(container, rawText) {
    container.replaceChildren();
    const text = String(rawText || "");
    if (!text) return;

    const lines = text.split(/\r?\n/);
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];

      if (line.trim().startsWith("```")) {
        const lang = line.trim().slice(3).trim() || "text";
        const codeLines = [];
        i += 1;
        while (i < lines.length && !lines[i].trim().startsWith("```")) {
          codeLines.push(lines[i]);
          i += 1;
        }
        i += 1;
        const block = document.createElement("div");
        block.className = "code-block";
        const head = document.createElement("div");
        head.className = "code-head";
        const langSpan = document.createElement("span");
        langSpan.textContent = lang;
        const copyBtn = document.createElement("button");
        copyBtn.type = "button";
        copyBtn.className = "copy-btn";
        copyBtn.textContent = "Copy";
        const codeText = codeLines.join("\n");
        copyBtn.addEventListener("click", () => {
          navigator.clipboard?.writeText(codeText).then(() => {
            copyBtn.textContent = "Copied";
            setTimeout(() => { copyBtn.textContent = "Copy"; }, 1200);
          }).catch(() => {});
        });
        head.append(langSpan, copyBtn);
        const pre = document.createElement("pre");
        const codeEl = document.createElement("code");
        codeEl.textContent = codeText;
        pre.appendChild(codeEl);
        block.append(head, pre);
        container.appendChild(block);
        continue;
      }

      const heading = line.match(/^(#{1,4})\s+(.*)$/);
      if (heading) {
        const tag = "h" + heading[1].length;
        const h = document.createElement(tag);
        appendInline(h, heading[2]);
        container.appendChild(h);
        i += 1;
        continue;
      }

      if (line.startsWith("> ")) {
        const bq = document.createElement("blockquote");
        const parts = [];
        while (i < lines.length && lines[i].startsWith("> ")) {
          parts.push(lines[i].slice(2));
          i += 1;
        }
        appendInline(bq, parts.join(" "));
        container.appendChild(bq);
        continue;
      }

      if (/^[-*]\s+/.test(line)) {
        const ul = document.createElement("ul");
        while (i < lines.length && /^[-*]\s+/.test(lines[i])) {
          const li = document.createElement("li");
          appendInline(li, lines[i].replace(/^[-*]\s+/, ""));
          ul.appendChild(li);
          i += 1;
        }
        container.appendChild(ul);
        continue;
      }

      if (/^\d+\.\s+/.test(line)) {
        const ol = document.createElement("ol");
        while (i < lines.length && /^\d+\.\s+/.test(lines[i])) {
          const li = document.createElement("li");
          appendInline(li, lines[i].replace(/^\d+\.\s+/, ""));
          ol.appendChild(li);
          i += 1;
        }
        container.appendChild(ol);
        continue;
      }

      if (!line.trim()) {
        i += 1;
        continue;
      }

      const paraLines = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !lines[i].trim().startsWith("```") &&
        !/^(#{1,4})\s+/.test(lines[i]) &&
        !lines[i].startsWith("> ") &&
        !/^[-*]\s+/.test(lines[i]) &&
        !/^\d+\.\s+/.test(lines[i])
      ) {
        paraLines.push(lines[i]);
        i += 1;
      }
      const p = document.createElement("p");
      for (let j = 0; j < paraLines.length; j++) {
        appendInline(p, paraLines[j]);
        if (j < paraLines.length - 1) p.appendChild(document.createElement("br"));
      }
      container.appendChild(p);
    }
  }

  function createMessage(role, text, isError, labelText, activities) {
    const row = document.createElement("article");
    row.className = "message-row " + role + (isError ? " error" : "");
    const avatar = document.createElement("div");
    avatar.className = "message-avatar";
    avatar.textContent = role === "user" ? "Y" : "D";
    const content = document.createElement("div");
    content.className = "message-content";
    const label = document.createElement("div");
    label.className = "message-label";
    label.textContent = labelText || (role === "user" ? "YOU" : "DECEPTICON · " + prefs.assistantId.toUpperCase());

    const activityDetails = document.createElement("details");
    activityDetails.className = "activity-details hidden";
    const activitySummary = document.createElement("summary");
    activitySummary.textContent = "Activity (0 events)";
    const activityList = document.createElement("ul");
    activityList.className = "activity-list";
    activityDetails.append(activitySummary, activityList);

    const bubble = document.createElement("div");
    bubble.className = "message-bubble";
    if (role === "user" || isError) {
      bubble.textContent = text || "";
    } else {
      renderMarkdown(bubble, text || "");
    }

    content.append(label, activityDetails, bubble);
    row.append(avatar, content);
    messagesEl.appendChild(row);

    const node = { row, bubble, label, activityDetails, activitySummary, activityList, rawText: text || "", activities: [] };
    if (Array.isArray(activities) && activities.length && prefs.showActivity !== false) {
      for (const act of activities) pushActivity(node, act);
    }
    return node;
  }

  function pushActivity(node, text) {
    if (!node || !text || prefs.showActivity === false) return;
    node.activities.push(text);
    const li = document.createElement("li");
    li.className = "activity-item";
    li.textContent = String(text).slice(0, 600);
    node.activityList.appendChild(li);
    node.activitySummary.textContent = "Activity (" + node.activities.length + " events)";
    node.activityDetails.classList.remove("hidden");
  }

  function renderTranscript() {
    messagesEl.replaceChildren();
    for (const item of transcript) {
      createMessage(item.role, item.text, item.error === true, item.label, item.activities);
    }
    welcomeBlock.classList.toggle("hidden", transcript.length > 0);
    chatView.scrollTop = chatView.scrollHeight;
  }

  function updateComposerButtons() {
    const hasText = Boolean(messageInput.value.trim());
    messageInput.disabled = !connected;
    sendButton.disabled = !connected || sending || !hasText;
    queueButton.classList.toggle("hidden", !sending);
    queueButton.disabled = !connected || !hasText;
  }

  function setConnection(state, message) {
    connectionPill.className = "connection-pill state-" + state;
    const labels = {
      checking: "Checking server",
      connected: assistants.length > 1 ? "Connected (" + assistants.length + ")" : "Decepticon ready",
      not_configured: "Not configured",
      offline: "Server offline",
      graph_unavailable: "No assistants"
    };
    connectionLabel.textContent = labels[state] || "Connection unavailable";
    connected = state === "connected";
    if (state === "connected") {
      setupNotice.classList.add("hidden");
      messageInput.placeholder = sending ? "Queue a follow-up message…" : "Message " + prefs.assistantId + "…";
    } else {
      setupNotice.classList.remove("hidden");
      $("setup-title").textContent =
        state === "not_configured" ? "Decepticon server not connected"
          : state === "graph_unavailable" ? "No assistants available"
            : state === "checking" ? "Checking Decepticon connection"
              : "Decepticon server is unreachable";
      $("setup-state").textContent = labels[state] || "Connection required";
      $("setup-message").textContent = message || "The website is ready, but a Decepticon server connection is required.";
      messageInput.placeholder = "Connect Decepticon to start a conversation…";
    }
    populateAssistantSelects();
    updateComposerButtons();
  }

  function showInterrupt(interrupts) {
    if (!Array.isArray(interrupts) || !interrupts.length) {
      interruptCard.classList.add("hidden");
      return;
    }
    try {
      interruptPayload.textContent = JSON.stringify(interrupts, null, 2);
    } catch {
      interruptPayload.textContent = String(interrupts);
    }
    interruptCard.classList.remove("hidden");
    reportsBadge.textContent = String(interrupts.length);
    reportsBadge.classList.remove("hidden");
  }

  function renderQueue() {
    queueBar.classList.toggle("hidden", messageQueue.length === 0);
    queueCount.textContent = "Queued messages (" + messageQueue.length + ")";
    queueList.replaceChildren();
    messageQueue.forEach((msg, index) => {
      const item = document.createElement("div");
      item.className = "queue-item";
      const span = document.createElement("span");
      span.textContent = msg;
      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "text-btn";
      removeBtn.textContent = "✕";
      removeBtn.addEventListener("click", () => {
        messageQueue.splice(index, 1);
        renderQueue();
      });
      item.append(span, removeBtn);
      queueList.appendChild(item);
    });
  }

  function renderThreads() {
    const filter = (threadFilter.value || "").trim().toLowerCase();
    const filtered = threads.filter((t) => {
      if (!filter) return true;
      const m = t.metadata || {};
      return (m.title || "").toLowerCase().includes(filter) ||
        (m.engagement_name || "").toLowerCase().includes(filter) ||
        (m.assistantId || "").toLowerCase().includes(filter);
    });
    threadList.replaceChildren();
    if (!filtered.length) {
      const empty = document.createElement("div");
      empty.className = "thread-empty";
      empty.textContent = threads.length ? "No matching sessions." : "No saved sessions yet.";
      threadList.appendChild(empty);
      return;
    }
    for (const thread of filtered) {
      const row = document.createElement("div");
      row.className = "thread-item" + (thread.thread_id === activeThreadId ? " active" : "");
      row.setAttribute("role", "listitem");
      const meta = document.createElement("div");
      meta.className = "thread-meta";
      const title = document.createElement("div");
      title.className = "thread-title";
      const m = thread.metadata || {};
      title.textContent = m.title || "Untitled session";
      const sub = document.createElement("div");
      sub.className = "thread-sub";
      sub.textContent = [m.assistantId || "decepticon_intake", m.engagement_name].filter(Boolean).join(" · ");
      meta.append(title, sub);
      row.addEventListener("click", () => openThread(thread.thread_id));

      const del = document.createElement("button");
      del.type = "button";
      del.className = "thread-delete";
      del.title = "Delete session";
      del.textContent = "×";
      del.addEventListener("click", (event) => {
        event.stopPropagation();
        deleteThread(thread.thread_id);
      });
      row.append(meta, del);
      threadList.appendChild(row);
    }
  }

  async function refreshThreads() {
    if (!connected) return;
    try {
      const resp = await fetch("/api/threads?limit=50", { credentials: "same-origin", cache: "no-store" });
      if (resp.status === 401) return showLogin();
      const data = await resp.json();
      if (data.ok && Array.isArray(data.threads)) {
        threads = data.threads;
        renderThreads();
        const active = threads.find((t) => t.thread_id === activeThreadId);
        if (active && active.metadata && active.metadata.title) {
          activeThreadTitle.textContent = active.metadata.title;
        }
      }
    } catch {}
  }

  function convertServerMessages(messages) {
    if (!Array.isArray(messages)) return [];
    const output = [];
    for (const msg of messages) {
      if (!msg || typeof msg !== "object") continue;
      const roleRaw = String(msg.role || msg.type || "").toLowerCase();
      const isUser = roleRaw === "user" || roleRaw === "human" || String(msg.id || "").includes("HumanMessage");
      const isAi = roleRaw === "assistant" || roleRaw === "ai" || roleRaw === "aimessage" || String(msg.id || "").includes("AIMessage");
      if (!isUser && !isAi) continue;
      const text = textContent(msg.content).trim();
      if (!text) continue;
      output.push({
        role: isUser ? "user" : "assistant",
        text,
        label: isUser ? "YOU" : "DECEPTICON · " + prefs.assistantId.toUpperCase()
      });
    }
    return output;
  }

  async function openThread(id) {
    if (sending || !id) return;
    try {
      const resp = await fetch("/api/threads?threadId=" + encodeURIComponent(id), {
        credentials: "same-origin",
        cache: "no-store"
      });
      if (resp.status === 401) return showLogin();
      const data = await resp.json();
      if (!resp.ok || !data.ok) throw new Error(data.error || "Could not load session.");

      activeThreadId = id;
      const m = (data.thread && data.thread.metadata) || {};
      if (m.assistantId) prefs.assistantId = m.assistantId;
      prefs.engagementName = m.engagement_name || "";
      prefs.workspacePath = m.workspace_path || "/workspace";
      prefs.workflowId = m.workflow_id || "";
      prefs.modelProfile = m.model_profile || "";
      activeThreadTitle.textContent = m.title || "Session";

      latestServerState = data.state || null;
      if (data.state && data.state.values && Array.isArray(data.state.values.messages)) {
        transcript = convertServerMessages(data.state.values.messages);
      } else {
        transcript = [];
      }
      showInterrupt(data.state ? data.state.interrupts : []);
      persist();
      updateContextUI();
      renderThreads();
      renderTranscript();
      restoreDraft();
      switchView("chat");
    } catch (error) {
      alert(error.message || "Could not open session.");
    }
  }

  async function deleteThread(id) {
    if (!confirm("Delete this session from the Decepticon server?")) return;
    try {
      await fetch("/api/threads?threadId=" + encodeURIComponent(id), {
        method: "DELETE",
        credentials: "same-origin"
      });
      threads = threads.filter((t) => t.thread_id !== id);
      if (activeThreadId === id) {
        activeThreadId = "";
        transcript = [];
        latestServerState = null;
        activeThreadTitle.textContent = "New session";
        showInterrupt([]);
        renderTranscript();
        persist();
      }
      renderThreads();
    } catch {}
  }

  async function loadThreadState() {
    reportsContent.replaceChildren();
    if (!activeThreadId) {
      const card = document.createElement("div");
      card.className = "report-card";
      const p = document.createElement("p");
      p.className = "muted";
      p.textContent = "Select or start a session to inspect its server state, artifacts, and plan.";
      card.appendChild(p);
      reportsContent.appendChild(card);
      return;
    }
    try {
      const resp = await fetch("/api/threads?threadId=" + encodeURIComponent(activeThreadId), {
        credentials: "same-origin",
        cache: "no-store"
      });
      const data = await resp.json();
      if (!data.ok) throw new Error(data.error || "Failed to load state.");
      latestServerState = data.state || null;
      const values = (data.state && data.state.values) || {};
      const sections = [
        { title: "Session Metadata", data: data.thread },
        { title: "Next Nodes & Pending Interrupts", data: { next: data.state?.next || [], interrupts: data.state?.interrupts || [], tasks: data.state?.tasks || [] } },
        { title: "Plan & Workflow", data: { plan: values.plan, workflow: values.workflow, target: values.target } },
        { title: "Artifact Registry", data: values.artifact_registry || values.artifacts || [] }
      ];
      for (const sec of sections) {
        const card = document.createElement("div");
        card.className = "report-card";
        const h = document.createElement("h3");
        h.textContent = sec.title;
        const pre = document.createElement("pre");
        pre.className = "report-pre";
        pre.textContent = JSON.stringify(sec.data, null, 2);
        card.append(h, pre);
        reportsContent.appendChild(card);
      }
      const intCount = (data.state && Array.isArray(data.state.interrupts)) ? data.state.interrupts.length : 0;
      reportsBadge.textContent = String(intCount);
      reportsBadge.classList.toggle("hidden", intCount === 0);
    } catch (error) {
      const card = document.createElement("div");
      card.className = "report-card";
      const p = document.createElement("p");
      p.className = "form-error";
      p.textContent = error.message || "Could not load thread state.";
      card.appendChild(p);
      reportsContent.appendChild(card);
    }
  }

  function downloadFile(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function exportMarkdown() {
    const title = activeThreadTitle.textContent || "decepticon-session";
    const md = [
      "# " + title,
      "",
      "- Assistant: `" + prefs.assistantId + "`",
      "- Engagement: `" + (prefs.engagementName || "none") + "`",
      "- Workspace: `" + prefs.workspacePath + "`",
      "- Thread ID: `" + (activeThreadId || "local") + "`",
      "",
      ...transcript.map((m) => "### " + (m.role === "user" ? "User" : "Decepticon") + "\n\n" + m.text + "\n")
    ].join("\n");
    downloadFile("decepticon-session.md", md, "text/markdown;charset=utf-8");
  }

  function exportJson() {
    downloadFile(
      "decepticon-session.json",
      JSON.stringify({ threadId: activeThreadId, prefs, transcript, state: latestServerState }, null, 2),
      "application/json;charset=utf-8"
    );
  }

  function saveDraft() {
    const key = activeThreadId || "__new__";
    if (messageInput.value) drafts[key] = messageInput.value;
    else delete drafts[key];
    persist();
  }

  function restoreDraft() {
    const key = activeThreadId || "__new__";
    messageInput.value = drafts[key] || "";
    charCount.textContent = messageInput.value.length + " / " + MAX_LEN;
    messageInput.style.height = "auto";
    messageInput.style.height = Math.min(messageInput.scrollHeight, 180) + "px";
    updateComposerButtons();
  }

  async function refreshStatus() {
    setConnection("checking", "Checking the configured Decepticon endpoint.");
    try {
      const response = await fetch("/api/status", { credentials: "same-origin", cache: "no-store" });
      if (response.status === 401) return showLogin();
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Status request failed.");
      assistants = Array.isArray(data.assistants) ? data.assistants : [];
      serverModeLabel.textContent = data.server_mode === "full" ? "Full server mode" : data.state === "connected" ? "Intake mode" : "Owner access";
      setConnection(data.state || "offline", data.message || "");
      if (data.state === "connected") {
        refreshThreads();
      }
    } catch {
      setConnection("offline", "The website could not check the Decepticon server.");
    }
  }

  function showWorkspace() {
    loginView.classList.add("hidden");
    workspace.classList.remove("hidden");
    readSaved();
    renderTranscript();
    restoreDraft();
    refreshStatus();
  }

  function showLogin() {
    workspace.classList.add("hidden");
    loginView.classList.remove("hidden");
    loginPassword.focus();
  }

  async function checkSession() {
    try {
      const response = await fetch("/api/auth/session", { credentials: "same-origin", cache: "no-store" });
      const data = await response.json();
      if (data.authenticated) showWorkspace();
      else showLogin();
    } catch {
      showLogin();
      loginError.textContent = "Could not reach the sign-in service. Refresh the page.";
    }
  }

  function textContent(value) {
    if (typeof value === "string") return value;
    if (Array.isArray(value)) {
      return value.map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part.text === "string") return part.text;
        return "";
      }).join("");
    }
    if (value && typeof value.text === "string") return value.text;
    return "";
  }

  function isAssistantMessage(message) {
    if (!message || typeof message !== "object") return false;
    const role = String(message.role || message.type || "").toLowerCase();
    const id = String(message.id || "");
    return role === "assistant" || role === "ai" || role === "aimessage" || role === "aimessagechunk" || id.includes("AIMessage");
  }

  function handleStreamEvent(name, payload) {
    if (name === "error") {
      const detail = typeof payload === "string" ? payload : JSON.stringify(payload);
      throw new Error(detail.slice(0, 800));
    }

    if (name === "metadata" && payload && typeof payload.run_id === "string") {
      activeRunId = payload.run_id;
    }

    if (name === "messages") {
      let candidate = Array.isArray(payload) ? payload[0] : payload;
      if (candidate && candidate.message && typeof candidate.message === "object") candidate = candidate.message;
      if (candidate && Array.isArray(candidate.tool_calls) && candidate.tool_calls.length) {
        for (const call of candidate.tool_calls) {
          pushActivity(assistantNode, "tool_call: " + (call.name || "tool") + " " + JSON.stringify(call.args || {}));
        }
      }
      if (isAssistantMessage(candidate)) {
        const chunk = textContent(candidate.content);
        if (chunk && assistantNode) {
          assistantNode.rawText += chunk;
          renderMarkdown(assistantNode.bubble, assistantNode.rawText);
          chatView.scrollTop = chatView.scrollHeight;
        }
      }
    }

    if (name === "updates" && payload && typeof payload === "object") {
      const keys = Object.keys(payload);
      for (const key of keys) {
        if (key === "__interrupt__") {
          showInterrupt(payload[key]);
          pushActivity(assistantNode, "interrupt: awaiting operator input");
        } else {
          streamStatusText.textContent = "Running node: " + key;
          pushActivity(assistantNode, "node: " + key);
        }
      }
    }

    if (name === "custom") {
      const text = typeof payload === "string" ? payload : JSON.stringify(payload);
      pushActivity(assistantNode, "event: " + text);
    }

    if (name === "values" && payload && typeof payload === "object") {
      if (Array.isArray(payload.__interrupt__) && payload.__interrupt__.length) {
        showInterrupt(payload.__interrupt__);
      }
      if (Array.isArray(payload.messages)) {
        const lastAssistant = [...payload.messages].reverse().find(isAssistantMessage);
        const complete = lastAssistant ? textContent(lastAssistant.content) : "";
        if (complete && assistantNode && complete.length >= assistantNode.rawText.length) {
          assistantNode.rawText = complete;
          renderMarkdown(assistantNode.bubble, complete);
          chatView.scrollTop = chatView.scrollHeight;
        }
      }
    }
  }

  async function consumeSSE(response) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let eventName = "message";
    let dataLines = [];

    function dispatch() {
      if (!dataLines.length) {
        eventName = "message";
        return;
      }
      const raw = dataLines.join("\n");
      dataLines = [];
      let parsed = raw;
      try { parsed = JSON.parse(raw); } catch {}
      handleStreamEvent(eventName, parsed);
      eventName = "message";
    }

    while (true) {
      const result = await reader.read();
      if (result.done) break;
      buffer += decoder.decode(result.value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || "";
      for (const line of lines) {
        if (line === "") dispatch();
        else if (line.startsWith("event:")) eventName = line.slice(6).trim();
        else if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
      }
      chatView.scrollTop = chatView.scrollHeight;
    }
    buffer += decoder.decode();
    if (buffer.startsWith("data:")) dataLines.push(buffer.slice(5).trimStart());
    dispatch();
  }

  async function sendPayload({ message, command }) {
    if (!connected || sending) return;
    sending = true;
    activeRunId = "";
    activeAbort = new AbortController();
    showInterrupt([]);

    if (message) {
      transcript.push({ role: "user", text: message, label: "YOU" });
      transcript = transcript.slice(-200);
      promptHistory.push(message);
      promptHistory = promptHistory.slice(-100);
      historyIndex = -1;
      createMessage("user", message, false, "YOU");
      if (!activeThreadId) activeThreadTitle.textContent = message.slice(0, 48);
    }

    welcomeBlock.classList.add("hidden");
    const labelText = "DECEPTICON · " + prefs.assistantId.toUpperCase();
    assistantNode = createMessage("assistant", "", false, labelText);
    streamStatusText.textContent = command ? "Resuming Decepticon…" : "Decepticon is responding";
    streamStatus.classList.remove("hidden");
    updateComposerButtons();

    try {
      const reqBody = {
        message: message || "",
        threadId: activeThreadId || null,
        assistantId: prefs.assistantId,
        engagementName: prefs.engagementName,
        workspacePath: prefs.workspacePath,
        workflowId: prefs.workflowId,
        modelProfile: prefs.modelProfile
      };
      if (command) reqBody.command = command;

      const response = await fetch("/api/chat", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(reqBody),
        signal: activeAbort.signal
      });

      if (response.status === 401) {
        showLogin();
        throw new Error("Your session expired. Sign in again.");
      }
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || "The Decepticon request failed.");
      }

      const receivedThread = response.headers.get("X-Decepticon-Thread-Id");
      if (receivedThread) activeThreadId = receivedThread;
      const receivedRun = response.headers.get("X-Decepticon-Run-Id");
      if (receivedRun) activeRunId = receivedRun;
      persist();

      await consumeSSE(response);
      let answer = assistantNode.rawText.trim();
      if (!answer) {
        answer = "Decepticon completed the stream without a text response. Check State & reports or server logs.";
        assistantNode.rawText = answer;
        renderMarkdown(assistantNode.bubble, answer);
      }
      transcript.push({ role: "assistant", text: answer, label: labelText, activities: assistantNode.activities.slice(-50) });
      transcript = transcript.slice(-200);
      persist();
      refreshThreads();
    } catch (error) {
      const aborted = error && error.name === "AbortError";
      const messageText = aborted ? "Run stopped by operator." : (error && error.message ? error.message : "The chat connection failed.");
      assistantNode.row.classList.add("error");
      assistantNode.bubble.textContent = messageText;
      transcript.push({ role: "assistant", text: messageText, error: true, label: labelText });
      transcript = transcript.slice(-200);
      persist();
    } finally {
      sending = false;
      activeAbort = null;
      assistantNode = null;
      streamStatus.classList.add("hidden");
      updateComposerButtons();
      chatView.scrollTop = chatView.scrollHeight;

      if (messageQueue.length > 0 && connected) {
        const nextMsg = messageQueue.shift();
        renderQueue();
        sendPayload({ message: nextMsg });
      }
    }
  }

  // Event bindings
  $("toggle-password").addEventListener("click", () => {
    const visible = loginPassword.type === "text";
    loginPassword.type = visible ? "password" : "text";
    $("toggle-password").textContent = visible ? "Show" : "Hide";
  });

  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    loginError.textContent = "";
    const submit = loginForm.querySelector("button[type=submit]");
    submit.disabled = true;
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: loginPassword.value })
      });
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.error || "Sign-in failed.");
      loginPassword.value = "";
      showWorkspace();
    } catch (error) {
      loginError.textContent = error.message || "Sign-in failed.";
    } finally {
      submit.disabled = false;
    }
  });

  $("logout").addEventListener("click", async () => {
    try { await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" }); }
    finally {
      localStorage.removeItem(STORAGE_KEY);
      transcript = [];
      threads = [];
      activeThreadId = "";
      showLogin();
    }
  });

  $("new-chat").addEventListener("click", () => {
    if (sending) return;
    activeThreadId = "";
    transcript = [];
    latestServerState = null;
    activeThreadTitle.textContent = "New session";
    showInterrupt([]);
    persist();
    renderThreads();
    renderTranscript();
    restoreDraft();
    switchView("chat");
    messageInput.focus();
  });

  menuToggle.addEventListener("click", () => toggleSidebar());
  sidebarBackdrop.addEventListener("click", () => toggleSidebar(false));
  navChat.addEventListener("click", () => switchView("chat"));
  navReports.addEventListener("click", () => switchView("reports"));
  navSettings.addEventListener("click", () => switchView("options"));
  $("open-options-inline").addEventListener("click", () => switchView("options"));

  $("refresh-status").addEventListener("click", refreshStatus);
  refreshThreadsBtn.addEventListener("click", refreshThreads);
  threadFilter.addEventListener("input", renderThreads);

  assistantSelect.addEventListener("change", () => {
    prefs.assistantId = assistantSelect.value;
    persist();
    updateContextUI();
  });

  $("save-options-btn").addEventListener("click", async () => {
    const wp = optWorkspace.value.trim() || "/workspace";
    if (!wp.startsWith("/workspace") || wp.includes("..")) {
      optionsStatus.textContent = "Workspace path must start with /workspace and cannot include '..'.";
      return;
    }
    prefs.assistantId = optAssistant.value || "decepticon_intake";
    prefs.engagementName = optEngagement.value.trim();
    prefs.workspacePath = wp;
    prefs.workflowId = optWorkflow.value.trim();
    prefs.modelProfile = optModelProfile.value.trim();
    prefs.showActivity = optShowActivity.checked;
    persist();
    updateContextUI();

    if (activeThreadId) {
      try {
        const resp = await fetch("/api/threads", {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            threadId: activeThreadId,
            title: optTitle.value.trim() || undefined,
            assistantId: prefs.assistantId,
            engagementName: prefs.engagementName,
            workspacePath: prefs.workspacePath,
            workflowId: prefs.workflowId,
            modelProfile: prefs.modelProfile
          })
        });
        if (!resp.ok) throw new Error("Failed to sync metadata to server.");
        if (optTitle.value.trim()) activeThreadTitle.textContent = optTitle.value.trim();
        refreshThreads();
        optionsStatus.textContent = "Options saved and synced to the server.";
      } catch {
        optionsStatus.textContent = "Saved locally (could not sync metadata to server).";
      }
    } else {
      optionsStatus.textContent = "Options saved for your next session.";
    }
  });

  optAssistant.addEventListener("change", () => {
    const current = assistants.find((item) => (item.graph_id || item.assistant_id) === optAssistant.value);
    optAssistantDesc.textContent = current && current.description ? current.description : "";
  });

  stopRunBtn.addEventListener("click", async () => {
    if (activeAbort) activeAbort.abort();
    if (activeThreadId) {
      fetch("/api/runs/cancel", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ threadId: activeThreadId, runId: activeRunId || undefined })
      }).catch(() => {});
    }
  });

  interruptResumeBtn.addEventListener("click", () => {
    const val = interruptInput.value.trim();
    interruptInput.value = "";
    sendPayload({ command: { resume: val || true } });
  });

  interruptRejectBtn.addEventListener("click", () => {
    const val = interruptInput.value.trim();
    interruptInput.value = "";
    sendPayload({ command: { resume: val ? "REJECT: " + val : false } });
  });

  $("refresh-state-btn").addEventListener("click", loadThreadState);
  $("export-btn").addEventListener("click", exportMarkdown);
  $("export-md-btn").addEventListener("click", exportMarkdown);
  $("export-json-btn").addEventListener("click", exportJson);

  clearQueueBtn.addEventListener("click", () => {
    messageQueue = [];
    renderQueue();
  });

  queueButton.addEventListener("click", () => {
    const msg = messageInput.value.trim();
    if (!msg) return;
    messageQueue.push(msg);
    messageInput.value = "";
    messageInput.style.height = "auto";
    charCount.textContent = "0 / " + MAX_LEN;
    saveDraft();
    renderQueue();
    updateComposerButtons();
  });

  messageInput.addEventListener("input", () => {
    charCount.textContent = messageInput.value.length + " / " + MAX_LEN;
    messageInput.style.height = "auto";
    messageInput.style.height = Math.min(messageInput.scrollHeight, 180) + "px";
    saveDraft();
    updateComposerButtons();
  });

  messageInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (sending) queueButton.click();
      else chatForm.requestSubmit();
      return;
    }
    if (event.key === "ArrowUp" && !messageInput.value && promptHistory.length) {
      historyIndex = historyIndex < 0 ? promptHistory.length - 1 : Math.max(0, historyIndex - 1);
      messageInput.value = promptHistory[historyIndex] || "";
      charCount.textContent = messageInput.value.length + " / " + MAX_LEN;
      updateComposerButtons();
    } else if (event.key === "ArrowDown" && historyIndex >= 0) {
      historyIndex += 1;
      if (historyIndex >= promptHistory.length) {
        historyIndex = -1;
        messageInput.value = "";
      } else {
        messageInput.value = promptHistory[historyIndex] || "";
      }
      charCount.textContent = messageInput.value.length + " / " + MAX_LEN;
      updateComposerButtons();
    }
  });

  chatForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const message = messageInput.value.trim();
    if (!message || !connected) return;
    if (sending) {
      queueButton.click();
      return;
    }
    messageInput.value = "";
    messageInput.style.height = "auto";
    charCount.textContent = "0 / " + MAX_LEN;
    saveDraft();
    sendPayload({ message });
  });

  checkSession();
})();
