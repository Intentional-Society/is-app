import type { Metadata } from "next";

import { Page } from "@/components/page";
import { requireAdminUser } from "@/lib/api-server";
import { titleFor } from "@/lib/page-titles";

import { ProgramsAdmin } from "./programs-admin";

export const metadata: Metadata = { title: titleFor("/admin/programs") };

export default async function AdminProgramsPage() {
  await requireAdminUser();

  return (
    <Page title="Programs" fallback="/admin">
      <ProgramsAdmin />
    </Page>
  );
}
