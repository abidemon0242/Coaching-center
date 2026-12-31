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

  let lastReport = null;
  let lastMarkdown = "";

  function showLogin() {
    workspace.classList.add("hidden");
    loginView.classList.remove("hidden");
    loginPassword.focus();
  }

  function showWorkspace() {
    loginView.classList.add("hidden");
    workspace.classList.remove("hidden");
    sourceInput.focus();
  }

  async function checkSession() {
    try {
      const response = await fetch("/api/auth/session", {
        credentials: "same-origin",
        cache: "no-store"
      });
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
      loginError.textContent = error && error.message ? error.message : "Sign-in failed.";
    } finally {
      submit.disabled = false;
    }
  });

  $("logout").addEventListener("click", async () => {
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "same-origin"
      });
    } finally {
      sourceInput.value = "";
      reviewFile.value = "";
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

  function runReview() {
    reviewMessage.textContent = "";
    clearResults();
    try {
      if (!window.SecurityReview) throw new Error("The local review engine did not load. Refresh the page and try again.");
      lastReport = window.SecurityReview.analyze(sourceInput.value);
      lastMarkdown = window.SecurityReview.toMarkdown(lastReport);
      renderReport(lastReport);
      reviewMessage.textContent = "Review completed locally. The source text was not uploaded or saved.";
      reviewMessage.className = "review-message success";
    } catch (error) {
      lastReport = null;
      lastMarkdown = "";
      reviewMessage.textContent = error && error.message ? error.message : "The review could not be completed.";
      reviewMessage.className = "review-message error-text";
    }
  }

  $("analyze-review").addEventListener("click", runReview);

  $("clear-review").addEventListener("click", () => {
    sourceInput.value = "";
    reviewFile.value = "";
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
      runReview();
    }
  });

  reviewFile.addEventListener("change", () => {
    const file = reviewFile.files && reviewFile.files[0];
    if (!file) return;
    if (file.size > 250000) {
      reviewMessage.textContent = "Choose a text file smaller than 250 KB.";
      reviewMessage.className = "review-message error-text";
      reviewFile.value = "";
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === "string" ? reader.result : "";
      if (text.length > window.SecurityReview.MAX_INPUT_CHARS) {
        reviewMessage.textContent = "This file exceeds the 200,000-character review limit.";
        reviewMessage.className = "review-message error-text";
        return;
      }
      sourceInput.value = text;
      $("file-name").textContent = file.name;
      updateInputCount();
      reviewMessage.textContent = "File read in this browser only. Select Run local review when ready.";
      reviewMessage.className = "review-message";
    };
    reader.onerror = () => {
      reviewMessage.textContent = "The selected file could not be read.";
      reviewMessage.className = "review-message error-text";
    };
    reader.readAsText(file);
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
