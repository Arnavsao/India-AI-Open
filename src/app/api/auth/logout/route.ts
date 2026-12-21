import { bearerToken, handle, sessionCookie, sessionCookieHeader } from "@/app/api/_lib/http";
import { revokeTokenValue } from "@/services/auth";

// POST /api/auth/logout: revokes the token that was presented, if any, and clears the cookie. Needs no body.
export const POST = handle(async (req) => {
  const token = bearerToken(req) ?? sessionCookie(req);
  if (token) await revokeTokenValue(token);
  return Response.json({ ok: true }, { headers: { "Set-Cookie": sessionCookieHeader("", 0) } });
});
