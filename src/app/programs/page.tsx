import type { Metadata } from "next";

import { HelperText } from "@/components/helper-text";
import { Page } from "@/components/page";
import { requireUser } from "@/lib/api-server";
import { titleFor } from "@/lib/page-titles";

import { ProgramsList } from "./programs-list";

export const metadata: Metadata = { title: titleFor("/programs") };

export default async function ProgramsPage() {
  await requireUser();

  return (
    <Page title="Programs">
      <HelperText size="base" className="w-full max-w-5xl">
        Browse programs and join the ones that interest you.
      </HelperText>
      <ProgramsList />
    </Page>
  );
}
