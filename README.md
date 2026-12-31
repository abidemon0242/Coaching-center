# ShieldDesk — Defensive Review Workspace

ShieldDesk is a private, mobile-friendly defensive review workspace. The application includes a local static review tool and an optional, permission-gated conversational AI assistant for defensive code and configuration guidance. It is not connected to a remote security-testing service or an autonomous agent runtime.

## What it does

The browser reviews text that you paste or select as a small text file. The configured pattern checks cover:

- Common private-key, cloud-key, API-token, and hard-coded credential patterns. Detected values are not shown in findings or exported reports.
- Selected TLS verification, plain HTTP, wildcard CORS, cookie-attribute, and debug-mode patterns.
- Selected SQL string-construction, direct HTML-writing, dynamic-code, and credential-logging patterns.
- Line-numbered findings, severity labels, remediation guidance, and a Markdown report export.

For local-only review, supplied source text stays in browser memory and is not posted to the website API or stored in local storage. The AI assistant only receives source text when the separate source-sharing permission is granted and the attachment control is selected. Exported local reports do not include source text. Clearing the page or signing out clears the current material from the application UI.

## Security and reliability

- The sign-in and session endpoints use an HttpOnly, SameSite=Strict cookie. Production cookies use the Secure attribute.
- Mutating authentication requests require a matching request origin and protocol.
- Authentication requests remain limited to 16 KB. The AI chat endpoint accepts a separate bounded maximum of 48 KB to support short multilingual conversation context and optional review text.
- Failed sign-ins are throttled per warm serverless instance; a successful sign-in resets that instance's counter.
- Session checks, sign-in requests, and sign-out requests have finite client-side timeouts so a stalled endpoint does not leave the interface waiting indefinitely.
- Vercel deployment protection should remain enabled as an additional access layer.

**Rate-limit limitation:** the built-in failed-login counter is held in function memory. Separate serverless instances do not share that state, so it is a best-effort control, not a complete production-wide brute-force defense. A durable shared store or platform-level rate limiting is still needed for a global limit.

## Important limits

- The local review engine is pattern-based. The conversational assistant uses the configured external AI provider and is not a full source-code analyzer, dependency auditor, compliance tool, or penetration test.
- Pattern matches can be false positives. A clean result does not prove that a file, application, server, or network is secure.
- The AI assistant sends only the chat messages you submit, and only after you grant the task permission. Review text is sent only when you separately grant and select the source-sharing permission. If AI permission is declined, the app can fall back to local analysis when you granted its required permissions. The AI endpoint has no tools, shell, filesystem, target access, or code-execution capability.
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
| `AI_PROVIDER_API_KEY` | Server-side API key for an OpenAI-compatible chat-completions provider. |
| `AI_PROVIDER_MODEL` | Model identifier accepted by the configured provider. |
| `AI_PROVIDER_BASE_URL` | Optional HTTPS chat-completions endpoint; defaults to the OpenAI API endpoint. |

Keep secrets server-side. Never prefix these values with `NEXT_PUBLIC_`, put them in browser code, or commit them to Git. The AI provider key is never returned to the browser. Configure a provider that supports the OpenAI Chat Completions request format.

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
- `api/assistant/` — authenticated provider status and permission-gated defensive AI chat endpoints.
- `tests/review.test.js` and `tests/security.test.js` — regression tests for review and session-security behaviour.
