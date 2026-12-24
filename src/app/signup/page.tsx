import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { AppWordmark } from "@/components/app-wordmark";
import { HelperText } from "@/components/helper-text";
import { CenteredPage } from "@/components/page";
import { TextLink } from "@/components/text-link";
import { titleFor } from "@/lib/page-titles";
import { getServerUser } from "@/lib/supabase/server-user";

import { SignupForm } from "./signup-form";

// Public page — opt back in to indexing (root layout is noindex by default).
export const metadata: Metadata = { title: titleFor("/signup"), robots: { index: true, follow: true } };

type SignupPageProps = {
  searchParams: Promise<{ code?: string }>;
};

export default async function SignupPage({ searchParams }: SignupPageProps) {
  const user = await getServerUser();
  if (user) {
    // Already signed in — nothing to do here.
    redirect("/");
  }

  const { code } = await searchParams;

  return (
    <CenteredPage>
      <AppWordmark asLink />
      <SignupForm
        initialCode={code ?? ""}
        intro="You've been invited to join! If your link has prefilled the code below, just hit the 'Sign up!' button to get going. Otherwise, paste in the invite code."
      />
      <HelperText size="base">
        Already a member? <TextLink href="/signin">Sign in</TextLink>
      </HelperText>
    </CenteredPage>
  );
}
