// Protocol-level test of the MCP App surface against a locally running
// server started with TACO_DEV_AUTH=1 (see app/mcp/route.ts):
//
//   TACO_DEV_AUTH=1 npm run dev        # terminal 1
//   npm run test:mcp                   # terminal 2
//
// Verifies the things that make this an MCP *App* and not just a server:
// the tool -> UI link in tools/list, the UI resource's MIME type and
// contents, structuredContent on tool results, and a full order flow.
const BASE = process.env.MCP_URL || "http://localhost:3000/mcp";

let sessionId;
let nextId = 1;

async function rpc(method, params) {
  const id = nextId++;
  const res = await fetch(BASE, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...(sessionId ? { "mcp-session-id": sessionId } : {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  });
  sessionId = res.headers.get("mcp-session-id") || sessionId;
  const raw = await res.text();
  // Streamable HTTP may answer with an SSE stream; take the data: line
  // that carries our response id.
  for (const line of raw.split("\n")) {
    const t = line.startsWith("data:") ? line.slice(5) : line;
    try {
      const msg = JSON.parse(t);
      if (msg.id === id) return msg;
    } catch { /* keep looking */ }
  }
  try {
    const msg = JSON.parse(raw);
    if (msg.id === id) return msg;
  } catch { /* fall through */ }
  throw new Error(`No response for ${method}: ${raw.slice(0, 300)}`);
}

async function notify(method, params) {
  await fetch(BASE, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...(sessionId ? { "mcp-session-id": sessionId } : {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", method, params }),
  });
}

const checks = [];
function check(name, ok, detail = "") {
  checks.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
}

const init = await rpc("initialize", {
  protocolVersion: "2025-11-25",
  capabilities: {},
  clientInfo: { name: "taco-mcp-app-test", version: "0.1.0" },
});
check("initialize", !!init.result, init.result?.serverInfo?.name);
await notify("notifications/initialized", {});

const tools = await rpc("tools/list", {});
const listTacos = tools.result.tools.find((t) => t.name === "list_tacos");
check(
  "list_tacos declares the UI resource",
  listTacos?._meta?.ui?.resourceUri === "ui://taco-movil/menu.html",
  listTacos?._meta?.ui?.resourceUri,
);

const resources = await rpc("resources/list", {});
const appResource = resources.result.resources.find(
  (r) => r.uri === "ui://taco-movil/menu.html",
);
check(
  "UI resource listed with the MCP App MIME type",
  appResource?.mimeType === "text/html;profile=mcp-app",
  appResource?.mimeType,
);

const read = await rpc("resources/read", { uri: "ui://taco-movil/menu.html" });
const html = read.result.contents[0]?.text || "";
check(
  "UI resource serves the widget HTML",
  read.result.contents[0]?.mimeType === "text/html;profile=mcp-app" &&
    html.includes("Taco Móvil") &&
    html.includes("__MCP_APP_SDK__"),
  `${(html.length / 1024).toFixed(0)} KB`,
);

const menu = await rpc("tools/call", { name: "list_tacos", arguments: {} });
const tacos = menu.result.structuredContent?.tacos;
check(
  "list_tacos returns structuredContent",
  Array.isArray(tacos) && tacos.length >= 8,
  tacos ? `${tacos.length} tacos` : "none",
);

const order = await rpc("tools/call", {
  name: "place_order",
  arguments: { items: [{ tacoId: "birria", qty: 2 }, { tacoId: "hongos", qty: 1 }] },
});
const placed = order.result.structuredContent?.order;
check(
  "place_order works and totals correctly",
  !!placed && Math.abs(placed.total - 16.5) < 0.001,
  placed ? `${placed.id} $${placed.total}` : JSON.stringify(order.result).slice(0, 200),
);

const orders = await rpc("tools/call", { name: "list_orders", arguments: {} });
const mine = orders.result.structuredContent?.orders;
check(
  "list_orders returns the order under the caller's id",
  Array.isArray(mine) && mine.some((o) => o.id === placed?.id),
  mine ? `${mine.length} order(s)` : "none",
);

const failed = checks.filter((c) => !c.ok).length;
console.log(failed === 0 ? "\nAll checks passed." : `\n${failed} check(s) FAILED.`);
process.exit(failed === 0 ? 0 : 1);
