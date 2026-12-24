import type { Metadata } from "next";

import { HelperText } from "@/components/helper-text";
import { requireUser } from "@/lib/api-server";
import type { Me } from "@/lib/api-types";
import { titleFor } from "@/lib/page-titles";

import { WelcomeTabs } from "./welcome-tabs";

export const metadata: Metadata = { title: titleFor("/welcome/profile") };

// Step 2 of the welcome flow: fill in or review profile data, then meet
// the Settings tab (one-step tour) before continuing. Saving the form
// stamps lastUpdatedProfile via PUT /me; the Continue button advances.
export default async function WelcomeProfilePage() {
  const me: Me = await requireUser();

  return (
    <>
      <div className="flex flex-col items-center gap-3 text-center">
        <h1 className="text-4xl font-bold">Your profile</h1>
        <HelperText size="base" className="max-w-md">
          Tell us a little about yourself.
        </HelperText>
      </div>
      <WelcomeTabs profile={me.profile} />
    </>
  );
}
