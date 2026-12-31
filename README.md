# ShieldDesk — Defensive Review Workspace

ShieldDesk is a private, mobile-friendly defensive review workspace. The current application is a **local-only static review tool**. It is not connected to a remote security-testing service or an autonomous agent runtime.

## What it does

The browser reviews text that you paste or select as a small text file. The configured pattern checks cover:

- Common private-key, cloud-key, API-token, and hard-coded credential patterns. Detected values are not shown in findings or exported reports.
- Selected TLS verification, plain HTTP, wildcard CORS, cookie-attribute, and debug-mode patterns.
- Selected SQL string-construction, direct HTML-writing, dynamic-code, and credential-logging patterns.
- Line-numbered findings, severity labels, remediation guidance, and a Markdown report export.

The supplied source text stays in browser memory for the review. It is not posted to the website API, stored in local storage, or included in exported reports. Clearing the page or signing out clears the current material from the application UI.

## Security and reliability

- The sign-in and session endpoints use an HttpOnly, SameSite=Strict cookie. Production cookies use the Secure attribute.
- Mutating authentication requests require a matching request origin and protocol.
- Request bodies are limited to 16 KB.
- Failed sign-ins are throttled per warm serverless instance; a successful sign-in resets that instance's counter.
- Session checks, sign-in requests, and sign-out requests have finite client-side timeouts so a stalled endpoint does not leave the interface waiting indefinitely.
- Vercel deployment protection should remain enabled as an additional access layer.

**Rate-limit limitation:** the built-in failed-login counter is held in function memory. Separate serverless instances do not share that state, so it is a best-effort control, not a complete production-wide brute-force defense. A durable shared store or platform-level rate limiting is still needed for a global limit.

## Important limits

- This is a pattern-based helper, not an AI assistant, full source-code analyzer, dependency auditor, compliance tool, or penetration test.
- Pattern matches can be false positives. A clean result does not prove that a file, application, server, or network is secure.
- It does not connect to remote hosts, discover targets, run scans, launch engagements, exploit vulnerabilities, execute shell commands, or run supplied code.
- It does not validate whether a detected token is active. Treat a genuine secret found in source material as exposed and rotate it using the issuing provider.
- Only review data you own or are authorized to handle. Avoid pasting live credentials or unrelated personal information.

## Deployment

Deploy the repository to Vercel and connect it to the GitHub repository.

Set these server-side environment variables in Vercel:

| Variable | Purpose |
| --- | --- |
| `SITE_ACCESS_PASSWORD` | Private website password; use at least 16 characters. |
| `SESSION_SIGNING_SECRET` | Session-signing secret; use at least 32 characters. |

Keep secrets server-side. Never prefix these values with `NEXT_PUBLIC_`, put them in browser code, or commit them to Git.

The application has its own password-protected sign-in. Vercel SSO protection is an additional deployment-level gate; if a Vercel authentication screen appears before the ShieldDesk login screen, complete that Vercel authentication first. Do not disable the deployment protection just to hide an access problem.

## Local checks

Use Node.js 20 or newer:

```sh
npm run check
```

This runs JavaScript syntax checks and the built-in Node test suite.

## Project structure

- `index.html` — sign-in page and defensive review workspace.
- `app.js` — session handling, local file reading, results rendering, and report export.
- `lib/review.js` — browser-side pattern checks and Markdown report generation.
- `lib/security.js` — server-side session, origin, request-size, and sign-in-throttling helpers.
- `api/auth/` — sign-in, session status, and sign-out endpoints.
- `tests/review.test.js` and `tests/security.test.js` — regression tests for review and session-security behaviour.
