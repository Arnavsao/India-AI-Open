import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE } from "@/app/api/_lib/http";
import type { Profile } from "@/domain/types";
import { resolveToken } from "@/services/auth";
import { getCart } from "@/services/cart";
import { listOrders } from "@/services/orders";

// The signed-in user for a page, or null.
export async function pageUser(): Promise<Profile | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return token ? ((await resolveToken(token))?.profile ?? null) : null;
}

export async function requirePageUser(): Promise<Profile> {
  return (await pageUser()) ?? redirect("/login");
}

// True when the home page has something to come back to: dishes in the cart, or an order on its way.
export async function somethingWaiting(user: Profile): Promise<boolean> {
  const [cart, orders] = await Promise.all([getCart(user), listOrders(user, 1)]);
  const latest = orders[0]?.status;
  return cart.items.length > 0 || (latest !== undefined && latest !== "DELIVERED" && latest !== "CANCELLED");
}
