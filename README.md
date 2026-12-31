# Decepticon — Defensive Review Workspace

A private, mobile-friendly defensive review workspace. The current version is a **local-only static review tool**. It is not connected to the Decepticon agent runtime or to any remote security-testing service.

## What it does

The browser reviews text that you paste or select as a small text file. The configured pattern checks cover:

- Common private-key, cloud-key, API-token, and hard-coded credential patterns. Detected values are not shown in findings or exported reports.
- Selected TLS verification, plain HTTP, wildcard CORS, cookie-attribute, and debug-mode patterns.
- Selected SQL string-construction, direct HTML-writing, dynamic-code, and credential-logging patterns.
- Line-numbered findings, severity labels, remediation guidance, and a Markdown report export.

The supplied source text stays in browser memory for the review. It is not posted to the website API, stored in local storage, or included in the exported report. Clearing the page or signing out clears the current material from the application UI.

## Important limits

- This is a pattern-based helper, not an AI assistant, full source-code analyzer, dependency auditor, compliance tool, or penetration test.
- Pattern matches can be false positives. A clean result does not prove that a file, application, server, or network is secure.
- It does not connect to remote hosts, discover targets, run scans, launch engagements, exploit vulnerabilities, execute shell commands, or run supplied code.
- It does not validate whether a detected token is active. Treat a genuine secret found in source material as exposed and rotate it using the issuing provider.
- Only review data you own or are authorized to handle. Avoid pasting live credentials or unrelated personal information.

The real Decepticon project is a separate autonomous red-team system. This workspace intentionally does not expose or control its active agent functions. The previous `decepticon_intake` integration assumption was not verified and has been removed.

## Deployment

Deploy the repository to Vercel and connect it to the GitHub repository.

Set these server-side environment variables in Vercel:

| Variable | Purpose |
| --- | --- |
| `SITE_ACCESS_PASSWORD` | Private website password; use at least 16 characters. |
| `SESSION_SIGNING_SECRET` | Session-signing secret; use at least 32 characters. |

Keep secrets server-side. Never prefix these values with `NEXT_PUBLIC_`, put them in browser code, or commit them to Git.

The website uses an HttpOnly, SameSite=Strict session cookie with a six-hour expiry. Production cookies use the Secure attribute. The sign-in endpoints reject missing or cross-origin Origin headers and limit the request body size. Vercel response headers include a content security policy, frame protection, and browser-permission restrictions.

**Rate-limit limitation:** the built-in failed-login counter is held in function memory. On serverless hosting, separate instances may not share that memory. For stronger production-wide rate limiting, configure a durable shared store or platform-level rate limiting. Do not treat the in-memory counter as a complete brute-force defense. Keep Vercel deployment access protection enabled as an additional layer where available.

## Local checks

Use Node.js 20 or newer:

```sh
npm run check
```

This runs JavaScript syntax checks and the built-in Node test suite for the review engine.

## Project structure

- `index.html` — sign-in page and review workspace.
- `app.js` — session handling, local file reading, results rendering, and report export.
- `lib/review.js` — browser-side pattern checks and Markdown report generation.
- `lib/security.js` — server-side session, origin, request-size, and sign-in-throttling helpers.
- `api/auth/` — sign-in, session status, and sign-out endpoints.
- `tests/review.test.js` — tests for key review behaviours.
