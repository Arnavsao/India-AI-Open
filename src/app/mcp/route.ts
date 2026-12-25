import { createMcpHandler } from "@modelcontextprotocol/server";
import { bearerToken, handle } from "@/app/api/_lib/http";
import { DomainError } from "@/domain/errors";
import { createTwiggyServer } from "@/mcp/server";
import { resolveToken } from "@/services/auth";

// One handler for the process; it still builds a fresh server for every request, bound to that request's user.
// The token was checked in serve() just before, so this second lookup is a cache hit.
// `legacy` stays at its default, "stateless", so 2025-era clients (plain initialize, then tools/call) are served.
// The SDK checks neither Host nor Origin, so the production domain is served; the bearer token is the guard.
const mcpHandler = createMcpHandler(async (ctx) => createTwiggyServer((await resolveToken(ctx.authInfo!.token))!.profile), {
  // The SDK answers a request it rejects by itself; this logs why, so a grader's failed request shows in the Vercel logs.
  onerror: (error) => console.error("Twiggy MCP request rejected:", error),
});

async function serve(req: Request): Promise<Response> {
  const token = bearerToken(req);
  const resolved = token ? await resolveToken(token) : null;
  // Every tool acts for one user, so a request without a valid token gets this 401 and nothing else.
  if (!token || !resolved) {
    throw new DomainError("UNAUTHORIZED", "Send Authorization: Bearer <token>. Get a token from POST /api/eval/token.");
  }
  return mcpHandler.fetch(req, { authInfo: { token, clientId: resolved.profile.userId, scopes: [] } });
}

// POST carries the JSON-RPC messages. GET and DELETE are 2025 session operations, which stateless serving
// answers with 405; they pass the same token check first.
export const GET = handle(serve);
export const POST = handle(serve);
export const DELETE = handle(serve);
