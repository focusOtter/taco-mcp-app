import { createMcpHandler, withMcpAuth } from "mcp-handler";
import { verifyToken } from "@/lib/auth";
import { registerTacoMovil, type AuthInfoLike } from "@/lib/mcp";

// The Auth0-secured MCP server + MCP App. Pattern follows Anna's Dog
// Grooming Phase 3 and the taco-mcp-spike server: mcp-handler +
// withMcpAuth, tokens verified by @auth0/auth0-api-js, every order keyed
// by the caller's `sub`. Registration lives in lib/mcp.ts; this route
// only wires transport + auth.

// mcp-handler v2 / @modelcontextprotocol/server v2: the tool handler's
// context is a ServerContext; the verified token rides at http.authInfo.
function authOf(extra: unknown): AuthInfoLike | undefined {
  return (extra as { http?: { authInfo?: AuthInfoLike } } | undefined)?.http
    ?.authInfo;
}

// Local protocol testing only: with TACO_DEV_AUTH=1 in a non-production
// build, requests act as a dev user with both scopes so the MCP surface
// can be exercised with curl/scripts without a live Auth0 login. It is
// impossible to enable in production (NODE_ENV check), and the Auth0
// wrapper below is skipped only in that same mode. See FRICTION.md.
const DEV_AUTH =
  process.env.TACO_DEV_AUTH === "1" && process.env.NODE_ENV !== "production"
    ? {
        scopes: ["orders:read", "orders:write"],
        extra: { sub: "dev-user" },
      }
    : undefined;

const handler = createMcpHandler(
  (server) => {
    registerTacoMovil(server, (extra) => authOf(extra) ?? DEV_AUTH);
  },
  {
    capabilities: { tools: {}, resources: {} },
    serverInfo: { name: "taco-movil-app", version: "0.1.0" },
    verboseLogs: true,
  },
);

const authHandler = withMcpAuth(handler, verifyToken, {
  required: true,
  resourceMetadataPath: "/.well-known/oauth-protected-resource",
  requiredScopes: [],
});

const exported = DEV_AUTH ? handler : authHandler;

export { exported as GET, exported as POST, exported as DELETE };
