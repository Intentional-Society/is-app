import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { AppWordmark } from "@/components/app-wordmark";
import { HelperText } from "@/components/helper-text";
import { CenteredPage } from "@/components/page";
import { TextLink } from "@/components/text-link";
import { titleFor } from "@/lib/page-titles";
import { getServerUser } from "@/lib/supabase/server-user";

import { ForgotPasswordForm } from "./forgot-password-form";

// Public page — opt back in to indexing (root layout is noindex by default).
export const metadata: Metadata = { title: titleFor("/forgot-password"), robots: { index: true, follow: true } };

export default async function ForgotPasswordPage() {
  const user = await getServerUser();
  if (user) {
    redirect("/");
  }

  return (
    <CenteredPage>
      <AppWordmark asLink />
      <HelperText size="base" className="max-w-sm text-center">
        Enter your email and we will send you a link to reset your password.
      </HelperText>
      <ForgotPasswordForm />
      <HelperText size="base">
        <TextLink href="/signin">Back to sign in</TextLink>
      </HelperText>
    </CenteredPage>
  );
}
