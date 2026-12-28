"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { api } from "./api";
import { Icon, Mark, type IconName } from "./icons";

const LINKS: { href: string; label: string; icon: IconName }[] = [
  { href: "/", label: "Order with Genie", icon: "spark" },
  { href: "/settings", label: "Food settings", icon: "sliders" },
  { href: "/connect", label: "Connect an assistant", icon: "plug" },
];

// place: where the food goes, shown beside the name the way delivery apps do. liveOrder: an order is on its way.
export function Header({ place, liveOrder = false }: { place?: string; liveOrder?: boolean }) {
  const path = usePathname();
  const router = useRouter();

  async function logOut() {
    await api("POST", "/api/auth/logout").catch(() => {});
    // The saved chat belongs to this user, so it must not greet the next one.
    sessionStorage.clear();
    router.replace("/login");
    router.refresh();
  }

  return (
    <header className="z-20 flex h-16 shrink-0 items-center gap-3 border-b border-line bg-card/85 px-3 backdrop-blur-md sm:px-5">
      <Link href="/" className="press flex items-center gap-2.5 rounded-xl" aria-label="Twiggy, home">
        <Mark />
        <span className="text-xl font-bold tracking-tight max-sm:hidden">twiggy</span>
      </Link>
      {place && (
        <Link href="/settings" className="press flex min-h-11 min-w-0 items-center gap-1.5 rounded-full px-2.5 hover:bg-fire-tint" aria-label={`Delivering to ${place}. Change it in settings`}>
          <Icon name="pin" className="size-5 text-fire" />
          <span className="truncate text-sm font-semibold">{place}</span>
          <Icon name="down" className="size-4 text-soft" />
        </Link>
      )}
      <nav aria-label="Main" className="ml-auto flex items-center gap-0.5">
        {LINKS.map(({ href, label, icon }) => (
          <Link key={href} href={href} aria-label={label} aria-current={path === href ? "page" : undefined}
            className="icon-btn tip tip-end aria-[current=page]:bg-fire-tint aria-[current=page]:text-fire-strong">
            <Icon name={icon} />
            {href === "/" && liveOrder && <span className="dot top-2 right-2" />}
          </Link>
        ))}
        <span className="mx-1 h-6 w-px bg-line" />
        <button type="button" onClick={logOut} aria-label="Log out" className="icon-btn tip tip-end"><Icon name="logout" /></button>
      </nav>
    </header>
  );
}
