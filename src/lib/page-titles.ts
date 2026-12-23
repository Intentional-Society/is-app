// Page names, for document titles (titleFor) and breadcrumb labels
// (labelForPath). A new page needs an entry here and `titleFor("/route")` in
// its metadata. Client code imports this too, so no server-only deps.

export type PageTitle = {
  // Document <title>, before the "IS Web: %s" prefix the layout adds.
  title: string;
  // A shorter back-link label; defaults to `title`.
  crumb?: string;
};

// `satisfies` keeps the literal keys, so a mistyped titleFor path won't compile.
export const PAGE_TITLES = {
  "/members": { title: "Member directory", crumb: "Directory" },
  "/myweb": { title: "My web" },
  "/programs": { title: "Programs" },
  "/me": { title: "My page" },
  "/invites": { title: "Invites" },
  "/about": { title: "About" },
  "/intentions": { title: "Current intentions" },
  "/wishes": { title: "Wishes" },
  "/admin": { title: "Admin" },
  "/admin/members": { title: "Admin · Members", crumb: "Admin members" },
  "/admin/programs": { title: "Admin · Programs", crumb: "Admin programs" },
  "/admin/invites": { title: "Admin · Invites", crumb: "Admin invites" },
  "/admin/signins": { title: "Admin · Sign-ins", crumb: "Admin sign-ins" },
  "/admin/mixer": { title: "Admin · Mixer", crumb: "Admin mixer" },
  "/signin": { title: "Sign in" },
  "/signup": { title: "Sign up" },
  "/forgot-password": { title: "Forgot password" },
  "/auth/reset-password": { title: "Set new password" },
  "/welcome/agreements": { title: "Welcome · Agreements" },
  "/welcome/profile": { title: "Welcome · Profile" },
  "/welcome/programs": { title: "Welcome · Programs" },
  "/colors": { title: "Theme palette" },
  "/iv": { title: "Intentional Ventures", crumb: "IV" },
  "/iv/activity": { title: "IV · Activity", crumb: "Activity" },
  "/iv/funds": { title: "IV · Funds", crumb: "Funds" },
  "/iv/ventures": { title: "IV · Ventures & Projects", crumb: "Ventures" },
  "/iv/meetings": { title: "IV · Meetings & Decisions", crumb: "Meetings" },
  "/iv/commons": { title: "IV · Learning Commons", crumb: "Learning Commons" },
  "/iv/offers": { title: "IV · Offers & Needs", crumb: "Offers & Needs" },
  "/iv/network": { title: "IV · Network Map", crumb: "IV Network" },
  "/iv/system": { title: "IV · System & Treasury", crumb: "IV System" },
} satisfies Record<string, PageTitle>;

// The home page keeps the layout's unprefixed title.default, so isn't here.
export function titleFor(pathname: keyof typeof PAGE_TITLES): string {
  return PAGE_TITLES[pathname].title;
}

// A detail page's breadcrumb can't know the entity's name, so it uses the
// parent section's label. Longest prefix first.
const CRUMB_PREFIXES: ReadonlyArray<readonly [string, string]> = [
  ["/admin/programs/", "Admin programs"],
  ["/admin/mixer/", "Admin mixer"],
  ["/programs/", "Programs"],
  ["/members/", "Member"],
  ["/iv/funds/", "Funds"],
  ["/iv/ventures/", "Ventures"],
  ["/iv/commons/", "Learning Commons"],
];

// The back-link label for any path, with "Back" as a last resort.
export function labelForPath(pathname: string): string {
  if (pathname === "/") return "Home";
  const entry = (PAGE_TITLES as Record<string, PageTitle>)[pathname];
  if (entry) return entry.crumb ?? entry.title;
  for (const [prefix, label] of CRUMB_PREFIXES) {
    if (pathname.startsWith(prefix)) return label;
  }
  return "Back";
}

// ── Nav-history storage: the breadcrumb's referrer stack ──────────────
// Written by NavigationHistory, read by BreadcrumbLink, cleared by the
// side-nav menu (a section jump shouldn't leave a stale "back" target).
export const HISTORY_KEY = "isweb-nav-history";

// BreadcrumbLink reads only the top of the stack.
export const HISTORY_LIMIT = 10;

export function clearNavHistory(): void {
  try {
    window.sessionStorage.removeItem(HISTORY_KEY);
  } catch {
    // sessionStorage may be blocked; the breadcrumb falls back without it.
  }
}
