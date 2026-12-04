import type { Metadata } from "next";

import { MeetingsClient } from "@/components/iv/meetings/meetings-client";
import { requireUser, serverApiClient } from "@/lib/api-server";
import { titleFor } from "@/lib/page-titles";

export const metadata: Metadata = { title: titleFor("/iv/meetings") };

export default async function IVMeetingsPage() {
  const me = await requireUser();
  const [meetingsRes, entitiesRes] = await Promise.all([
    serverApiClient.api.iv.meetings.$get(),
    serverApiClient.api.iv.entities.$get(),
  ]);
  if (!meetingsRes.ok) throw new Error(`Failed to load IV meetings: ${meetingsRes.status}`);
  if (!entitiesRes.ok) throw new Error(`Failed to load IV entities: ${entitiesRes.status}`);

  const [{ viewer, sessions, decisions }, { entities }] = await Promise.all([meetingsRes.json(), entitiesRes.json()]);

  return (
    <MeetingsClient
      initialSessions={sessions}
      initialDecisions={decisions}
      entities={entities}
      viewer={viewer}
      currentUserId={me.id}
      renderedAtIso={new Date().toISOString()}
    />
  );
}
