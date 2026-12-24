import type { Metadata } from "next";
import type { ComponentProps, ReactNode } from "react";

import { HelperText } from "@/components/helper-text";
import { Page } from "@/components/page";
import { QueryProvider } from "@/components/query-provider";
import { SectionHeading } from "@/components/section-heading";
import { TextLink } from "@/components/text-link";
import { requireAdminUser, serverApiClient } from "@/lib/api-server";
import { titleFor } from "@/lib/page-titles";

import { AdminHidden } from "./admin-hidden";
import { AdminHints } from "./admin-hints";
import { ButtondownSyncButtons } from "./buttondown-sync-buttons";

export const metadata: Metadata = { title: titleFor("/admin") };

function AdminSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex w-full max-w-xl flex-col gap-2">
      <SectionHeading>{title}</SectionHeading>
      {children}
    </section>
  );
}

function AdminLink(props: ComponentProps<typeof TextLink>) {
  return <TextLink className="text-sm hover:no-underline" {...props} />;
}

export default async function AdminPage() {
  await requireAdminUser();

  const res = await serverApiClient.api.admin.appsettings.$get();
  if (!res.ok) throw new Error(`Failed to load app settings: ${res.status}`);
  const { appSettings } = await res.json();

  return (
    <Page title="Admin">
      <AdminSection title="App settings">
        {Object.keys(appSettings).length === 0 ? (
          <HelperText>No settings yet.</HelperText>
        ) : (
          <pre className="rounded border border-border bg-muted/50 p-3 text-xs">
            {JSON.stringify(appSettings, null, 2)}
          </pre>
        )}
      </AdminSection>

      <AdminSection title="Programs">
        <AdminLink href="/admin/programs">Manage programs →</AdminLink>
      </AdminSection>

      <AdminSection title="Invites">
        <AdminLink href="/admin/invites">Manage invites →</AdminLink>
      </AdminSection>

      <AdminSection title="Members">
        <AdminLink href="/admin/members">Manage members →</AdminLink>
        <AdminLink href="/admin/signins">View sign-ins →</AdminLink>
      </AdminSection>

      <QueryProvider>
        <AdminSection title="Web">
          <AdminHints />
        </AdminSection>

        <AdminSection title="Hidden accounts">
          <AdminHidden />
        </AdminSection>

        <AdminSection title="Buttondown sync">
          <ButtondownSyncButtons />
        </AdminSection>
      </QueryProvider>
    </Page>
  );
}
