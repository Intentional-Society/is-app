"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import type { IVViewerTier } from "@/lib/iv/types";
import { cn } from "@/lib/utils";

type IVNavHref =
  | "/iv"
  | "/iv/funds"
  | "/iv/ventures"
  | "/iv/meetings"
  | "/iv/commons"
  | "/iv/offers"
  | "/iv/network"
  | "/iv/system";

type NavItem = {
  href: IVNavHref;
  label: string;
  requiresAuth?: boolean;
  requiresParticipant?: boolean;
};

const NAV_ITEMS: readonly NavItem[] = [
  { href: "/iv", label: "Overview" },
  { href: "/iv/funds", label: "Funds", requiresAuth: true },
  { href: "/iv/ventures", label: "Ventures", requiresAuth: true },
  { href: "/iv/meetings", label: "Meetings & Decisions", requiresAuth: true },
  { href: "/iv/commons", label: "Learning Commons", requiresAuth: true },
  { href: "/iv/offers", label: "Offers & Needs", requiresAuth: true },
  { href: "/iv/network", label: "Network Map", requiresAuth: true },
  { href: "/iv/system", label: "IV System & Treasury", requiresParticipant: true },
];

function tierBadge(tier: IVViewerTier): string {
  switch (tier) {
    case "iv_admin":
      return "IV Admin";
    case "iv_participant":
      return "IV Member";
    case "is_member":
      return "IS Web Public";
    default:
      return "Public Preview";
  }
}

export function IVShell({
  tier,
  programSlug,
  children,
}: {
  tier: IVViewerTier;
  programSlug: string | null;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const isSignedIn = tier !== "visitor";
  const isParticipant = tier === "iv_participant" || tier === "iv_admin";

  const visibleLinks = NAV_ITEMS.filter((item) => {
    if (item.requiresParticipant) return isParticipant;
    if (item.requiresAuth) return isSignedIn;
    return true;
  });

  return (
    <div className="min-h-screen w-full pt-12">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 pb-12 sm:px-8">
        <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Link href="/iv" className="text-lg font-bold tracking-tight hover:underline">
                Intentional Ventures
              </Link>
              <span className="rounded-full border border-border bg-background px-2.5 py-0.5 text-xs text-muted-foreground">
                {tierBadge(tier)}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              {isParticipant ? (
                <Link
                  href="/iv?view=public"
                  className="rounded-md border border-border px-2.5 py-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  Preview Public Page
                </Link>
              ) : null}
              {isSignedIn ? (
                <>
                  <Link
                    href="/myweb"
                    className="rounded-md border border-border px-2.5 py-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    IS Web Map
                  </Link>
                  {programSlug ? (
                    <Link
                      href={`/programs/${programSlug}`}
                      className="rounded-md border border-border px-2.5 py-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      Program Page
                    </Link>
                  ) : null}
                  <Link
                    href="/"
                    className="rounded-md bg-primary px-2.5 py-1 font-medium text-primary-foreground hover:opacity-90"
                  >
                    ← IS Web Home
                  </Link>
                </>
              ) : (
                <>
                  <Link
                    href={`/signin?next=${encodeURIComponent(pathname || "/iv")}`}
                    className="rounded-md bg-primary px-3 py-1 font-medium text-primary-foreground hover:opacity-90"
                  >
                    Sign in to IS Web
                  </Link>
                  <Link
                    href="/signup"
                    className="rounded-md border border-border px-3 py-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    Join with Invite
                  </Link>
                </>
              )}
            </div>
          </div>

          <nav aria-label="Intentional Ventures" className="flex flex-wrap gap-1.5 border-t border-border pt-3">
            {visibleLinks.map((item) => {
              const active =
                item.href === "/iv"
                  ? pathname === "/iv"
                  : pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "rounded-md px-2.5 py-1 text-sm transition-colors",
                    active
                      ? "bg-accent font-medium text-accent-foreground"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        {children}
      </div>
    </div>
  );
}
