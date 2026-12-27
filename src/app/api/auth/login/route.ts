import { clientIp, handle, readJson, sessionCookieHeader } from "@/app/api/_lib/http";
import { checkRateLimit, login } from "@/services/auth";

// POST /api/auth/login with { email, password }: returns the profile and sets the session cookie.
export const POST = handle(async (req) => {
  // Limits password guessing: one address gets at most 20 attempts a minute.
  await checkRateLimit("auth:" + clientIp(req), 20);
  const body = await readJson(req);
  // login turns any value into a string before comparing, so the casts only tell TypeScript the shape.
  const { profile, sessionToken } = await login(body.email as string, body.password as string);
  return Response.json(profile, { headers: { "Set-Cookie": sessionCookieHeader(sessionToken) } });
});
