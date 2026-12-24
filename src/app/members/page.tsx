import type { Metadata } from "next";

import { Page } from "@/components/page";
import { requireUser, serverApiClient } from "@/lib/api-server";
import type { MemberSummary } from "@/lib/api-types";
import { titleFor } from "@/lib/page-titles";

import { MembersList } from "./members-list";

export const metadata: Metadata = { title: titleFor("/members") };

export default async function MembersPage() {
  await requireUser();

  const res = await serverApiClient.api.members.$get();
  if (!res.ok) throw new Error(`Failed to load members: ${res.status}`);
  const { members }: { members: MemberSummary[] } = await res.json();

  return (
    <Page title="Member directory">
      <MembersList members={members} />
    </Page>
  );
}
