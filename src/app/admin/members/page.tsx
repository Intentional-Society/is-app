import type { Metadata } from "next";

import { Page } from "@/components/page";
import { requireAdminUser } from "@/lib/api-server";
import { titleFor } from "@/lib/page-titles";

import { MemberEmailsPanel } from "./member-emails-panel";
import { MembersAdminPanel } from "./members-admin-panel";

export const metadata: Metadata = { title: titleFor("/admin/members") };

export default async function AdminMembersPage() {
  const admin = await requireAdminUser();

  return (
    <Page title="Members" fallback="/admin">
      <MembersAdminPanel currentUserId={admin.id} />

      <section className="flex w-full max-w-xl flex-col gap-2">
        <h2 className="text-lg font-semibold">Email addresses</h2>
        <MemberEmailsPanel />
      </section>
    </Page>
  );
}
