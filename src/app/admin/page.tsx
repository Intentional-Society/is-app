import type { Metadata } from "next";

import { Page } from "@/components/page";
import { QueryProvider } from "@/components/query-provider";
import { TextLink } from "@/components/text-link";
import { requireAdminUser, serverApiClient } from "@/lib/api-server";
import { titleFor } from "@/lib/page-titles";

import { AdminHidden } from "./admin-hidden";
import { AdminHints } from "./admin-hints";
import { ButtondownSyncButtons } from "./buttondown-sync-buttons";

export const metadata: Metadata = { title: titleFor("/admin") };

export default async function AdminPage() {
  await requireAdminUser();

  const res = await serverApiClient.api.admin.appsettings.$get();
  if (!res.ok) throw new Error(`Failed to load app settings: ${res.status}`);
  const { appSettings } = await res.json();

  return (
    <Page title="Admin">
      <section className="flex w-full max-w-xl flex-col gap-2">
        <h2 className="text-lg font-semibold">App settings</h2>
        {Object.keys(appSettings).length === 0 ? (
          <p className="text-sm text-muted-foreground">No settings yet.</p>
        ) : (
          <pre className="rounded border border-border bg-muted/50 p-3 text-xs">
            {JSON.stringify(appSettings, null, 2)}
          </pre>
        )}
      </section>

      <section className="flex w-full max-w-xl flex-col gap-2">
        <h2 className="text-lg font-semibold">Programs</h2>
        <TextLink href="/admin/programs" className="text-sm hover:no-underline">
          Manage programs →
        </TextLink>
      </section>

      <section className="flex w-full max-w-xl flex-col gap-2">
        <h2 className="text-lg font-semibold">Invites</h2>
        <TextLink href="/admin/invites" className="text-sm hover:no-underline">
          Manage invites →
        </TextLink>
      </section>

      <section className="flex w-full max-w-xl flex-col gap-2">
        <h2 className="text-lg font-semibold">Members</h2>
        <TextLink href="/admin/members" className="text-sm hover:no-underline">
          Manage members →
        </TextLink>
        <TextLink href="/admin/signins" className="text-sm hover:no-underline">
          View sign-ins →
        </TextLink>
      </section>

      <QueryProvider>
        <section className="flex w-full max-w-xl flex-col gap-2">
          <h2 className="text-lg font-semibold">Web</h2>
          <AdminHints />
        </section>

        <section className="flex w-full max-w-xl flex-col gap-2">
          <h2 className="text-lg font-semibold">Hidden accounts</h2>
          <AdminHidden />
        </section>

        <section className="flex w-full max-w-xl flex-col gap-2">
          <h2 className="text-lg font-semibold">Buttondown sync</h2>
          <ButtondownSyncButtons />
        </section>
      </QueryProvider>
    </Page>
  );
}
