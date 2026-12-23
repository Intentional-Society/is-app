import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageHeader } from "@/components/page-header";
import { requireUser } from "@/lib/api-server";

import { RoundView } from "./round-view";

export const metadata: Metadata = { title: "Admin · Mixer round" };

export default async function AdminMixerRoundPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireUser();
  // Generic 404 for non-admins, matching the /admin hub page.
  if (!me.profile?.isAdmin) notFound();
  const { id } = await params;

  return (
    <main className="flex min-h-screen flex-col items-center gap-6 px-8 pb-8 pt-3">
      <PageHeader title="Mixer round" fallback="/admin/mixer" />
      <RoundView roundId={id} />
    </main>
  );
}
