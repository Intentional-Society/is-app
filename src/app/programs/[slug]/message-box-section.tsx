import { dehydrate, HydrationBoundary, QueryClient } from "@tanstack/react-query";

import { HelperText } from "@/components/helper-text";
import { SectionHeading } from "@/components/section-heading";
import { serverApiClient } from "@/lib/api-server";

import { MessageBox } from "./message-box";
import { MESSAGE_BOX_CARD_CLASSNAME } from "./message-box-card";
import { messageBoxQueryKey } from "./query-keys";

// Prefetches the box so the client mounts on a warm cache
// (docs/design-programs.md, "Rendering").
export async function MessageBoxSection({ programId }: { programId: string }) {
  const queryClient = new QueryClient();
  await queryClient.prefetchQuery({
    queryKey: messageBoxQueryKey(programId),
    queryFn: async () => {
      const res = await serverApiClient.api.programs[":id"]["message-box"].$get({ param: { id: programId } });
      if (!res.ok) throw new Error(`programs/${programId}/message-box SSR: ${res.status}`);
      return res.json();
    },
  });

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <MessageBox programId={programId} />
    </HydrationBoundary>
  );
}

export function MessageBoxFallback() {
  return (
    <section aria-busy="true" className={MESSAGE_BOX_CARD_CLASSNAME}>
      <SectionHeading as="h3" variant="label">
        Message box
      </SectionHeading>
      <HelperText>Loading…</HelperText>
    </section>
  );
}
