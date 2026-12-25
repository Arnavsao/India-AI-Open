import { handle, readJson, requireSession, requireUser } from "@/app/api/_lib/http";
import { DomainError } from "@/domain/errors";
import { updateProfile, type ProfileFields } from "@/services/profile";

// GET /api/me: the signed-in user's profile.
export const GET = handle(async (req) => requireUser(req));

// The fields PATCH /api/me can change. Email and password are not among them.
const EDITABLE = ["name", "diet", "allergens", "city", "address_line", "lat", "lng", "default_budget"] as const;

// PATCH /api/me: changes only the fields sent; returns the updated profile. A signed-in session only.
export const PATCH = handle(async (req) => {
  const profile = await requireSession(req);
  const body = await readJson(req);
  const patch: Record<string, unknown> = {};
  // A field sent as null counts as not sent, so it keeps its value (instead of becoming the text "null").
  for (const field of EDITABLE) if (body[field] !== undefined && body[field] !== null) patch[field] = body[field];
  // updateProfile reads allergens as a list, so anything else must be refused here.
  if (patch.allergens !== undefined && !Array.isArray(patch.allergens)) {
    throw new DomainError("INVALID_INPUT", "allergens must be a list of names.");
  }
  // updateProfile checks each value itself; the cast only tells TypeScript the shape.
  return updateProfile(profile, patch as Partial<ProfileFields>);
});
