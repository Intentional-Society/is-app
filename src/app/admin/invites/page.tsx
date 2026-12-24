import type { Metadata } from "next";

import { Page } from "@/components/page";
import { requireAdminUser } from "@/lib/api-server";
import { titleFor } from "@/lib/page-titles";

import { InvitesAdmin } from "./invites-admin";

export const metadata: Metadata = { title: titleFor("/admin/invites") };

export default async function AdminInvitesPage() {
  await requireAdminUser();

  return (
    <Page title="Invites" fallback="/admin">
      <InvitesAdmin />
    </Page>
  );
}
