"use client";

import { House, Menu, Moon, Settings, ShieldCheck, Sun, XIcon } from "lucide-react";
import { usePathname } from "next/navigation";
import { useLogger } from "next-axiom";
import { useState } from "react";

import { useAuth } from "@/components/auth-provider";
import { FreshLink } from "@/components/fresh-link";
import { Button, buttonVariants } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { clearNavHistory } from "@/lib/page-titles";
import { applyThemePreference, type ThemePreference } from "@/lib/theme";
import { useIsDark } from "@/lib/use-is-dark";
import { cn } from "@/lib/utils";

// Leaving through the menu starts a new breadcrumb trail. Each link closes the
// menu itself: a SheetClose would give it role="button".
type OnLeave = { onLeave: () => void };

function MenuLink({
  onLeave,
  className,
  ...link
}: Pick<React.ComponentProps<typeof FreshLink>, "href" | "className" | "children"> & OnLeave) {
  return <FreshLink {...link} onClick={onLeave} className={cn("rounded px-2 py-2 hover:bg-muted", className)} />;
}

// A plain anchor, because /me reads the hash on a full load or a hashchange, and
// next/link causes neither.
function MeTabLink({ tab, onLeave, ...anchor }: { tab: "profile" | "settings" } & OnLeave & React.ComponentProps<"a">) {
  return <a {...anchor} href={`/me#${tab}`} onClick={onLeave} />;
}

// buttonVariants, not <Button render>, which would give the link role="button".
function HomeLink() {
  return (
    <div className="fixed top-0 left-0 z-40 p-3" data-tour="home-icon">
      <FreshLink
        href="/"
        aria-label="Home"
        onClick={clearNavHistory}
        className={buttonVariants({ variant: "ghost", size: "icon" })}
      >
        <House />
      </FreshLink>
    </div>
  );
}

// The top-right corner: the hamburger trigger and the nav sheet it opens.
type MenuProps = { displayName: string | null; isAdmin: boolean; isIvParticipant: boolean };

function MenuSheet({ displayName, isAdmin, isIvParticipant }: MenuProps) {
  const { user } = useAuth();
  const log = useLogger();
  const isDark = useIsDark();
  const [open, setOpen] = useState(false);
  const leave = () => {
    clearNavHistory();
    setOpen(false);
  };

  const toggleTheme = () => {
    const next: ThemePreference = isDark ? "light" : "dark";
    applyThemePreference(next);
    // Mirror the settings-page selector's log so theme adoption is
    // countable per-person; `source` distinguishes which affordance.
    log.info("theme-selected", { theme: next, userId: user?.id ?? null, source: "nav" });
  };

  return (
    <div className="fixed top-0 right-0 z-40 p-3">
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger render={<Button variant="ghost" size="icon" aria-label="Open menu" />}>
          <Menu />
        </SheetTrigger>
        <SheetContent
          side="right"
          showCloseButton={false}
          className="data-[side=right]:w-[45%] data-[side=right]:sm:max-w-[14rem] gap-2"
        >
          <SheetHeader>
            <div className="flex items-center gap-1">
              <SheetTitle className="mr-auto">Menu</SheetTitle>
              <MeTabLink tab="settings" aria-label="Settings" onLeave={leave} className="rounded p-1.5 hover:bg-muted">
                <Settings className="h-4 w-4" />
              </MeTabLink>
              <button
                type="button"
                className="cursor-pointer rounded p-1.5 hover:bg-muted"
                aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
                onClick={toggleTheme}
              >
                {isDark ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
              </button>
              <SheetClose
                render={
                  <button type="button" className="cursor-pointer rounded p-1.5 hover:bg-muted" aria-label="Close">
                    <XIcon className="h-4 w-4" />
                  </button>
                }
              />
            </div>
            {displayName ? (
              <MeTabLink
                tab="profile"
                onLeave={leave}
                className="font-serif italic text-sm text-muted-foreground hover:underline"
              >
                {displayName}
              </MeTabLink>
            ) : null}
          </SheetHeader>
          <nav className="flex flex-1 flex-col gap-1 overflow-y-auto px-4 pb-4">
            <MenuLink onLeave={leave} href="/">
              Home
            </MenuLink>
            <MenuLink onLeave={leave} href="/programs">
              Programs
            </MenuLink>
            <MenuLink onLeave={leave} href="/members">
              Member directory
            </MenuLink>
            <MenuLink onLeave={leave} href="/intentions">
              Current intentions
            </MenuLink>
            <MenuLink onLeave={leave} href="/wishes">
              Wishes
            </MenuLink>
            <MenuLink onLeave={leave} href="/myweb">
              My web
            </MenuLink>
            <MenuLink onLeave={leave} href="/invites">
              Invite a friend
            </MenuLink>
            <MenuLink onLeave={leave} href="/about">
              About
            </MenuLink>
            {isIvParticipant ? (
              <MenuLink onLeave={leave} href="/iv">
                IV Dashboard
              </MenuLink>
            ) : null}
            <a
              href="https://docs.google.com/forms/d/e/1FAIpQLScXhdSxbQ3LxjiYhqN2fmuyy66SK292rTYEZV3QaHgzn1eVjA/viewform?usp=dialog"
              target="_blank"
              rel="noopener noreferrer"
              className="rounded px-2 py-2 hover:bg-muted"
            >
              Give Feedback
            </a>
            {isAdmin ? (
              <MenuLink onLeave={leave} href="/admin" className="flex items-center gap-2 text-success">
                <ShieldCheck className="h-4 w-4 shrink-0" />
                Admin dashboard
              </MenuLink>
            ) : null}
            <form action="/signout" method="post">
              <SheetClose
                render={
                  <button type="submit" className="w-full cursor-pointer rounded px-2 py-2 text-left hover:bg-muted">
                    Sign out
                  </button>
                }
              />
            </form>
          </nav>
        </SheetContent>
      </Sheet>
    </div>
  );
}

export function SiteHeader({ displayName, isAdmin, isIvParticipant }: MenuProps) {
  const { user } = useAuth();
  const pathname = usePathname();

  if (!user) return null;
  // The /welcome steps stay free of exits — no home link, no menu — so
  // members finish the sequence (#399).
  if (pathname.startsWith("/welcome")) return null;

  return (
    <header>
      {/* Invisible spotlight target for the /myweb farewell tour: one
       * strip covering the home icon and the menu (joyride steps take a
       * single target), sized to the icons' box (size-8 + p-3). */}
      <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 h-14" data-tour="top-bar" />
      <HomeLink />
      <MenuSheet displayName={displayName} isAdmin={isAdmin} isIvParticipant={isIvParticipant} />
    </header>
  );
}
