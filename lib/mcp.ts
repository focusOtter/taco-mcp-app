import { z } from "zod";
import { listTacos, addTaco, listOrders, placeOrder } from "./store";
import { MENU_APP_HTML } from "./widget-html";

// The Taco Móvil MCP server + MCP App, factored out of the route so the
// route only owns transport + Auth0 wiring. Same tools and scope rules as
// the taco-mcp-spike server; the new layer is the App: list_tacos declares
// a UI resource, and every tool also returns structuredContent so a host
// (or the app itself) can work with data instead of scraping text.

export const MENU_APP_URI = "ui://taco-movil/menu.html";
export const MENU_APP_MIME = "text/html;profile=mcp-app";

export type AuthInfoLike = {
  scopes?: string[];
  extra?: { sub?: string };
};

function textResult(
  text: string,
  structuredContent?: Record<string, unknown>,
  isError = false,
) {
  return {
    content: [{ type: "text" as const, text }],
    ...(structuredContent ? { structuredContent } : {}),
    ...(isError ? { isError: true } : {}),
  };
}

function requireScope(authInfo: AuthInfoLike | undefined, scope: string) {
  if (!authInfo?.extra?.sub) return "Missing authenticated user (sub).";
  if (!(authInfo.scopes ?? []).includes(scope)) {
    return `This tool requires the "${scope}" scope, which the presented token does not have.`;
  }
  return null;
}

// The minimal surface of McpServer this module uses.
type ServerLike = {
  registerTool: (...args: never[]) => unknown;
  registerResource: (...args: never[]) => unknown;
};

export function registerTacoMovil(
  server: ServerLike,
  getAuth: (extra: unknown) => AuthInfoLike | undefined,
) {
  const registerTool = server.registerTool.bind(server) as (
    name: string,
    config: Record<string, unknown>,
    cb: (args: never, extra: unknown) => Promise<unknown>,
  ) => unknown;
  const registerResource = server.registerResource.bind(server) as (
    name: string,
    uri: string,
    config: Record<string, unknown>,
    cb: (uri: URL) => Promise<unknown>,
  ) => unknown;

  // The MCP App itself: a single self-contained HTML resource. The host
  // renders it in a sandboxed iframe; it talks back over the MCP Apps
  // bridge (postMessage JSON-RPC) and can only call this server's tools
  // through the host — it never sees the user's token.
  registerResource(
    "taco-movil-menu-app",
    MENU_APP_URI,
    {
      description:
        "The Taco Móvil menu app: browse the menu, build an order, and place it — rendered by the host from list_tacos data.",
      mimeType: MENU_APP_MIME,
    },
    async () => ({
      contents: [
        {
          uri: MENU_APP_URI,
          mimeType: MENU_APP_MIME,
          text: MENU_APP_HTML,
          _meta: { ui: { prefersBorder: true } },
        },
      ],
    }),
  );

  registerTool(
    "list_tacos",
    {
      description:
        "List every taco currently on the Taco Móvil menu, with prices and heat levels. Opens the Taco Móvil menu app in hosts that support MCP Apps.",
      inputSchema: {},
      _meta: { ui: { resourceUri: MENU_APP_URI } },
    },
    async (_args: never, extra: unknown) => {
      const err = requireScope(getAuth(extra), "orders:read");
      if (err) return textResult(err, undefined, true);
      const tacos = listTacos();
      const lines = tacos.map(
        (t) =>
          `• ${t.name} (${t.id}) — $${t.price.toFixed(2)} — heat ${t.heat}/3${t.veggie ? " — veggie" : ""}\n  ${t.description}`,
      );
      return textResult(`On the menu today:\n${lines.join("\n")}`, { tacos });
    },
  );

  registerTool(
    "add_taco",
    {
      description: "Add a brand-new taco to the menu. Requires the orders:write scope.",
      inputSchema: {
        name: z.string().min(2),
        description: z.string().min(5),
        price: z.number().positive(),
        heat: z.number().int().min(0).max(3),
        veggie: z.boolean(),
      },
    },
    async (args: never, extra: unknown) => {
      const a = args as {
        name: string;
        description: string;
        price: number;
        heat: number;
        veggie: boolean;
      };
      const err = requireScope(getAuth(extra), "orders:write");
      if (err) return textResult(err, undefined, true);
      const taco = addTaco({
        name: a.name,
        description: a.description,
        price: a.price,
        heat: a.heat as 0 | 1 | 2 | 3,
        veggie: a.veggie,
      });
      return textResult(
        `Added "${taco.name}" to the menu with id "${taco.id}" at $${taco.price.toFixed(2)}.`,
        { taco },
      );
    },
  );

  registerTool(
    "list_orders",
    {
      description:
        "List the authenticated customer's own taco orders (only theirs — orders are keyed by their user id).",
      inputSchema: {},
    },
    async (_args: never, extra: unknown) => {
      const err = requireScope(getAuth(extra), "orders:read");
      if (err) return textResult(err, undefined, true);
      const sub = getAuth(extra)!.extra!.sub!;
      const orders = listOrders(sub);
      if (orders.length === 0) {
        return textResult("No orders yet for this customer.", { orders });
      }
      const lines = orders.map(
        (o) =>
          `${o.id} — $${o.total.toFixed(2)} — ${o.items.map((i) => `${i.qty}× ${i.name}`).join(", ")} (${o.placedAt})`,
      );
      return textResult(`Orders for ${sub}:\n${lines.join("\n")}`, { orders });
    },
  );

  registerTool(
    "place_order",
    {
      description:
        "Place a taco order for the authenticated customer. Items reference taco ids from list_tacos. Requires the orders:write scope.",
      inputSchema: {
        items: z
          .array(z.object({ tacoId: z.string(), qty: z.number().int().min(1).max(20) }))
          .min(1),
      },
    },
    async (args: never, extra: unknown) => {
      const a = args as { items: { tacoId: string; qty: number }[] };
      const err = requireScope(getAuth(extra), "orders:write");
      if (err) return textResult(err, undefined, true);
      const sub = getAuth(extra)!.extra!.sub!;
      try {
        const order = placeOrder(sub, a.items);
        return textResult(
          `Order ${order.id} placed! ${order.items.map((i) => `${i.qty}× ${i.name}`).join(", ")} — total $${order.total.toFixed(2)}. The truck fires up the plancha.`,
          { order },
        );
      } catch (e) {
        return textResult(e instanceof Error ? e.message : "Order failed.", undefined, true);
      }
    },
  );
}
