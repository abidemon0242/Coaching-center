(() => {
  const $ = (id) => document.getElementById(id);
  const loginView = $("login-view");
  const workspace = $("workspace");
  const loginForm = $("login-form");
  const loginPassword = $("login-password");
  const loginError = $("login-error");
  const chatForm = $("chat-form");
  const messageInput = $("message-input");
  const sendButton = $("send-button");
  const messagesEl = $("messages");
  const chatScroll = $("chat-scroll");
  const setupNotice = $("setup-notice");
  const welcomeBlock = $("welcome-block");
  const streamStatus = $("stream-status");
  const connectionPill = $("connection-pill");
  const connectionLabel = $("connection-label");
  const charCount = $("char-count");

  const STORAGE_KEY = "decepticon_private_chat_v1";
  let threadId = "";
  let transcript = [];
  let connected = false;
  let sending = false;
  let assistantNode = null;

  function readSaved() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
      threadId = typeof saved.threadId === "string" ? saved.threadId : "";
      transcript = Array.isArray(saved.messages) ? saved.messages.slice(-80) : [];
      transcript = transcript.filter((item) =>
        item && (item.role === "user" || item.role === "assistant") && typeof item.text === "string"
      );
    } catch {
      threadId = "";
      transcript = [];
    }
  }

  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ threadId, messages: transcript.slice(-80) }));
    } catch {}
  }

  function createMessage(role, text, isError) {
    const row = document.createElement("article");
    row.className = "message-row " + role + (isError ? " error" : "");
    const avatar = document.createElement("div");
    avatar.className = "message-avatar";
    avatar.textContent = role === "user" ? "Y" : "D";
    const content = document.createElement("div");
    content.className = "message-content";
    const label = document.createElement("div");
    label.className = "message-label";
    label.textContent = role === "user" ? "YOU" : "DECEPTICON · INTAKE";
    const bubble = document.createElement("div");
    bubble.className = "message-bubble";
    bubble.textContent = text || "";
    content.append(label, bubble);
    row.append(avatar, content);
    messagesEl.appendChild(row);
    return { row, bubble };
  }

  function renderTranscript() {
    messagesEl.replaceChildren();
    for (const item of transcript) createMessage(item.role, item.text, item.error === true);
    welcomeBlock.classList.toggle("hidden", transcript.length > 0);
    chatScroll.scrollTop = chatScroll.scrollHeight;
  }

  function addTranscript(role, text, error) {
    transcript.push({ role, text, error: error === true });
    transcript = transcript.slice(-80);
    persist();
    welcomeBlock.classList.add("hidden");
    return createMessage(role, text, error);
  }

  function setConnection(state, message) {
    connectionPill.className = "connection-pill state-" + state;
    const labels = {
      checking: "Checking server",
      connected: "Decepticon intake ready",
      not_configured: "Server not configured",
      offline: "Server offline",
      graph_unavailable: "Assistant unavailable"
    };
    connectionLabel.textContent = labels[state] || "Connection unavailable";
    connected = state === "connected";
    messageInput.disabled = !connected || sending;
    sendButton.disabled = !connected || sending || !messageInput.value.trim();
    if (state === "connected") {
      setupNotice.classList.add("hidden");
    } else {
      setupNotice.classList.remove("hidden");
      $("setup-title").textContent = state === "not_configured" ? "Decepticon server not connected" : state === "graph_unavailable" ? "Decepticon intake assistant unavailable" : state === "checking" ? "Checking Decepticon connection" : "Decepticon server is unreachable";
      $("setup-state").textContent = labels[state] || "Connection required";
      $("setup-message").textContent = message || "The website is ready, but a Decepticon server connection is required.";
      welcomeBlock.classList.remove("hidden");
    }
    if (!connected) {
      messageInput.placeholder = "Connect Decepticon to start a conversation…";
    } else {
      messageInput.placeholder = "Message Decepticon…";
    }
  }

  async function refreshStatus() {
    setConnection("checking", "Checking the configured Decepticon endpoint.");
    try {
      const response = await fetch("/api/status", { credentials: "same-origin", cache: "no-store" });
      if (response.status === 401) return showLogin();
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Status request failed.");
      setConnection(data.state || "offline", data.message || "");
    } catch {
      setConnection("offline", "The website could not check the Decepticon server.");
    }
  }

  function showWorkspace() {
    loginView.classList.add("hidden");
    workspace.classList.remove("hidden");
    readSaved();
    renderTranscript();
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

  $("toggle-password").addEventListener("click", () => {
    const visible = loginPassword.type === "text";
    loginPassword.type = visible ? "password" : "text";
    $("toggle-password").textContent = visible ? "Show" : "Hide";
    $("toggle-password").setAttribute("aria-label", visible ? "Show password" : "Hide password");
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
    try {
      await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" });
    } finally {
      localStorage.removeItem(STORAGE_KEY);
      transcript = [];
      threadId = "";
      showLogin();
    }
  });

  $("new-chat").addEventListener("click", () => {
    if (sending) return;
    threadId = "";
    transcript = [];
    persist();
    renderTranscript();
    messageInput.focus();
  });

  $("refresh-status").addEventListener("click", refreshStatus);

  messageInput.addEventListener("input", () => {
    charCount.textContent = messageInput.value.length + " / 8000";
    sendButton.disabled = !connected || sending || !messageInput.value.trim();
    messageInput.style.height = "auto";
    messageInput.style.height = Math.min(messageInput.scrollHeight, 170) + "px";
  });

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
      throw new Error(detail.slice(0, 500));
    }

    if (name === "messages") {
      let candidate = Array.isArray(payload) ? payload[0] : payload;
      if (candidate && candidate.message && typeof candidate.message === "object") candidate = candidate.message;
      if (isAssistantMessage(candidate)) {
        const chunk = textContent(candidate.content);
        if (chunk && assistantNode) {
          assistantNode.bubble.textContent += chunk;
          chatScroll.scrollTop = chatScroll.scrollHeight;
        }
      }
    }

    if (name === "values" && payload && Array.isArray(payload.messages)) {
      const lastAssistant = [...payload.messages].reverse().find(isAssistantMessage);
      const complete = lastAssistant ? textContent(lastAssistant.content) : "";
      if (complete && assistantNode) {
        assistantNode.bubble.textContent = complete;
        chatScroll.scrollTop = chatScroll.scrollHeight;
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
      chatScroll.scrollTop = chatScroll.scrollHeight;
    }
    buffer += decoder.decode();
    if (buffer.startsWith("data:")) dataLines.push(buffer.slice(5).trimStart());
    dispatch();
  }

  chatForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const message = messageInput.value.trim();
    if (!message || !connected || sending) return;

    sending = true;
    const currentThread = threadId;
    addTranscript("user", message);
    assistantNode = createMessage("assistant", "");
    streamStatus.classList.remove("hidden");
    messageInput.value = "";
    messageInput.style.height = "auto";
    charCount.textContent = "0 / 8000";
    setConnection("connected");
    sendButton.disabled = true;
    messageInput.disabled = true;
    const submitLabel = sendButton.innerHTML;
    sendButton.textContent = "…";

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, threadId: currentThread || null })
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
      if (receivedThread) {
        threadId = receivedThread;
        persist();
      }
      await consumeSSE(response);
      const answer = assistantNode.bubble.textContent.trim();
      if (!answer) {
        answer = "Decepticon completed the stream without a text response. Refresh the connection status or inspect the Decepticon server logs.";
        assistantNode.bubble.textContent = answer;
      }
      transcript.push({ role: "assistant", text: answer });
      transcript = transcript.slice(-80);
      persist();
    } catch (error) {
      const messageText = error && error.message ? error.message : "The chat connection failed.";
      assistantNode.row.classList.add("error");
      assistantNode.bubble.textContent = messageText;
      transcript.push({ role: "assistant", text: messageText, error: true });
      transcript = transcript.slice(-80);
      persist();
    } finally {
      sending = false;
      assistantNode = null;
      streamStatus.classList.add("hidden");
      messageInput.disabled = !connected;
      sendButton.disabled = !connected || !messageInput.value.trim();
      sendButton.innerHTML = submitLabel;
      messageInput.focus();
      chatScroll.scrollTop = chatScroll.scrollHeight;
    }
  });

  checkSession();
})();
