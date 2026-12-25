import type { Profile } from "@/domain/types";

// "session": made by signup or login, for the signed-in web app. "api": made for an assistant (eval tokens too).
export type TokenKind = "session" | "api";

// Cache of resolved tokens, keyed by the token's hash (never the raw token).
export const tokenCache = new Map<string, { profile: Profile; kind: TokenKind; expiresAt: number }>();

export function clearTokenCache(): void {
  tokenCache.clear();
}

// Drops every cached entry for one user, so a profile change shows up on the next request.
export function evictUserFromTokenCache(userId: string): void {
  // The cache is keyed by token hash, so we have to look at each entry's profile.
  for (const [hash, entry] of tokenCache) {
    if (entry.profile.userId === userId) tokenCache.delete(hash);
  }
}
