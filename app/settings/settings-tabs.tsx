"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { PILL_BAR, pillItemClass } from "@/components/ui/dashboard";

export function SettingsTabs({ sections }: { sections: { href: string; label: string }[] }) {
  const pathname = usePathname();
  const current = useRef<HTMLAnchorElement>(null);

  // On a phone the bar wraps; keep the open tab in sight all the same.
  useEffect(() => {
    current.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [pathname]);

  return (
    <nav aria-label="Settings" className={PILL_BAR}>
      {sections.map((s) => {
        const active = pathname === s.href;
        return (
          <Link
            key={s.href}
            ref={active ? current : undefined}
            href={s.href}
            prefetch={false}
            aria-current={active ? "page" : undefined}
            className={pillItemClass(active)}
          >
            {s.label}
          </Link>
        );
      })}
    </nav>
  );
}
