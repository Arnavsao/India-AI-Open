import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE } from "@/app/api/_lib/http";
import type { Profile } from "@/domain/types";
import { resolveToken } from "@/services/auth";

// The signed-in user for a page, or null.
export async function pageUser(): Promise<Profile | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return token ? ((await resolveToken(token))?.profile ?? null) : null;
}

export async function requirePageUser(): Promise<Profile> {
  return (await pageUser()) ?? redirect("/login");
}
