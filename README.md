# Taco Móvil — the MCP App

The taco truck, now with an interface. This repo takes the Auth0-secured MCP server from [taco-mcp-spike](https://github.com/focusOtter/taco-mcp-spike) and adds the layer that project was missing: an **MCP App** — a real UI that renders inside the host (Muse, MCPJam, and other MCP Apps hosts) when the agent calls `list_tacos`, so a human can browse the menu, build an order, and place it without reading raw tool output or leaving the conversation.

![Taco Móvil](og-image.png)

## What this is

Project #2 in Michael's MCP series. Project #1 proved the server end to end: an agent reads the menu and places orders over MCP, carrying a scoped OAuth token, never as anyone but you. This project keeps that server — same four tools, same Auth0 tenant pattern, same scopes (`orders:read`, `orders:write`), every order keyed by the caller's `sub` — and adds:

- **A UI resource** (`ui://taco-movil/menu.html`, MIME `text/html;profile=mcp-app`): a single self-contained HTML file with the official `@modelcontextprotocol/ext-apps` SDK inlined, served by the server itself.
- **A tool → UI link**: `list_tacos` declares `_meta.ui.resourceUri`, so an Apps-capable host renders the menu app when the tool runs.
- **Structured data**: every tool now also returns `structuredContent` (the tacos, the order, the order list as JSON) alongside the human-readable text. The app renders from data, not from parsing prose — and hosts without Apps support still get the text, unchanged.

Everything learned is written down in [FRICTION.md](FRICTION.md) as it happens.

## Why MCP Apps — it's not just "the tool looks nicer"

A rendered UI is the obvious part. The reasons Apps matter go deeper:

### Security

- **The app never sees a credential.** The UI runs in a sandboxed iframe and has no access to the user's access token — it can't read it, store it, or leak it. When the app wants to call a tool, it asks the *host* over the bridge; the host attaches the user's own authorization. The token's blast radius never grows to include a web view.
- **The host stays in the loop.** Tool calls from the app go through the same host mediation as tool calls from the model — same permissions, same visibility. An app can't quietly call things behind the user's back; its requests are the host's to allow, show, or deny.
- **Least privilege, declared in metadata.** A tool's UI metadata controls who can call it (`visibility`: model, app, or both). The app can only reach the tools of the server that served it, and the server still enforces scopes per call — a token without `orders:write` gets nothing from `place_order`, no matter which button the UI shows.
- **A declared, reviewable surface.** The app is one HTML resource the server serves — inspectable before it renders, constrained by a content security policy the server declares, and rendered inside the host's sandbox rather than as an arbitrary page the model linked to. Compare that with "the agent told the user to go log in on some website": no separate session to phish, no second login to fake.
- **Identity flows through, not around.** Orders placed from the app are keyed to the signed-in user's `sub`, exactly like agent-placed orders. The UI doesn't get its own back-door identity; it acts *as the user*, with the user's scopes, auditable as the user.

### Beyond security

- **Shared state between model and human.** The agent can do the legwork (call the tool, gather the data) and the human finishes the judgment call in the UI — adjust quantities, remove an item, confirm. Neither side re-enters the other's work.
- **Structured data instead of text scraping.** Because tools return `structuredContent`, the UI renders real data. No parsing a formatted string and hoping the format didn't change.
- **No context switch, no install.** The interface appears inside the conversation the user is already having. There's no separate site to visit, app to install, or account to create — the server's OAuth flow already established who the user is.
- **Graceful degradation.** Hosts without MCP Apps support ignore the UI metadata and show the tool's text result. One server serves both worlds; you don't maintain a "chat version" and a "web version."
- **One UI, every host.** The app is served by the server as a resource, so the same menu renders in any Apps-capable host — no per-client frontend builds, no separate deployment or CDN to keep in sync. When the menu changes, the app changes, because they're the same codebase.
- **The host lends its chrome.** Theme, display mode, and accessibility context come from the host, so the app feels native to wherever it's rendered instead of importing a whole design system of its own.

## Which hosts render MCP Apps

Support is per-host and changes fast; this table is from the official
[MCP Extension Support Matrix](https://modelcontextprotocol.io/extensions/client-matrix)
as checked in late December 2026, cross-read against vendor docs. The
extension is `io.modelcontextprotocol/ui` (stable spec 2026-01-26).

**Render the app (full support):**

- **Claude** — web, Desktop, and mobile apps (mobile renders in a native WebView, with limits)
- **ChatGPT** (web) — OpenAI documents ChatGPT as implementing the MCP Apps standard. Caveat: connecting custom MCP servers is a Business / Enterprise / Edu workspace feature, and remote servers only — no mobile rendering.
- **Grok Bot** — renders app cards inline in chat (per xAI's own MCP docs; shipped Oct 2026). Caveats: the server must be remote HTTP — stdio servers get tools but no cards — and cards are inline-only, no fullscreen.
- **VS Code** (GitHub Copilot), **Cursor**, **Microsoft 365 Copilot**, **Goose** (desktop), **Glean**, **Google Antigravity**
- Developer tools: **MCPJam** (where this app was verified), **Postman**, **MCP Inspector**

**Partial support:** Kiro, Cherry Studio.

**No rendering — graceful fallback:** Claude Code and other terminal agents ignore `_meta.ui` entirely and consume the tool's text / `structuredContent` instead. Muse does not appear in the official matrix as an MCP Apps host either — in those clients the server works exactly like project #1's: full tools, no UI. That's the designed behavior, not a failure: one server, Apps where the host supports them, clean text everywhere else.

## Status

**Built, verified, and deployed — 2026-12-30.** `npm run build` passes; `scripts/test-mcp-app.mjs` passes all 7 checks against the running server (initialize, tool→UI link, resource MIME type, widget HTML served, structuredContent, order flow, per-user order list), and the production build still answers 401 to a tokenless `/mcp` call.

**Live:** https://taco-mcp-app.vercel.app (MCP endpoint: https://taco-mcp-app.vercel.app/mcp). The deployed protected-resource metadata is correct — resource is the `/mcp` URL, authorization server is the `liendo-mcp-demo-apps` tenant, scopes `orders:read`/`orders:write`.

**Auth0 API registered (2026-12-30):** "Taco Móvil MCP App" — identifier is this deployment's `/mcp` URL, RS256 + RFC 9068, permissions `orders:read` + `orders:write`, all apps allowed for user-delegated access, both scopes as default permissions.

**Host-verified in MCPJam (2026-12-30):** connected over OAuth (consent granted for both scopes), `list_tacos` rendered the full menu app in the host, and a test order placed through the app's own UI (TM-1001, $14.25) came back from a direct `list_orders` call keyed to the signed-in user's `sub`. Read, render, and write paths all proven in a real host — see FRICTION.md for the session notes and the one open nit (CSP-violation log entries during widget load, non-blocking).

## How it works

```
Host (Muse / MCPJam)
  │  tools/call list_tacos ───────────────►  MCP server (/mcp, Auth0-secured)
  │  ◄── text + structuredContent ──────────  lib/mcp.ts registers tools + resource
  │  resources/read ui://taco-movil/menu.html
  │  ◄── the app (one HTML file) ──────────  lib/widget-html.ts (generated)
  │  renders the app in a sandboxed iframe
  │  app ⇄ host: MCP Apps bridge (postMessage JSON-RPC)
  │  app asks host to call place_order ────►  server enforces scopes, keys order by sub
```

- `app/mcp/route.ts` — transport + Auth0 wiring only (`withMcpAuth`, token verification via `@auth0/auth0-api-js`).
- `lib/mcp.ts` — tool and resource registration, scope checks, structured results.
- `widget/menu.html` + `widget/menu-app.js` — the app's sources. `scripts/build-widget.mjs` inlines them plus the ext-apps SDK bundle into `lib/widget-html.ts`. Edit the sources, never the generated file.
- `lib/store.ts` — the toy in-memory store (same as project #1; resets on cold start, on purpose).

## Getting started

### Prerequisites

- Node.js 24 LTS
- An Auth0 tenant (project #1's `liendo-mcp-demo-apps` is the reference setup)
- A Vercel account for deployment
- [MCPJam](https://app.mcpjam.com) or another MCP Apps host for testing the UI

### Run it locally (no Auth0 needed)

```bash
npm install
TACO_DEV_AUTH=1 npm run dev     # http://localhost:3000
npm run test:mcp                # protocol checks against the dev server
```

`TACO_DEV_AUTH=1` is a local-testing switch: in non-production builds only, requests act as a dev user holding both scopes, so the MCP surface can be exercised without a live login. It cannot be enabled in production (`NODE_ENV` guard) and the real Auth0 wrapper is untouched. Never deploy with it set.

Rebuild the widget after editing `widget/` sources:

```bash
npm run build:widget            # also runs as part of npm run build
```

### Deploy + Auth0 (the project #1 playbook)

The Auth0 API's identifier **is** your deployed `/mcp` URL, so deploy before configuring Auth0:

1. Import this repo into Vercel and deploy. Your MCP endpoint is `https://<your-deployment>/mcp`.
2. In Auth0 (dashboard): Settings → Advanced — enable **Dynamic Client Registration** and **CIMD**; promote **Username-Password-Authentication** and **google-oauth2** to Domain Level (explicit Save); create the API with the `/mcp` URL as identifier, RFC 9068 + RS256, permissions `orders:read` and `orders:write`, and set **both** the Application Access Policy (all apps allowed) and Default Permissions (authorized, both scopes).
3. Set env vars in Vercel: `AUTH0_DOMAIN`, `AUTH0_AUDIENCE` (the `/mcp` URL), `APP_URL`. Redeploy.
4. Connect a host to the `/mcp` URL, sign in through Auth0, call `list_tacos` — the menu app renders.

## Data & limitations (spike-grade, on purpose)

- Taco/order data is **in-memory** and resets on cold start. The production version gets a real database.
- Built as a prototype by Edison; the production build (from the verified playbook) is Devin's.

## How this project runs

- This repo is the source of truth. Code is written by Devin; specs, docs, research, and content start with Edison; Michael routes and approves. (Like project #1, this prototype is the exception: Edison built it, the way he prototypes games — production goes to Devin.)
- Tasks live on the project board; a task is "Ready" only when it names its owner and its done-when. See HANDOFF.md for the full model.

## License

MIT — it's a teaching artifact. Steal the playbook, credit the truck.
