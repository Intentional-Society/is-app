"use client";

import type { UrlObject } from "node:url";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

import { FreshLink } from "@/components/fresh-link";
import { HISTORY_KEY, labelForPath } from "@/lib/page-titles";

type Props = {
  fallback: string;
  className?: string;
};

// shrink-0 + nowrap: the link sits in tight justify-between title rows
// and must not wrap "← Label" onto two lines when the title is long.
const DEFAULT_CLASSES = "shrink-0 whitespace-nowrap text-base text-muted-foreground hover:text-foreground";

// Renders the page's fallback first, so SSR and hydration agree, then an effect
// upgrades it to "← <previous>" from NavigationHistory.
export function BreadcrumbLink({ fallback, className }: Props) {
  const pathname = usePathname();
  const [previous, setPrevious] = useState<string | null>(null);

  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(HISTORY_KEY);
      if (!raw) {
        setPrevious(null);
        return;
      }
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        setPrevious(null);
        return;
      }
      for (let i = parsed.length - 1; i >= 0; i--) {
        const entry = parsed[i];
        if (typeof entry === "string" && entry !== pathname) {
          setPrevious(entry);
          return;
        }
      }
      setPrevious(null);
    } catch {
      setPrevious(null);
    }
  }, [pathname]);

  // typedRoutes requires a known route or a UrlObject — the in-app
  // pathname stack holds arbitrary strings, so we hand FreshLink a UrlObject.
  const target = previous ?? fallback;
  const href: UrlObject = { pathname: target };
  return (
    <FreshLink href={href} className={className ?? DEFAULT_CLASSES}>
      ← {labelForPath(target)}
    </FreshLink>
  );
}
