import type { Metadata } from "next";

import { IVPage } from "@/components/iv/iv-page";
import { WishesLinkWidget } from "@/components/iv/widgets/wishes-link-widget";
import { requireUser } from "@/lib/api-server";
import { titleFor } from "@/lib/page-titles";

export const metadata: Metadata = { title: titleFor("/iv/offers") };

export default async function IVOffersPage() {
  await requireUser();
  return (
    <IVPage title="Offers & Needs">
      <WishesLinkWidget />
    </IVPage>
  );
}
