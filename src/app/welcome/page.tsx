import { redirect } from "next/navigation";

import { requireUser } from "@/lib/api-server";
import { welcomeEntryStep } from "@/lib/welcomeEntryStep";

// Forwards to the first unfinished step, or /myweb when done. Each step returns
// here, so this drives all progress (docs/design-welcome.md).
export default async function WelcomeIndexPage() {
  const me = await requireUser();
  const step = welcomeEntryStep(me.profile);
  redirect(step ? `/welcome/${step}` : "/myweb");
}
