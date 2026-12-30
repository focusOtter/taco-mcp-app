# Taco Móvil — the MCP App

The interactive UI layer for the **Auth0-secured Taco Móvil MCP server**: an MCP App that renders the taco menu and ordering flow as a real interface inside the client, instead of leaving the human to read raw tool output.

## What this is

Project #1 in this series ([focusOtter/taco-mcp-spike](https://github.com/focusOtter/taco-mcp-spike)) proved the server end to end: an agent reads the menu and places orders over MCP, carrying a scoped OAuth token, never as anyone but you. This project is the next layer — the MCP App — so the same tools present an actual UI. Everything learned is written down in [FRICTION.md](FRICTION.md) as it happens.

The app half:

- **MCP App UI** — a rendered menu/ordering widget served alongside the MCP tools, displayed by the host client.
- **Same security story** — the Auth0 tenant from the server project (`liendo-mcp-demo-apps`), the same scopes (`orders:read`, `orders:write`), orders keyed by the caller's `sub`.

## Status

setup — last updated 2026-12-30

## Links

- The server: https://github.com/focusOtter/taco-mcp-spike (live MCP endpoint: https://taco-mcp-spike.vercel.app/mcp)
- Series: this repo feeds the "How to Create an MCP App" how-to (see `focusOtter/content`, issue #2)

## How this project runs

- This repo is the source of truth. Code is written by Devin; specs, docs, research, and content start with Edison; Michael routes and approves.
- Tasks live on the project board; a task is "Ready" only when it names its owner and its done-when. See HANDOFF.md for the full model.
