import type { Metadata } from "next";

import { Page } from "@/components/page";
import { requireAdminUser, serverApiClient } from "@/lib/api-server";

import { ProgramDetail } from "./program-detail";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const res = await serverApiClient.api.admin.programs[":id"].$get({ param: { id } });
  if (!res.ok) return { title: "Admin · Program" };
  const { program } = await res.json();
  return { title: `Admin · ${program.name}` };
}

export default async function AdminProgramDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdminUser();
  const { id } = await params;

  return (
    <Page title="Program" fallback="/admin/programs">
      <ProgramDetail programId={id} />
    </Page>
  );
}
