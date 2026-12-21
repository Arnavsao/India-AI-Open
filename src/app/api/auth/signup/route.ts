import { clientIp, handle, readJson, sessionCookieHeader } from "@/app/api/_lib/http";
import { checkRateLimit, signup } from "@/services/auth";

// POST /api/auth/signup: creates the account, returns its profile and sets the session cookie.
export const POST = handle(async (req) => {
  // Each attempt costs a password hash, so one address gets at most 20 a minute.
  await checkRateLimit("auth:" + clientIp(req), 20);
  const body = await readJson(req);
  // signup checks each field's type and value itself; the casts only tell TypeScript the shape.
  const { profile, sessionToken } = await signup({
    email: body.email as string,
    password: body.password as string,
    name: body.name as string,
    diet: body.diet as string,
    allergens: body.allergens as string[],
    city: body.city as string,
    address_line: body.address_line as string | undefined,
    lat: body.lat as number | undefined,
    lng: body.lng as number | undefined,
    default_budget: body.default_budget as number | undefined,
  });
  return Response.json(profile, { headers: { "Set-Cookie": sessionCookieHeader(sessionToken) } });
});
