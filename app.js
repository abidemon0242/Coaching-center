(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const loginView = $("login-view");
  const workspace = $("workspace");
  const loginForm = $("login-form");
  const loginPassword = $("login-password");
  const loginError = $("login-error");
  const sourceInput = $("source-input");
  const reviewFile = $("review-file");
  const reviewMessage = $("review-message");
  const reviewResults = $("review-results");
  const findingList = $("finding-list");
  const inputCount = $("input-count");

  const SESSION_CHECK_TIMEOUT_MS = 8000;
  const LOGIN_TIMEOUT_MS = 12000;
  const LOGOUT_TIMEOUT_MS = 4000;

  let lastReport = null;
  let lastMarkdown = "";
  const permissionDefaultsKey = "shielddesk.permission-defaults.v1";
  const defaultPermissions = { readSource: true, localAnalysis: true, report: true, aiChat: false, aiContext: false, autopilot: false };
  let activePermissions = { ...defaultPermissions };
  let selectedReviewFile = null;
  let pendingTaskAction = "review";
  let pendingAIMessage = "";
  let aiTaskActive = false;
  let aiConversation = [];
  let aiSourcePermission = false;
  let aiProviderConfigured = false;

  function loadPermissionDefaults() {
    try {
      const saved = JSON.parse(localStorage.getItem(permissionDefaultsKey) || "null");
      return saved && typeof saved === "object" ? {
        readSource: saved.readSource === true,
        localAnalysis: saved.localAnalysis === true,
        report: saved.report === true,
        aiChat: saved.aiChat === true,
        aiContext: saved.aiContext === true,
        autopilot: saved.autopilot === true
      } : { ...defaultPermissions };
    } catch {
      return { ...defaultPermissions };
    }
  }

  function setPermissionSettingsVisible(visible) {
    $("permission-settings").classList.toggle("hidden", !visible);
    $("permission-settings-toggle").setAttribute("aria-expanded", String(visible));
  }

  function readSettingsControls() {
    return {
      readSource: $("setting-read-source").checked,
      localAnalysis: $("setting-local-analysis").checked,
      report: $("setting-report").checked,
      aiChat: $("setting-ai-chat").checked,
      aiContext: $("setting-ai-context").checked,
      autopilot: $("autopilot-enabled").checked
    };
  }

  function applySettingsControls(settings) {
    $("setting-read-source").checked = settings.readSource;
    $("setting-local-analysis").checked = settings.localAnalysis;
    $("setting-report").checked = settings.report;
    $("setting-ai-chat").checked = settings.aiChat;
    $("setting-ai-context").checked = settings.aiContext;
    $("autopilot-enabled").checked = settings.autopilot;
  }

  function openTaskPermissionReview() {
    pendingTaskAction = "review";
    $("ai-task-permissions").classList.add("hidden");
    const defaults = loadPermissionDefaults();
    if (defaults.autopilot) {
      activePermissions = { ...defaults };
      executePermittedReview();
      return;
    }
    $("task-read-source").checked = defaults.readSource;
    $("task-local-analysis").checked = defaults.localAnalysis;
    $("task-report").checked = defaults.report;
    $("task-ai-chat").checked = defaults.aiChat;
    $("task-ai-context").checked = defaults.aiContext;
    $("task-permission-panel").classList.remove("hidden");
    $("task-permission-panel").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function executePermittedReview() {
    $("task-permission-panel").classList.add("hidden");
    if (!activePermissions.readSource || !activePermissions.localAnalysis) {
      lastReport = null;
      lastMarkdown = "";
      clearResults();
      reviewMessage.textContent = "Task partially completed: review was not run because permission to read the provided material or perform local analysis was declined. No source material was processed.";
      reviewMessage.className = "review-message error-text";
      return;
    }
    try {
      if (selectedReviewFile) {
        const fileText = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
          reader.onerror = () => reject(new Error("The selected file could not be read."));
          reader.readAsText(selectedReviewFile);
        });
        if (fileText.length > window.SecurityReview.MAX_INPUT_CHARS) {
          throw new Error("This file exceeds the 200,000-character review limit.");
        }
        sourceInput.value = fileText;
      }
      runReview(activePermissions);
    } catch (error) {
      reviewMessage.textContent = error && error.message ? error.message : "The selected file could not be read.";
      reviewMessage.className = "review-message error-text";
    }
  }

  async function requestJson(url, options = {}, timeoutMs = 10000) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(url, {
        ...options,
        signal: controller.signal
      });

      let data;
      try {
        data = await response.json();
      } catch {
        throw new Error("The sign-in service returned an invalid response.");
      }

      return { response, data };
    } finally {
      window.clearTimeout(timer);
    }
  }

  async function fetchWithTimeout(url, options = {}, timeoutMs = 10000) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);

    try {
      return await fetch(url, {
        ...options,
        signal: controller.signal
      });
    } finally {
      window.clearTimeout(timer);
    }
  }

  function showLogin() {
    workspace.classList.add("hidden");
    loginView.classList.remove("hidden");
    loginPassword.focus();
  }

  function showWorkspace() {
    loginView.classList.add("hidden");
    workspace.classList.remove("hidden");
    sourceInput.focus();
    checkAIStatus();
  }

  async function checkAIStatus() {
    try {
      const { response, data } = await requestJson("/api/assistant/status", {
        credentials: "same-origin",
        cache: "no-store",
        headers: { Accept: "application/json" }
      }, 8000);
      aiProviderConfigured = Boolean(response.ok && data && data.configured);
    } catch {
      aiProviderConfigured = false;
    }
    const status = $("ai-provider-status");
    status.textContent = aiProviderConfigured ? "AI provider ready" : "AI setup required";
    status.classList.toggle("ai-ready", aiProviderConfigured);
  }

  function appendAIMessage(role, content) {
    const item = document.createElement("div");
    item.className = "ai-message " + (role === "user" ? "user-message" : "assistant-message");
    const label = document.createElement("strong");
    label.textContent = role === "user" ? "You" : "ShieldDesk";
    const body = document.createElement("p");
    body.textContent = content;
    item.append(label, body);
    $("ai-chat-transcript").appendChild(item);
    $("ai-chat-transcript").scrollTop = $("ai-chat-transcript").scrollHeight;
  }

  function openAITaskPermission() {
    const defaults = loadPermissionDefaults();
    if (defaults.autopilot) {
      activePermissions = { ...defaults };
      if (!activePermissions.aiChat) {
        $("ai-chat-message").textContent = "Autopilot is enabled, but AI chat permission is disabled in Permission settings. Enable it or turn off Autopilot to choose permission for this task.";
        $("ai-chat-message").className = "review-message error-text";
        return;
      }
      startAITask(activePermissions);
      return;
    }
    pendingTaskAction = "ai";
    $("ai-task-permissions").classList.remove("hidden");
    $("task-read-source").checked = defaults.readSource;
    $("task-local-analysis").checked = defaults.localAnalysis;
    $("task-report").checked = defaults.report;
    $("task-ai-chat").checked = defaults.aiChat;
    $("task-ai-context").checked = defaults.aiContext;
    $("task-permission-panel").classList.remove("hidden");
    $("task-permission-panel").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function startAITask(permissions) {
    if (!permissions.aiChat) {
      pendingAIMessage = "";
      if (permissions.readSource && permissions.localAnalysis) {
        $("ai-chat-message").textContent = "AI permission was declined. Continuing with the permitted local defensive review instead.";
        $("ai-chat-message").className = "review-message";
        executePermittedReview();
      } else {
        $("ai-chat-message").textContent = "AI permission was declined. No message was sent. Local review was not run because its required permissions were not granted.";
        $("ai-chat-message").className = "review-message error-text";
      }
      return;
    }
    aiTaskActive = true;
    aiSourcePermission = permissions.aiContext === true;
    $("ai-include-source").checked = false;
    $("ai-include-source").disabled = false;
    $("ai-chat-message").textContent = "AI permission granted for this task. Messages are sent only when you press Send.";
    $("ai-chat-message").className = "review-message success";
    if (pendingAIMessage) {
      $("ai-chat-input").value = pendingAIMessage;
      pendingAIMessage = "";
      sendAIMessage();
    }
  }

  async function currentSourceForAI() {
    if (selectedReviewFile) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
        reader.onerror = () => reject(new Error("The selected file could not be read."));
        reader.readAsText(selectedReviewFile);
      });
    }
    return sourceInput.value;
  }

  async function sendAIMessage() {
    const input = $("ai-chat-input");
    const message = input.value.trim();
    if (!message || message.length > 2000) return;
    if (!aiProviderConfigured) {
      $("ai-chat-message").textContent = "AI is not configured. The site owner must add AI_PROVIDER_API_KEY and AI_PROVIDER_MODEL to the server environment.";
      $("ai-chat-message").className = "review-message error-text";
      return;
    }
    if (!aiTaskActive) {
      pendingAIMessage = message;
      openAITaskPermission();
      return;
    }
    if ($("ai-include-source").checked && !aiSourcePermission) {
      pendingAIMessage = message;
      $("ai-source-access-request").classList.remove("hidden");
      $("ai-source-access-request").scrollIntoView({ behavior: "smooth", block: "nearest" });
      return;
    }

    let sourceContext = "";
    if ($("ai-include-source").checked) {
      try {
        sourceContext = await currentSourceForAI();
      } catch (error) {
        $("ai-chat-message").textContent = error.message || "Could not read the selected material.";
        $("ai-chat-message").className = "review-message error-text";
        return;
      }
      if (sourceContext.length > 4000) {
        $("ai-chat-message").textContent = "The current review text is longer than 4,000 characters. Shorten it before attaching it to an AI request.";
        $("ai-chat-message").className = "review-message error-text";
        return;
      }
    }

    input.value = "";
    $("ai-send").disabled = true;
    $("ai-chat-message").textContent = "Waiting for the configured AI provider…";
    $("ai-chat-message").className = "review-message";
    appendAIMessage("user", message);
    aiConversation.push({ role: "user", content: message });
    aiConversation = aiConversation.slice(-4);
    try {
      const { response, data } = await requestJson("/api/assistant/chat", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ messages: aiConversation, sourceContext })
      }, 40000);
      if (!response.ok || !data || !data.ok || typeof data.answer !== "string") {
        throw new Error(data && data.error ? data.error : "The AI request could not be completed.");
      }
      aiConversation.push({ role: "assistant", content: data.answer });
      aiConversation = aiConversation.slice(-4);
      appendAIMessage("assistant", data.answer);
      $("ai-chat-message").textContent = "Reply received. Conversation remains in this page's memory only.";
      $("ai-chat-message").className = "review-message success";
    } catch (error) {
      $("ai-chat-message").textContent = error && error.name === "AbortError"
        ? "The AI request timed out. You can retry."
        : error && error.message ? error.message : "The AI request failed.";
      $("ai-chat-message").className = "review-message error-text";
    } finally {
      $("ai-send").disabled = false;
    }
  }

  async function checkSession() {
    try {
      const { response, data } = await requestJson("/api/auth/session", {
        credentials: "same-origin",
        cache: "no-store",
        headers: { Accept: "application/json" }
      }, SESSION_CHECK_TIMEOUT_MS);

      if (!response.ok || !data || typeof data.authenticated !== "boolean") {
        throw new Error("The sign-in service could not verify this session.");
      }

      if (data.authenticated) showWorkspace();
      else showLogin();
    } catch (error) {
      showLogin();
      loginError.textContent = error && error.name === "AbortError"
        ? "The session check timed out. You can still try signing in."
        : "Could not reach the sign-in service. You can retry signing in or refresh the page.";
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
    const submitLabel = submit.querySelector("span");
    const originalLabel = submitLabel ? submitLabel.textContent : "";

    submit.disabled = true;
    submit.setAttribute("aria-busy", "true");
    if (submitLabel) submitLabel.textContent = "Signing in…";

    try {
      const { response, data } = await requestJson("/api/auth/login", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json"
        },
        body: JSON.stringify({ password: loginPassword.value })
      }, LOGIN_TIMEOUT_MS);

      if (!response.ok || !data || !data.ok) {
        throw new Error(data && data.error ? data.error : "Sign-in failed.");
      }

      loginPassword.value = "";
      showWorkspace();
    } catch (error) {
      loginError.textContent = error && error.name === "AbortError"
        ? "The sign-in request timed out. Check your connection and try again."
        : error && error.message
          ? error.message
          : "Sign-in failed.";
    } finally {
      submit.disabled = false;
      submit.removeAttribute("aria-busy");
      if (submitLabel) submitLabel.textContent = originalLabel;
    }
  });

  $("logout").addEventListener("click", async () => {
    try {
      await fetchWithTimeout("/api/auth/logout", {
        method: "POST",
        credentials: "same-origin"
      }, LOGOUT_TIMEOUT_MS);
    } catch {
      // Clear the local workspace even when the sign-out endpoint is unreachable.
    } finally {
      sourceInput.value = "";
      reviewFile.value = "";
      selectedReviewFile = null;
      aiTaskActive = false;
      aiConversation = [];
      aiSourcePermission = false;
      pendingAIMessage = "";
      $("ai-chat-transcript").replaceChildren();
      $("ai-include-source").checked = false;
      $("ai-include-source").disabled = true;
      $("ai-source-access-request").classList.add("hidden");
      $("file-name").textContent = "No file selected";
      reviewMessage.textContent = "";
      reviewMessage.className = "review-message";
      lastReport = null;
      lastMarkdown = "";
      clearResults();
      updateInputCount();
      showLogin();
    }
  });

  function updateInputCount() {
    inputCount.textContent = sourceInput.value.length.toLocaleString() + " / 200,000 characters";
  }

  function clearResults() {
    reviewResults.classList.add("hidden");
    findingList.replaceChildren();
    $("results-summary").textContent = "";
    $("copy-report").disabled = true;
    $("download-report").disabled = true;
  }

  function addText(parent, tag, className, value) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.textContent = value;
    parent.appendChild(node);
    return node;
  }

  function renderReport(report) {
    findingList.replaceChildren();
    const total = report.findings.length;
    $("results-summary").textContent = total
      ? total + " pattern-based finding(s) · " + report.lines + " line(s) reviewed"
      : "No configured patterns matched · " + report.lines + " line(s) reviewed";

    if (!total) {
      const empty = document.createElement("div");
      empty.className = "empty-result";
      addText(empty, "strong", "", "No configured patterns matched.");
      addText(empty, "p", "", "This is not proof that the material is safe. Review the design, dependencies, access controls, and surrounding context separately.");
      findingList.appendChild(empty);
    }

    for (const finding of report.findings) {
      const card = document.createElement("article");
      card.className = "finding-card";
      const top = document.createElement("div");
      top.className = "finding-top";
      addText(top, "span", "severity severity-" + finding.severity, finding.severity.toUpperCase());
      addText(top, "span", "finding-category", finding.category);
      card.appendChild(top);
      addText(card, "h3", "finding-title", finding.title);
      addText(card, "p", "finding-explanation", finding.explanation);
      const location = finding.lines.join(", ") + (finding.totalMatches > finding.lines.length ? " and more" : "");
      addText(card, "p", "finding-location", "Line(s): " + location);
      const fix = document.createElement("div");
      fix.className = "finding-fix";
      addText(fix, "strong", "", "Recommended action");
      addText(fix, "p", "", finding.fix);
      card.appendChild(fix);
      findingList.appendChild(card);
    }

    reviewResults.classList.remove("hidden");
    $("copy-report").disabled = false;
    $("download-report").disabled = false;
    reviewResults.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function runReview(permissions = { readSource: true, localAnalysis: true, report: true }) {
    reviewMessage.textContent = "";
    clearResults();
    try {
      if (!window.SecurityReview) throw new Error("The local review engine did not load. Refresh the page and try again.");
      lastReport = window.SecurityReview.analyze(sourceInput.value);
      lastMarkdown = permissions.report ? window.SecurityReview.toMarkdown(lastReport) : "";
      renderReport(lastReport);
      $("copy-report").disabled = !permissions.report;
      $("download-report").disabled = !permissions.report;
      reviewMessage.textContent = permissions.report ? "Review completed locally. The source text was not uploaded or saved." : "Review completed locally. Report export was not permitted, so export controls remain disabled.";
      reviewMessage.className = "review-message success";
    } catch (error) {
      lastReport = null;
      lastMarkdown = "";
      reviewMessage.textContent = error && error.message ? error.message : "The review could not be completed.";
      reviewMessage.className = "review-message error-text";
    }
  }

  $("analyze-review").addEventListener("click", openTaskPermissionReview);

  $("permission-settings-toggle").addEventListener("click", () => {
    const panel = $("permission-settings");
    const visible = panel.classList.contains("hidden");
    setPermissionSettingsVisible(visible);
  });

  $("permission-settings-close").addEventListener("click", () => setPermissionSettingsVisible(false));

  $("permission-settings-save").addEventListener("click", () => {
    const settings = readSettingsControls();
    try {
      localStorage.setItem(permissionDefaultsKey, JSON.stringify(settings));
      $("permission-settings-status").textContent = "Permission defaults saved on this device. They do not grant access outside a task.";
      $("permission-settings-status").className = "review-message success";
    } catch {
      $("permission-settings-status").textContent = "Could not save defaults in this browser. The current task checklist will still work.";
      $("permission-settings-status").className = "review-message error-text";
    }
  });

  $("task-permission-cancel").addEventListener("click", () => {
    pendingAIMessage = "";
    $("task-permission-panel").classList.add("hidden");
    $("ai-task-permissions").classList.add("hidden");
    reviewMessage.textContent = "Task cancelled before processing.";
    reviewMessage.className = "review-message";
  });

  $("task-permission-continue").addEventListener("click", () => {
    activePermissions = {
      readSource: $("task-read-source").checked,
      localAnalysis: $("task-local-analysis").checked,
      report: $("task-report").checked,
      aiChat: $("task-ai-chat").checked,
      aiContext: $("task-ai-context").checked,
      autopilot: false
    };
    if (pendingTaskAction === "ai") startAITask(activePermissions);
    else executePermittedReview();
  });

  $("ai-send").addEventListener("click", sendAIMessage);
  $("ai-chat-input").addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      sendAIMessage();
    }
  });

  $("ai-new-task").addEventListener("click", () => {
    aiTaskActive = false;
    aiConversation = [];
    aiSourcePermission = false;
    pendingAIMessage = "";
    $("ai-chat-input").value = "";
    $("ai-include-source").checked = false;
    $("ai-include-source").disabled = true;
    $("ai-source-access-request").classList.add("hidden");
    $("ai-chat-transcript").replaceChildren();
    appendAIMessage("assistant", "New task started. Choose permissions when you send your first message. I can help with defensive code, configuration, and remediation.");
    $("ai-chat-message").textContent = "Previous conversation cleared from this page.";
    $("ai-chat-message").className = "review-message";
  });

  $("ai-include-source").addEventListener("change", () => {
    if ($("ai-include-source").checked && !aiSourcePermission) {
      $("ai-include-source").checked = false;
      $("ai-source-access-request").classList.remove("hidden");
    }
  });

  $("ai-source-allow").addEventListener("click", () => {
    aiSourcePermission = true;
    $("ai-include-source").checked = true;
    $("ai-source-access-request").classList.add("hidden");
    $("ai-chat-message").textContent = "Additional permission granted for this task. The review text will be included only when the attachment checkbox is selected.";
    $("ai-chat-message").className = "review-message success";
    if (pendingAIMessage) {
      $("ai-chat-input").value = pendingAIMessage;
      pendingAIMessage = "";
      sendAIMessage();
    }
  });

  $("ai-source-deny").addEventListener("click", () => {
    $("ai-source-access-request").classList.add("hidden");
    $("ai-include-source").checked = false;
    $("ai-chat-message").textContent = "Source sharing declined. You can continue the conversation without attaching review text.";
    $("ai-chat-message").className = "review-message";
    if (pendingAIMessage) {
      $("ai-chat-input").value = pendingAIMessage;
      pendingAIMessage = "";
      sendAIMessage();
    }
  });

  $("ai-send").addEventListener("click", sendAIMessage);
  $("ai-chat-input").addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      sendAIMessage();
    }
  });

  $("ai-new-task").addEventListener("click", () => {
    aiTaskActive = false;
    aiConversation = [];
    aiSourcePermission = false;
    pendingAIMessage = "";
    $("ai-chat-input").value = "";
    $("ai-include-source").checked = false;
    $("ai-include-source").disabled = true;
    $("ai-source-access-request").classList.add("hidden");
    $("ai-chat-transcript").replaceChildren();
    appendAIMessage("assistant", "New task started. Choose permissions when you send your first message. I can help with defensive code, configuration, and remediation.");
    $("ai-chat-message").textContent = "Previous conversation cleared from this page.";
    $("ai-chat-message").className = "review-message";
  });

  $("ai-include-source").addEventListener("change", () => {
    if ($("ai-include-source").checked && !aiSourcePermission) {
      $("ai-include-source").checked = false;
      $("ai-source-access-request").classList.remove("hidden");
    }
  });

  $("ai-source-allow").addEventListener("click", () => {
    aiSourcePermission = true;
    $("ai-include-source").checked = true;
    $("ai-source-access-request").classList.add("hidden");
    $("ai-chat-message").textContent = "Additional permission granted for this task. The review text will be included only when the attachment checkbox is selected.";
    $("ai-chat-message").className = "review-message success";
    if (pendingAIMessage) {
      $("ai-chat-input").value = pendingAIMessage;
      pendingAIMessage = "";
      sendAIMessage();
    }
  });

  $("ai-source-deny").addEventListener("click", () => {
    $("ai-source-access-request").classList.add("hidden");
    $("ai-include-source").checked = false;
    $("ai-chat-message").textContent = "Source sharing declined. You can continue the conversation without attaching review text.";
    $("ai-chat-message").className = "review-message";
    if (pendingAIMessage) {
      $("ai-chat-input").value = pendingAIMessage;
      pendingAIMessage = "";
      sendAIMessage();
    }
  });

  applySettingsControls(loadPermissionDefaults());

  $("clear-review").addEventListener("click", () => {
    sourceInput.value = "";
    reviewFile.value = "";
    selectedReviewFile = null;
    $("file-name").textContent = "No file selected";
    reviewMessage.textContent = "";
    reviewMessage.className = "review-message";
    lastReport = null;
    lastMarkdown = "";
    clearResults();
    updateInputCount();
    sourceInput.focus();
  });

  sourceInput.addEventListener("input", () => {
    updateInputCount();
    reviewMessage.textContent = "";
    reviewMessage.className = "review-message";
  });

  sourceInput.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      openTaskPermissionReview();
    }
  });

  reviewFile.addEventListener("change", () => {
    const file = reviewFile.files && reviewFile.files[0];
    if (!file) {
      selectedReviewFile = null;
      $("file-name").textContent = "No file selected";
      return;
    }
    if (file.size > 250000) {
      reviewMessage.textContent = "Choose a text file smaller than 250 KB.";
      reviewMessage.className = "review-message error-text";
      reviewFile.value = "";
      selectedReviewFile = null;
      return;
    }

    selectedReviewFile = file;
    sourceInput.value = "";
    $("file-name").textContent = file.name;
    updateInputCount();
    reviewMessage.textContent = "File selected. Its contents will only be read after you grant the task permission.";
    reviewMessage.className = "review-message";
  });

  $("copy-report").addEventListener("click", async () => {
    if (!lastMarkdown) return;
    try {
      await navigator.clipboard.writeText(lastMarkdown);
      reviewMessage.textContent = "Report copied. It contains findings and fixes, not the reviewed source text.";
      reviewMessage.className = "review-message success";
    } catch {
      reviewMessage.textContent = "Clipboard access was unavailable. Use Download .md instead.";
      reviewMessage.className = "review-message error-text";
    }
  });

  $("download-report").addEventListener("click", () => {
    if (!lastMarkdown) return;
    const blob = new Blob([lastMarkdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "defensive-review-report.md";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  checkSession();
})();
