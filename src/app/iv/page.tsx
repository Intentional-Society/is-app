import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { RefreshOnStale } from "@/components/refresh-on-stale";
import { loadMe } from "@/lib/api-server";

export const metadata: Metadata = { title: "IV Dashboard" };

type PlaceholderCardProps = {
  title: string;
  description: string;
  badge?: string;
};

function PlaceholderCard({ title, description, badge }: PlaceholderCardProps) {
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-border bg-card p-5">
      <div className="flex items-start justify-between gap-2">
        <h3 className="text-lg font-semibold text-card-foreground">{title}</h3>
        {badge && (
          <span className="rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground">{badge}</span>
        )}
      </div>
      <p className="text-sm text-muted-foreground">{description}</p>
    </div>
  );
}

type NavCardProps = {
  href: React.ComponentProps<typeof Link>["href"];
  title: string;
  description: string;
};

function NavCard({ href, title, description }: NavCardProps) {
  return (
    <Link
      href={href}
      className="group flex flex-col gap-2 rounded-xl border border-border bg-card p-5 transition-all hover:border-primary/40 hover:bg-accent hover:shadow-sm"
    >
      <h3 className="text-lg font-semibold text-card-foreground group-hover:text-accent-foreground">{title}</h3>
      <p className="text-sm text-muted-foreground">{description}</p>
    </Link>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="font-sans text-sm font-semibold uppercase tracking-wide text-muted-foreground" aria-hidden="true">
      {children}
    </p>
  );
}

export default async function IVDashboard() {
  const me = await loadMe();
  if (!me) redirect("/signin");

  const greeting = me.profile?.displayName ? `Welcome, ${me.profile.displayName}` : "Welcome back";

  return (
    <main className="flex min-h-screen flex-col items-center gap-8 p-8 pt-12">
      <RefreshOnStale />

      <div className="flex flex-col items-center gap-2">
        <h1 className="text-4xl font-bold">Intentional Ventures</h1>
        <p className="font-serif italic text-muted-foreground">{greeting}.</p>
      </div>

      <div className="flex w-full max-w-lg flex-col gap-6">
        {/* Projects */}
        <section aria-label="Projects" className="flex flex-col gap-3">
          <SectionLabel>Projects</SectionLabel>
          <div className="grid gap-4 sm:grid-cols-2">
            <PlaceholderCard
              title="Project Alpha"
              description="Coming soon — project details will appear here."
              badge="Placeholder"
            />
            <PlaceholderCard
              title="Project Beta"
              description="Coming soon — project details will appear here."
              badge="Placeholder"
            />
          </div>
        </section>

        {/* Funds */}
        <section aria-label="Funds" className="flex flex-col gap-3">
          <SectionLabel>Funds</SectionLabel>
          <div className="grid gap-4 sm:grid-cols-2">
            <PlaceholderCard
              title="General Fund"
              description="Coming soon — fund details and balances will appear here."
              badge="Placeholder"
            />
            <PlaceholderCard
              title="Seed Fund"
              description="Coming soon — fund details and balances will appear here."
              badge="Placeholder"
            />
          </div>
        </section>

        {/* Members */}
        <section aria-label="Members" className="flex flex-col gap-3">
          <SectionLabel>Members</SectionLabel>
          <div className="grid gap-4 sm:grid-cols-2">
            <NavCard href="/members" title="Member directory" description="Browse all IS Web members." />
            <PlaceholderCard
              title="IV Members"
              description="Coming soon — IVers will be listed here."
              badge="Placeholder"
            />
          </div>
        </section>
      </div>
    </main>
  );
}
