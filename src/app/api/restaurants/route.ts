import { handle, requireUser } from "@/app/api/_lib/http";
import { DomainError } from "@/domain/errors";
import { effectiveRules } from "@/domain/guardrails";
import { searchRestaurants } from "@/domain/search";

// A number from the query string; missing or empty means not given.
function numberParam(query: URLSearchParams, name: string): number | undefined {
  const raw = query.get(name);
  if (raw === null || raw.trim() === "") return undefined;
  const value = Number(raw);
  // A filter that is not a number would silently match nothing, so refuse it.
  if (!Number.isFinite(value)) throw new DomainError("INVALID_INPUT", `${name} must be a number.`);
  return value;
}

// true or false from the query string; missing means not given.
function booleanParam(query: URLSearchParams, name: string): boolean | undefined {
  const raw = query.get(name);
  if (raw === null) return undefined;
  if (raw === "true") return true;
  if (raw === "false") return false;
  // Any other word could be read either way, so refuse it.
  throw new DomainError("INVALID_INPUT", `${name} must be true or false.`);
}

// GET /api/restaurants?query=biryani&veg_only=true&max_price=300 ... the query names are the SearchFilters names.
// Like the search_restaurants tool, it applies the profile's diet and allergens but not the set_constraints limits.
export const GET = handle(async (req) => {
  const profile = await requireUser(req);
  const query = new URL(req.url).searchParams;
  return searchRestaurants(profile, effectiveRules(profile, {}), {
    query: query.get("query") ?? undefined,
    cuisine: query.get("cuisine") ?? undefined,
    city: query.get("city") ?? undefined,
    veg_only: booleanParam(query, "veg_only"),
    max_price: numberParam(query, "max_price"),
    min_rating: numberParam(query, "min_rating"),
    max_eta_minutes: numberParam(query, "max_eta_minutes"),
    min_spice: numberParam(query, "min_spice"),
    max_spice: numberParam(query, "max_spice"),
    include_blocked: booleanParam(query, "include_blocked"),
    limit: numberParam(query, "limit"),
  });
});
