# Decepticon Private Workspace

A mobile-friendly, password-protected browser chat for Decepticon's built-in **intake assistant**. The website uses Decepticon's existing LangGraph-compatible HTTP service through a server-side relay. It does not call a separate AI-provider API.

## Current capability boundary

This first version connects only to the fixed `decepticon_intake` graph. The Decepticon source describes it as an intake assistant without execution tools. The website does not expose agent selection, sandbox commands, scans, exploit tools, run control, or arbitrary API forwarding.

A live vulnerability assessment is not enabled by this interface. It requires a separately provisioned Decepticon installation, an approved engagement and a valid machine-enforced Rules of Engagement (RoE). Do not treat a successful chat connection as proof that testing is enabled.

## Deployment

1. Deploy this repository to Vercel and connect the GitHub repository.
2. In Vercel → Project → Settings → Environment Variables, add the following **server-side** variables:

   | Variable | Purpose |
   | --- | --- |
   | `SITE_ACCESS_PASSWORD` | Private website login password (at least 16 characters) |
   | `SESSION_SIGNING_SECRET` | Random signing secret (at least 32 characters) |
   | `DECEPTICON_SERVER_URL` | HTTPS base URL of your running Decepticon Quantum-compatible server |
   | `DECEPTICON_SERVER_TOKEN` | The same token configured as `DECEPTICON_QUANTUM_API_TOKEN` on the Decepticon server |

3. Redeploy after adding or changing environment variables.

Never prefix any secret with `NEXT_PUBLIC_`, put a token in `app.js`, or commit secrets into this repository.

## Decepticon server requirements

- Decepticon must be installed and running separately. The website host does not run the Docker Compose stack or sandbox.
- Use the current Decepticon source/runtime that registers `decepticon_intake`. The published v2.2.2 release and current source use different server runtimes; verify the assistant exists with `POST /assistants/search` and `{ "graph_id": "decepticon_intake", "limit": 10 }`.
- The server must have HTTPS access from Vercel and require an installation token. Configure `DECEPTICON_QUANTUM_API_TOKEN` on Decepticon and store the matching value as `DECEPTICON_SERVER_TOKEN` in Vercel.
- The relay sends the token in the `x-api-key` header. It does not expose the token to the browser and rejects redirects.
- Do not expose an unauthenticated Decepticon server to the public internet. Keep its normal network and sandbox protections enabled.

Official project and setup documentation:
- https://github.com/BitterSecurity/Decepticon
- https://github.com/BitterSecurity/Decepticon/blob/main/docs/setup-guide.md
- https://github.com/BitterSecurity/Decepticon/blob/main/runtime/quantum-agent/README.md

## Local checks

The project uses built-in Node.js modules only. API functions use the Vercel Node.js runtime. The frontend is static HTML, CSS and JavaScript.
