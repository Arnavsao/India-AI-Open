import { Genie } from "./_ui/Genie";
import { requirePageUser } from "./_ui/session";
import { getCart } from "@/services/cart";
import { listOrders } from "@/services/orders";

export default async function Home() {
  const user = await requirePageUser();
  const [cart, orders] = await Promise.all([getCart(user), listOrders(user, 1)]);
  return <Genie userId={user.userId} name={user.name} place={user.address_line ? `${user.address_line}, ${user.city}` : user.city} initialCart={cart} initialOrder={orders[0] ?? null} />;
}
