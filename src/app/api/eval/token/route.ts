import { clientIp, handle, readJson } from "@/app/api/_lib/http";
import { checkRateLimit, createEvalUser } from "@/services/auth";

// POST /api/eval/token with { diet, allergens, city, budget } makes a fresh user and returns exactly { token }.
// This is the graders' contract: the token is their MCP bearer token.
export const POST = handle(async (req) => {
  // Anyone may call this, so one address gets at most 120 new users a minute.
  await checkRateLimit("eval:" + clientIp(req), 120);
  const body = await readJson(req);
  // createEvalUser checks each field's type and value itself; the casts only tell TypeScript the shape.
  return createEvalUser({
    diet: body.diet as string,
    allergens: body.allergens as string[] | undefined,
    city: body.city as string,
    budget: body.budget as number | undefined,
  });
});
