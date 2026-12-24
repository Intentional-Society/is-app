import type { Metadata } from "next";

import { Page } from "@/components/page";
import { requireUser } from "@/lib/api-server";
import { titleFor } from "@/lib/page-titles";

import { ProgramsList } from "./programs-list";

export const metadata: Metadata = { title: titleFor("/programs") };

export default async function ProgramsPage() {
  await requireUser();

  return (
    <Page title="Programs">
      <p className="w-full max-w-5xl text-base text-muted-foreground">
        Browse programs and join the ones that interest you.
      </p>
      <ProgramsList />
    </Page>
  );
}
