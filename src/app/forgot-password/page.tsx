import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { AppWordmark } from "@/components/app-wordmark";
import { CenteredPage } from "@/components/page";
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
      <p className="max-w-sm text-center text-base text-muted-foreground">
        Enter your email and we will send you a link to reset your password.
      </p>
      <ForgotPasswordForm />
      <p className="text-base text-muted-foreground">
        <Link href="/signin" className="underline text-muted-foreground hover:text-foreground">
          Back to sign in
        </Link>
      </p>
    </CenteredPage>
  );
}
