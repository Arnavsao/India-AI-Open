"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { api } from "./api";
import { Icon } from "./icons";

const LINKS = [
  { href: "/", label: "Order" },
  { href: "/settings", label: "Settings" },
  { href: "/connect", label: "Connect" },
];

export function Header() {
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
    <header className="flex h-14 shrink-0 items-center border-b border-line px-3 sm:px-4">
      <Link href="/" className="flex items-center gap-1.5 text-xl font-bold tracking-tight text-leaf">
        <Icon name="leaf" /> Twiggy
      </Link>
      <nav aria-label="Main" className="ml-auto flex items-center text-[0.95rem]">
        {LINKS.map(({ href, label }) => (
          <Link key={href} href={href} aria-current={path === href ? "page" : undefined}
            className="flex min-h-11 items-center px-1.5 text-soft hover:text-ink aria-[current=page]:font-semibold aria-[current=page]:text-ink sm:px-3">
            {label}
          </Link>
        ))}
        <button type="button" onClick={logOut} className="min-h-11 whitespace-nowrap px-1.5 text-soft hover:text-ink sm:px-3">Log out</button>
      </nav>
    </header>
  );
}
