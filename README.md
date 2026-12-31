# Decepticon Private Workspace

A mobile-friendly, password-protected web console for connecting to your self-hosted **Decepticon** Quantum / LangGraph-compatible server through an authenticated server-side relay.

## Capabilities

- **Dynamic multi-assistant discovery** (`/api/assistants` & `/api/status`): automatically lists all assistants/graphs advertised by your Decepticon server (including `decepticon_intake` and any execution/planning/specialist graphs the server exposes).
- **Engagement & runtime configuration** (`Session options`): set engagement name, workspace path (`/workspace/...`), optional workflow ID, and model profile (`eco`, `max`, `test`, or custom).
- **Server-synced session management** (`/api/threads`): list, filter, create, rename/update, open (with full checkpoint history), and delete threads directly on Decepticon.
- **Full streaming relay** (`/api/chat`): streams `values`, `messages`, `updates`, and `custom` SSE events with backpressure handling and up to 32,000-character prompts.
- **Live activity / tool timeline**: collapsible per-turn view of tool calls, graph node transitions, interrupts, and custom events.
- **Interrupt / approval resume**: inline approval card when a graph pauses on a LangGraph `interrupt()`, sending `command: { resume }` back to `/api/chat`.
- **Run cancellation** (`/api/runs/cancel`): stop active runs cleanly from the browser.
- **State & reports view**: inspect thread metadata, next nodes, interrupts, plan, workflow, target, and artifact registry, plus one-click export to Markdown or JSON.
- **UX conveniences**: safe DOM-based Markdown rendering with copyable code blocks, FIFO message queue while streaming, input history (`ArrowUp`/`ArrowDown`), and per-session draft persistence.

## Deployment (Vercel)

1. Connect this repository to Vercel.
2. In **Project → Settings → Environment Variables**, add:

   | Variable | Purpose |
   | --- | --- |
   | `SITE_ACCESS_PASSWORD` | Private login password (at least 16 characters) |
   | `SESSION_SIGNING_SECRET` | Random HMAC signing secret (at least 32 characters) |
   | `DECEPTICON_SERVER_URL` | HTTPS base URL of your running Decepticon server |
   | `DECEPTICON_SERVER_TOKEN` | Token matching `DECEPTICON_QUANTUM_API_TOKEN` on Decepticon (fallback: `DECEPTICON_QUANTUM_REMOTE_API_TOKEN`) |

3. Redeploy after saving environment variables.

> **Note on streaming timeouts:** `vercel.json` requests `maxDuration: 300` for `api/chat.js`. On plans with shorter limits, long-running agent streams may terminate early.

## Security Notes

- Never prefix any secret with `NEXT_PUBLIC_`, expose tokens in browser code, or commit credentials.
- Login rate-limiting (`loginAttempts` in `lib/security.js`) is per warm serverless instance on Vercel.
- Only run active security workflows against systems you own or have explicit written authorization and a valid Rules of Engagement (RoE) to assess.

## Local Checks

```bash
npm run check
```

Zero external runtime dependencies—built-in Node.js modules on the backend and static HTML/CSS/JS on the frontend.
