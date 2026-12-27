import { DomainError } from "@/domain/errors";
import type { ErrorCode, Profile } from "@/domain/types";
import { resolveToken } from "@/services/auth";
import type { TokenKind } from "@/services/tokenCache";

// Shared by every route handler. The "_lib" folder name keeps Next from treating this file as a route.

export const SESSION_COOKIE = "twiggy_session";
const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60; // 30 days

// The HTTP status for each error code. Typed Record<ErrorCode, ...>, so a code without a status does not compile.
export const STATUS_FOR: Record<ErrorCode, number> = {
  UNAUTHORIZED: 401,
  INVALID_CREDENTIALS: 401,
  DISH_NOT_FOUND: 404,
  RESTAURANT_NOT_FOUND: 404,
  ORDER_NOT_FOUND: 404,
  EMAIL_TAKEN: 409,
  DIFFERENT_RESTAURANT: 409,
  CONFIRMATION_USED: 409,
  CONFIRMATION_STALE: 409,
  NOT_CANCELLABLE: 409,
  RESTAURANT_CLOSED: 409,
  CONFIRMATION_EXPIRED: 410,
  ALLERGEN_BLOCKED: 422,
  DIET_BLOCKED: 422,
  BUDGET_EXCEEDED: 422,
  ETA_EXCEEDED: 422,
  INVALID_QUANTITY: 422,
  INVALID_INPUT: 422,
  CART_EMPTY: 422,
  CONFIRMATION_INVALID: 422,
  RECONFIRMATION_REQUIRED: 428,
  RATE_LIMITED: 429,
  TEMPORARILY_UNAVAILABLE: 503,
};

// The second argument Next passes to a route handler: the URL's dynamic segments, e.g. { id: "ord_..." }.
export type RouteArgs = { params: Promise<Record<string, string>> };

// What a route without dynamic segments gets, including when a test calls it with the request alone.
const NO_PARAMS: RouteArgs = { params: Promise.resolve({}) };

function errorResponse(code: ErrorCode, message: string, hint?: string): Response {
  const status = STATUS_FOR[code];
  // A 401 must name the scheme it wants (RFC 9110), so a client knows to send a bearer token.
  const headers: Record<string, string> = status === 401 ? { "WWW-Authenticate": 'Bearer realm="twiggy"' } : {};
  // JSON leaves out a hint that is undefined.
  return Response.json({ error: { code, message, hint } }, { status, headers });
}

// Wraps a route: its result is sent as JSON with status 200, a DomainError becomes its status and
// { error: { code, message, hint } }, and anything else becomes a 503 that says nothing about the cause.
export function handle(
  fn: (req: Request, ctx: RouteArgs) => Promise<unknown>,
): (req: Request, ctx?: RouteArgs) => Promise<Response> {
  return async (req, ctx = NO_PARAMS) => {
    try {
      const result = await fn(req, ctx);
      // A route that must set headers (a cookie) or stream (MCP) builds its own Response.
      return result instanceof Response ? result : Response.json(result);
    } catch (error) {
      if (error instanceof DomainError) return errorResponse(error.code, error.message, error.hint);
      // Most often the database being down. The detail goes to the server log only, never to the client.
      console.error("Twiggy request failed:", error);
      return errorResponse("TEMPORARILY_UNAVAILABLE", "Twiggy is temporarily unavailable. Try again in a moment.");
    }
  };
}

// The token in "Authorization: Bearer <token>". The scheme is case-insensitive and extra spaces are fine.
export function bearerToken(req: Request): string | null {
  const match = /^\s*bearer\s+(\S+)\s*$/i.exec(req.headers.get("authorization") ?? "");
  return match ? match[1] : null;
}

// The value of the twiggy_session cookie, read from the raw Cookie header ("a=1; twiggy_session=twg_...").
export function sessionCookie(req: Request): string | null {
  for (const pair of (req.headers.get("cookie") ?? "").split(";")) {
    const [name, value] = pair.trim().split("=");
    if (name === SESSION_COOKIE && value) return value;
  }
  return null;
}

// The Set-Cookie value that stores a session token. Logout sends an empty one with maxAgeSeconds 0.
export function sessionCookieHeader(token: string, maxAgeSeconds: number = SESSION_MAX_AGE_SECONDS): string {
  // HttpOnly keeps page scripts from reading the token; Secure keeps it off plain HTTP; SameSite=Lax keeps
  // other sites' forms from sending it; Path=/ sends it to every route, not just /api/auth.
  return `${SESSION_COOKIE}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAgeSeconds}`;
}

// The token a request carries, from a bearer header (agents, API tokens) or else the session cookie (the
// web app), resolved to its user and its kind.
async function signedIn(req: Request): Promise<{ profile: Profile; kind: TokenKind }> {
  const token = bearerToken(req) ?? sessionCookie(req);
  const resolved = token ? await resolveToken(token) : null;
  // Every cart and order belongs to one user, so without a valid token there is nothing to act on.
  if (!resolved) {
    throw new DomainError("UNAUTHORIZED", "Sign in, or send Authorization: Bearer <token>.", "Get a token from POST /api/eval/token.");
  }
  return resolved;
}

// The signed-in user, with any kind of token.
export async function requireUser(req: Request): Promise<Profile> {
  return (await signedIn(req)).profile;
}

// The signed-in user, with a session token only: for changing the profile or the account's tokens.
export async function requireSession(req: Request): Promise<Profile> {
  const { profile, kind } = await signedIn(req);
  // An assistant's API token (an eval token too) must not loosen the safety profile or mint more tokens.
  if (kind !== "session") {
    throw new DomainError(
      "UNAUTHORIZED",
      "This needs a signed-in session; an API token cannot change the profile or manage tokens.",
      "Sign in to Twiggy and make the change in settings.",
    );
  }
  return profile;
}

// The caller's IP for rate limiting: the first x-forwarded-for entry (set by Vercel's proxy), or "local".
export function clientIp(req: Request): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
}

// The request body as a JSON object. An empty body counts as {}.
export async function readJson(req: Request): Promise<Record<string, unknown>> {
  const text = await req.text();
  if (text.trim() === "") return {};
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    // Not JSON: refuse it with a typed error rather than a parse crash.
    throw new DomainError("INVALID_INPUT", "The request body is not valid JSON.", "Send a JSON object.");
  }
  // Every route reads named fields, so an array, a string or null cannot be meant.
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new DomainError("INVALID_INPUT", "The request body must be a JSON object.", "Send a JSON object.");
  }
  return body as Record<string, unknown>;
}
