(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.SecurityReview = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const MAX_INPUT_CHARS = 200000;
  const RULES = [
    { id: "private-key", severity: "critical", category: "Secret exposure", title: "Private key material detected", pattern: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/i, explanation: "The supplied material appears to contain a private key. Treat it as exposed if it has been shared or stored in an untrusted location.", fix: "Remove the key from the file and its history where possible, revoke or rotate it with the issuing system, and store the replacement in a managed secret store." },
    { id: "aws-access-key", severity: "critical", category: "Secret exposure", title: "Cloud access key pattern detected", pattern: /\bAKIA[0-9A-Z]{16}\b/, explanation: "This matches a common AWS access-key identifier format. The analyzer does not validate whether it is active.", fix: "Treat it as exposed, review the relevant account activity, revoke or rotate the key through the provider, and use least-privilege roles where possible." },
    { id: "github-token", severity: "critical", category: "Secret exposure", title: "GitHub token pattern detected", pattern: /\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{30,})\b/, explanation: "This resembles a GitHub token. The analyzer does not validate the token.", fix: "Revoke or rotate the token in GitHub, inspect its permissions and recent use, and replace embedded credentials with a secret store." },
    { id: "google-api-key", severity: "high", category: "Secret exposure", title: "Google API key pattern detected", pattern: /\bAIza[0-9A-Za-z_-]{30,}\b/, explanation: "This resembles a Google API key. A pattern match does not establish whether the key is active.", fix: "Rotate the key if it was exposed, restrict it to the required APIs and application origins, and keep it out of public client code when it grants privileged access." },
    { id: "slack-token", severity: "critical", category: "Secret exposure", title: "Slack token pattern detected", pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}/, explanation: "This resembles a Slack token. The analyzer does not validate the token.", fix: "Revoke or rotate it in the relevant workspace, review its scopes, and store replacement credentials outside source files." },
    { id: "generic-secret", severity: "high", category: "Secret exposure", title: "Possible hard-coded credential", pattern: /\b(?:api[_-]?key|client[_-]?secret|password|passwd|access[_-]?token|auth[_-]?token|secret[_-]?key)\b\s*[:=]\s*["'][^"'\r\n]{8,}["']/i, explanation: "A credential-like setting appears to contain a quoted literal value. This can be a false positive, for example when the value is a placeholder.", fix: "Use an environment variable or secret manager, rotate real credentials that were committed or shared, and ensure secrets are never sent to browser code." },
    { id: "tls-verification-disabled", severity: "high", category: "Transport security", title: "TLS certificate verification appears disabled", pattern: /(?:rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*["']?0\b|verify\s*=\s*False|ssl_verify\s*=\s*false|CURLOPT_SSL_VERIFYPEER\s*,\s*false)/i, explanation: "The configuration appears to bypass certificate verification, weakening protection against intercepted connections.", fix: "Restore certificate verification and configure the correct trust chain. Do not silence certificate errors in production." },
    { id: "wildcard-cors", severity: "medium", category: "Browser access policy", title: "Wildcard CORS origin detected", pattern: /(?:Access-Control-Allow-Origin\s*:\s*["']?\*|cors\s*\(\s*\{\s*origin\s*:\s*["']\*["'])/i, explanation: "A wildcard cross-origin policy may allow any website to read responses that the browser makes available to it. The impact depends on whether credentials or sensitive data are involved.", fix: "Allow only the specific trusted origins that need access. Do not combine credentialed requests with a wildcard origin." },
    { id: "insecure-http", severity: "medium", category: "Transport security", title: "Plain HTTP URL detected", pattern: /\bhttp:\/\/(?!localhost\b|127\.0\.0\.1\b|\[::1\])/i, explanation: "A non-local HTTP URL may transmit information without transport encryption.", fix: "Use HTTPS for services and websites that carry credentials or private data. Keep plain HTTP limited to local development." },
    { id: "unsafe-cookie", severity: "medium", category: "Session security", title: "Cookie-setting code detected", pattern: /(?:Set-Cookie\s*:|res\.cookie\s*\(|setCookie\s*\()/i, explanation: "Cookie-setting code was found. Review whether session cookies use HttpOnly, Secure, and an appropriate SameSite policy.", fix: "For session cookies, set HttpOnly and Secure, choose SameSite deliberately, use a narrow Path, and avoid storing credentials or sensitive data in cookie values." },
    { id: "cookie-http-only-false", severity: "high", category: "Session security", title: "HttpOnly appears to be disabled", pattern: /(?:httpOnly|http_only)\s*:\s*false/i, explanation: "A cookie option appears to disable HttpOnly, allowing browser scripts to read that cookie.", fix: "Enable HttpOnly for session cookies unless there is a carefully justified requirement for script access." },
    { id: "cookie-secure-false", severity: "high", category: "Session security", title: "Secure cookie flag appears to be disabled", pattern: /\bsecure\s*:\s*false/i, explanation: "A cookie option appears to disable the Secure attribute, which can expose the cookie over unencrypted connections.", fix: "Set Secure for production cookies and serve the application over HTTPS." },
    { id: "debug-enabled", severity: "low", category: "Configuration hygiene", title: "Debug or development mode appears enabled", pattern: /(?:DEBUG|debug|development_mode)\s*[:=]\s*(?:true|1|["']true["'])/i, explanation: "A debug or development setting appears enabled. Debug output can disclose internal information.", fix: "Disable debug mode in production and ensure error responses do not reveal stack traces, secrets, or internal paths." },
    { id: "sql-concatenation", severity: "high", category: "Input handling", title: "Possible SQL query string concatenation", pattern: /(?:SELECT|INSERT|UPDATE|DELETE)\b[^\r\n]{0,240}(?:\+\s*[A-Za-z_$]|\$\{)/i, explanation: "A SQL-like statement appears to be assembled with a variable. This pattern is not proof of a vulnerability.", fix: "Use parameterized queries or prepared statements, validate input according to its purpose, and avoid building SQL with string concatenation." },
    { id: "unsafe-html", severity: "medium", category: "Input handling", title: "Direct HTML injection sink detected", pattern: /(?:\.innerHTML\s*=|insertAdjacentHTML\s*\(|dangerouslySetInnerHTML)/i, explanation: "The code appears to write HTML directly. This can be unsafe when any part of the content comes from an untrusted source.", fix: "Prefer textContent or framework-safe text rendering. When HTML is essential, use a well-maintained sanitizer and a strict content security policy." },
    { id: "dynamic-code", severity: "high", category: "Input handling", title: "Dynamic code execution construct detected", pattern: /\beval\s*\(|new\s+Function\s*\(/i, explanation: "The code appears to evaluate dynamically constructed code. This increases the impact of untrusted input reaching the expression.", fix: "Remove dynamic evaluation where possible. Replace it with explicit functions, safe parsers, and allow-listed operations." },
    { id: "secret-logging", severity: "medium", category: "Information disclosure", title: "Possible credential logging", pattern: /(?:console\.(?:log|info|debug)|logger\.(?:info|debug|warn))\s*\([^;\r\n]{0,180}(?:password|secret|token|api[_-]?key|authorization)/i, explanation: "A log statement appears to reference a credential-related value. Logs are often retained and shared more widely than application secrets.", fix: "Do not log credential values. Log a safe event identifier or a redacted status instead, and review existing logs for accidental disclosure." }
  ];

  function analyze(input) {
    if (typeof input !== "string" || !input.trim()) throw new TypeError("Paste or select text to review.");
    if (input.length > MAX_INPUT_CHARS) throw new RangeError("The review limit is 200,000 characters. Review a smaller section.");
    const lines = input.split(/\r?\n/);
    const findings = [];
    for (const rule of RULES) {
      const matches = [];
      lines.forEach((line, index) => { if (rule.pattern.test(line)) matches.push(index + 1); });
      if (!matches.length) continue;
      findings.push({
        id: rule.id, severity: rule.severity, category: rule.category, title: rule.title,
        explanation: rule.explanation, fix: rule.fix, lines: matches.slice(0, 50), totalMatches: matches.length
      });
    }
    const counts = { critical: 0, high: 0, medium: 0, low: 0 };
    findings.forEach((item) => { counts[item.severity] += 1; });
    return {
      reviewedAt: new Date().toISOString(), characters: input.length, lines: lines.length,
      findings, counts, status: findings.length ? "findings" : "no_pattern_matches"
    };
  }

  function toMarkdown(report) {
    const lines = [
      "# Defensive Review Report", "",
      "Generated locally in the browser. The reviewed source text is not included in this report.", "",
      "- Reviewed: " + report.reviewedAt,
      "- Input size: " + report.characters + " characters across " + report.lines + " lines",
      "- Findings: " + report.findings.length,
      "- Critical: " + report.counts.critical + " | High: " + report.counts.high + " | Medium: " + report.counts.medium + " | Low: " + report.counts.low,
      "",
      "> This is a pattern-based review, not a complete security audit. Results may include false positives and cannot prove that a system is secure.", ""
    ];
    if (!report.findings.length) {
      lines.push("No configured patterns matched the supplied text.", "", "This does not prove the code or configuration is safe.");
      return lines.join("\n");
    }
    for (const item of report.findings) {
      lines.push(
        "## [" + item.severity.toUpperCase() + "] " + item.title, "",
        "- Category: " + item.category,
        "- Rule: " + item.id,
        "- Lines: " + item.lines.join(", ") + (item.totalMatches > item.lines.length ? " (+" + (item.totalMatches - item.lines.length) + " more)" : ""),
        "- Observation: " + item.explanation,
        "- Recommended action: " + item.fix, ""
      );
    }
    return lines.join("\n");
  }

  return { analyze, toMarkdown, MAX_INPUT_CHARS };
});
