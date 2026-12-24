import type { Metadata } from "next";

import { HelperText } from "@/components/helper-text";
import { Page } from "@/components/page";
import { SectionHeading } from "@/components/section-heading";
import { TextLink } from "@/components/text-link";
import { requireUser } from "@/lib/api-server";
import { appVersion, changelog, formatChangelogDate } from "@/lib/changelog";
import { titleFor } from "@/lib/page-titles";

import { CollapsibleSection } from "./collapsible-section";
import { SystemMetrics } from "./system-metrics";

export const metadata: Metadata = { title: titleFor("/about") };

export default async function AboutPage() {
  await requireUser();

  return (
    <Page className="gap-8" title="About">
      <CollapsibleSection title="System Metrics">
        <SystemMetrics />
      </CollapsibleSection>

      <CollapsibleSection
        title="Changelog"
        accessory={
          <span className="rounded-full border border-border bg-card px-2.5 py-1 font-mono text-xs text-card-foreground">
            v{appVersion.replaceAll("-", ".")}
          </span>
        }
      >
        <HelperText className="mb-4">
          This is a running list, newest first, of significant updates made to this app.
        </HelperText>
        <ol className="flex flex-col">
          {changelog.map((entry) => (
            <li
              key={`${entry.date}-${entry.title}`}
              className="flex gap-4 border-t border-border py-2.5 first:border-t-0 first:pt-0"
            >
              <time dateTime={entry.date} className="w-24 shrink-0 text-xs text-muted-foreground sm:w-28">
                {formatChangelogDate(entry.date)}
              </time>
              <div className="flex flex-col gap-0.5">
                <h3 className="text-sm font-semibold text-card-foreground">{entry.title}</h3>
                <HelperText>{entry.description}</HelperText>
              </div>
            </li>
          ))}
        </ol>
      </CollapsibleSection>

      <section className="w-full max-w-2xl">
        <SectionHeading>The team</SectionHeading>
        <HelperText size="base" className="mt-2">
          This app is built by the IS Dev Team: James, Benji, Ola, Alexis, and Blake. The code is open — read it at{" "}
          <TextLink href="https://github.com/Intentional-Society/is-app" rel="noopener noreferrer">
            github.com/Intentional-Society/is-app
          </TextLink>
          . Want to help build it? Email{" "}
          <TextLink href="mailto:devteam@mail.intentionalsociety.org">devteam@mail.intentionalsociety.org</TextLink>.
        </HelperText>
      </section>

      <section className="w-full max-w-2xl">
        <SectionHeading>Browser support</SectionHeading>
        <HelperText size="base" className="mt-2">
          This app is built to the{" "}
          <TextLink href="https://web.dev/baseline" rel="noopener noreferrer">
            Web Platform Baseline
          </TextLink>{" "}
          "Widely Available" standard: we rely on a web feature only when every major browser (Chrome, Edge, Firefox,
          Safari) has supported it for at least 30 months. Older browsers are supported on a best-effort basis,
          prioritizing functionality over visuals. Browsers too old to run the app at all (roughly pre-2020) see an
          update notice instead.
        </HelperText>
      </section>
    </Page>
  );
}
