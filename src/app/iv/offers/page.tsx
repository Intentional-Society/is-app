import type { Metadata } from "next";
import Link from "next/link";

import { HelperText } from "@/components/helper-text";
import { requireUser } from "@/lib/api-server";
import { ORANGE_FEATURE_DEPENDENCIES } from "@/lib/iv/adapters";
import { titleFor } from "@/lib/page-titles";

export const metadata: Metadata = { title: titleFor("/iv/offers") };

export default async function IVOffersPage() {
  await requireUser();
  const wishesDep = ORANGE_FEATURE_DEPENDENCIES.find((d) => d.key === "wishes");

  return (
    <main className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Offers & Needs (IS Web Wishes Adapter)</h1>
        <HelperText>
          {wishesDep?.summary ?? "Connects directly to IS Web Wishes without duplicating profile data."}
        </HelperText>
      </div>

      <section className="rounded-xl border border-dashed border-border bg-card p-6">
        <h2 className="text-base font-semibold">Orange Feature Integration Contract</h2>
        <HelperText className="mt-2">{wishesDep?.ivIntegrationHook}</HelperText>
        <HelperText size="xs" className="mt-2">
          Reference spec: <code>{wishesDep?.specPath}</code> (GitHub Issue #656).
        </HelperText>
        <div className="mt-4 flex flex-wrap gap-3 text-sm">
          <Link
            href="/intentions"
            className="rounded-md bg-primary px-3 py-1.5 text-primary-foreground hover:opacity-90"
          >
            View IS Web Current Intentions →
          </Link>
          <Link href="/members" className="rounded-md border border-border px-3 py-1.5 hover:bg-muted">
            Browse Member Directory →
          </Link>
        </div>
      </section>
    </main>
  );
}
