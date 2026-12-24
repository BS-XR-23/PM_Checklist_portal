"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";

export function SettingsTabs({ sections }: { sections: { href: string; label: string }[] }) {
  const pathname = usePathname();
  const current = useRef<HTMLAnchorElement>(null);

  // On a phone the row scrolls sideways: keep the open tab in sight.
  useEffect(() => {
    current.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [pathname]);

  return (
    <nav aria-label="Settings" className="flex gap-1 overflow-x-auto px-4 sm:px-6">
      {sections.map((s) => {
        const active = pathname === s.href;
        return (
          <Link
            key={s.href}
            ref={active ? current : undefined}
            href={s.href}
            prefetch={false}
            aria-current={active ? "page" : undefined}
            className={clsx("whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium focus:outline-none focus-visible:rounded-md focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500", active ? "border-brand-600 text-brand-700" : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800")}
          >
            {s.label}
          </Link>
        );
      })}
    </nav>
  );
}
