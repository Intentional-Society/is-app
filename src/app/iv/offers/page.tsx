import type { Metadata } from "next";

import { WishesLinkWidget } from "@/components/iv/widgets/wishes-link-widget";
import { requireUser } from "@/lib/api-server";
import { titleFor } from "@/lib/page-titles";

export const metadata: Metadata = { title: titleFor("/iv/offers") };

export default async function IVOffersPage() {
  await requireUser();
  return (
    <main className="flex flex-col gap-2">
      <h1 className="text-2xl font-bold">Offers &amp; Needs</h1>
      <WishesLinkWidget />
    </main>
  );
}
