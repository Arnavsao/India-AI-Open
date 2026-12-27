import { Genie } from "./_ui/Genie";
import { requirePageUser } from "./_ui/session";
import { getCart } from "@/services/cart";
import { listOrders } from "@/services/orders";

export default async function Home() {
  const user = await requirePageUser();
  const [cart, orders] = await Promise.all([getCart(user), listOrders(user, 1)]);
  return <Genie userId={user.userId} name={user.name} initialCart={cart} initialOrder={orders[0] ?? null} />;
}
