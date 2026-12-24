import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { ComponentProps, ReactNode } from "react";

import { AppWordmark } from "@/components/app-wordmark";
import { HelperText } from "@/components/helper-text";
import { CenteredPage } from "@/components/page";
import { RefreshOnStale } from "@/components/refresh-on-stale";
import { SectionHeading } from "@/components/section-heading";
import { TextLink } from "@/components/text-link";
import { buttonVariants } from "@/components/ui/button";
import { cardVariants } from "@/components/ui/card";
import { loadMe } from "@/lib/api-server";
import { cn } from "@/lib/utils";
import { welcomeEntryStep } from "@/lib/welcomeEntryStep";

// Public landing page — opt back in to indexing (root layout is noindex by default).
export const metadata: Metadata = { robots: { index: true, follow: true } };

function LoggedOutHome() {
  return (
    <CenteredPage className="gap-8">
      <AppWordmark />
      <HelperText size="base" className="w-full max-w-sm text-center">
        This site is for network members. Don&apos;t have an invite?{" "}
        <TextLink href="https://www.intentionalsociety.org/connect#connection-calls">Join a Connection Call</TextLink>{" "}
        to introduce yourself! In the meantime,{" "}
        <TextLink href="https://www.intentionalsociety.org/web">read more here</TextLink>.
      </HelperText>

      <div className="flex w-full max-w-sm flex-col gap-3">
        <Link href="/signin" className={buttonVariants({ className: "w-full" })}>
          Sign in
        </Link>
        <Link href="/signup" className={buttonVariants({ className: "w-full" })}>
          Join with an invite code
        </Link>
      </div>
    </CenteredPage>
  );
}

type NavCardProps = ComponentProps<typeof Link> & { title: string; description: string };

function NavCard({ title, description, ...link }: NavCardProps) {
  return (
    <Link
      {...link}
      className={cn(cardVariants({ link: true }), "group flex flex-col gap-2 transition-all hover:shadow-sm")}
    >
      <SectionHeading as="h3" className="text-card-foreground group-hover:text-accent-foreground">
        {title}
      </SectionHeading>
      <HelperText>{description}</HelperText>
    </Link>
  );
}

function HomeSection({ title, children }: { title: string; children: ReactNode }) {
  const id = `home-${title.toLowerCase()}`;
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <SectionHeading id={id} variant="label" className="text-sm">
        {title}
      </SectionHeading>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </section>
  );
}

function LoggedInHome({ displayName }: { displayName: string | null }) {
  const greeting = displayName ? `Welcome, ${displayName}` : "Welcome back";

  return (
    <main className="flex min-h-screen flex-col items-center gap-8 p-8 pt-12">
      {/* Safe-refresh point: get a stale tab onto the latest build on
          arrival, before any interaction (docs/strategy-deployment.md). */}
      <RefreshOnStale />
      <div className="flex flex-col items-center gap-2">
        <h1 className="text-4xl font-bold">The IS Web App</h1>
        <p className="font-serif italic text-muted-foreground">{greeting}. What would you like to do?</p>
        <HelperText size="base" className="mt-2 max-w-md text-center">
          We&apos;re actively building across this app still, but please try everything here — especially setting up
          your Web connections! Send any feedback to{" "}
          <TextLink href="mailto:devteam@mail.intentionalsociety.org">devteam@mail.intentionalsociety.org</TextLink>
        </HelperText>
      </div>

      <div className="flex w-full max-w-lg flex-col gap-6">
        <HomeSection title="Community">
          <NavCard href="/programs" title="Programs" description="Explore and join IS Web programs." />
          <NavCard href="/members" title="Member directory" description="Browse and find other members." />
          <NavCard
            href="/intentions"
            title="Current intentions"
            description="See what the whole network is working toward."
          />
          <NavCard href="/wishes" title="Wishes" description="Share what you're wishing for and discover others'." />
        </HomeSection>

        <HomeSection title="Personal">
          <NavCard href="/myweb" title="My web" description="Build your relational map by adding connections!" />
          <NavCard href="/me" title="My page" description="Edit your profile and app settings." />
        </HomeSection>

        <HomeSection title="System">
          <NavCard
            href="/invites"
            title="Invite a friend"
            description="Generate an invite code to bring someone into the network."
          />
          <NavCard
            href="https://docs.google.com/forms/d/e/1FAIpQLScXhdSxbQ3LxjiYhqN2fmuyy66SK292rTYEZV3QaHgzn1eVjA/viewform?usp=dialog"
            target="_blank"
            rel="noopener noreferrer"
            title="Give Feedback"
            description="Share your thoughts, suggestions, or report issues with the app."
          />
        </HomeSection>
      </div>
    </main>
  );
}

export default async function Home() {
  const me = await loadMe();
  if (!me) {
    return <LoggedOutHome />;
  }

  // The welcome flow until every step is done, even for CSV-imported profiles,
  // whose members should confirm their details (docs/design-welcome.md).
  const welcomeStep = welcomeEntryStep(me.profile);
  if (welcomeStep) {
    redirect(`/welcome/${welcomeStep}`);
  }

  return <LoggedInHome displayName={me.profile?.displayName ?? null} />;
}
