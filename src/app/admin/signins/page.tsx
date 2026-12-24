import type { Metadata } from "next";

import { Page } from "@/components/page";
import { requireAdminUser } from "@/lib/api-server";
import { titleFor } from "@/lib/page-titles";

import { SigninsAdminPanel } from "./signins-admin-panel";

export const metadata: Metadata = { title: titleFor("/admin/signins") };

export default async function AdminSigninsPage() {
  await requireAdminUser();

  return (
    <Page title="Sign-ins" fallback="/admin">
      <SigninsAdminPanel />
    </Page>
  );
}
