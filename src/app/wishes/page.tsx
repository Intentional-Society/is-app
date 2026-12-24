import { dehydrate, HydrationBoundary, QueryClient } from "@tanstack/react-query";
import type { Metadata } from "next";

import { Page } from "@/components/page";
import { QueryProvider } from "@/components/query-provider";
import { requireUser, serverApiClient } from "@/lib/api-server";
import { HYDRATED_STALE_TIME } from "@/lib/hydrated-stale-time";
import { titleFor } from "@/lib/page-titles";

import { DiscoverWishes } from "./discover-wishes";
import { MyWishes } from "./my-wishes";
import { discoverWishesQueryKey, wishesQueryKey } from "./query-keys";
import { WishesTabs } from "./wishes-tabs";

export const metadata: Metadata = { title: titleFor("/wishes") };

export default async function WishesPage() {
  const user = await requireUser();

  const queryClient = new QueryClient();
  await Promise.all([
    queryClient.prefetchQuery({
      queryKey: wishesQueryKey(),
      queryFn: async () => {
        const res = await serverApiClient.api.wishes.$get();
        if (!res.ok) throw new Error(`wishes SSR: ${res.status}`);
        return res.json();
      },
      staleTime: HYDRATED_STALE_TIME,
    }),
    queryClient.prefetchQuery({
      queryKey: discoverWishesQueryKey(),
      queryFn: async () => {
        const res = await serverApiClient.api.wishes.discover.$get();
        if (!res.ok) throw new Error(`wishes discover SSR: ${res.status}`);
        return res.json();
      },
      staleTime: HYDRATED_STALE_TIME,
    }),
  ]);

  return (
    <QueryProvider>
      <HydrationBoundary state={dehydrate(queryClient)}>
        <Page title="Wishes">
          <WishesTabs
            myWishes={<MyWishes currentUserId={user.id} />}
            discover={<DiscoverWishes currentUserId={user.id} />}
          />
        </Page>
      </HydrationBoundary>
    </QueryProvider>
  );
}
