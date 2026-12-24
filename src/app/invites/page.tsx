import type { Metadata } from "next";

import { Page } from "@/components/page";
import { requireUser } from "@/lib/api-server";
import { titleFor } from "@/lib/page-titles";

import { InvitesPanel } from "./invites-panel";

export const metadata: Metadata = { title: titleFor("/invites") };

export default async function InvitesPage() {
  const me = await requireUser();

  return (
    <Page title="Invites">
      <InvitesPanel me={me} />
    </Page>
  );
}
