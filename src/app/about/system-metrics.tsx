import { captureException as Sentry_captureException } from "@sentry/nextjs";
import type { ReactNode } from "react";

import { HelperText } from "@/components/helper-text";
import { serverApiClient } from "@/lib/api-server";
import { flushSentry } from "@/lib/sentry-flush";

import { JoinedNamesHint } from "./joined-names-hint";

type JoinedName = { id: string; name: string | null };

const pct = (n: number, total: number): string => (total > 0 ? `${Math.round((n / total) * 100)}%` : "—");

function MetricGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded border border-border bg-background">
      <div className="border-b border-border px-3 py-2 text-sm font-medium">{title}</div>
      <dl className="divide-y divide-border">{children}</dl>
    </div>
  );
}

function Metric({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between px-3 py-1.5 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="tabular-nums">{children}</dd>
    </div>
  );
}

const METRICS_TIMEOUT_MS = 5000;

// A read stalled in the pooler would otherwise hold the render to a 504.
const withTimeout = <T,>(promise: Promise<T>, ms: number): Promise<T> =>
  Promise.race([
    promise,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error(`system metrics timed out after ${ms}ms`)), ms)),
  ]);

// A failed or slow read shows a notice and reports to Sentry, sparing the rest
// of the page.
export async function SystemMetrics() {
  try {
    const request = serverApiClient.api.metrics.$get();
    // If the timeout wins the race the request keeps running; swallow its
    // eventual settle so it can't surface as an unhandled rejection on a
    // reused Fluid Compute instance.
    request.catch(() => {});
    const res = await withTimeout(request, METRICS_TIMEOUT_MS);
    if (!res.ok) throw new Error(`system metrics request failed: ${res.status}`);
    const { metrics } = await res.json();
    const { members, invites } = metrics;

    // Joined counts people, both invite kinds; the rest count single-use codes.
    const inviteRows: { label: string; value: number; joinedNames?: JoinedName[] }[] = [
      { label: "Joined by invite", value: invites.joinedNames.length, joinedNames: invites.joinedNames },
      { label: "Codes created", value: invites.created },
      { label: "Pending", value: invites.pending },
      { label: "Expired", value: invites.expired },
      { label: "Revoked", value: invites.revoked },
    ];

    return (
      <div className="flex flex-col gap-4">
        <MetricGroup title="Members">
          <Metric
            label={
              <>
                Total Members <span className="text-xs">(Deactivated: {members.deactivated})</span>
              </>
            }
          >
            {members.total}
          </Metric>
          <Metric label="Onboarding: Agreements / Profile / MyWeb">
            {members.signedAgreements} / {members.updatedProfile} / {members.builtWeb}
          </Metric>
          <Metric label="Have a Current Intention">
            {members.setIntention}
            <HelperText as="span" size="xs" className="ml-2">
              {pct(members.setIntention, members.total)}
            </HelperText>
          </Metric>
          <Metric label="In a program (other than Weekly Web Updates)">
            {members.joinedProgram}
            <HelperText as="span" size="xs" className="ml-2">
              {pct(members.joinedProgram, members.total)}
            </HelperText>
          </Metric>
        </MetricGroup>

        <MetricGroup title="Activity">
          <Metric label="Signed up">
            <span className="text-xs text-muted-foreground">
              <span className="tabular-nums text-foreground">{members.new7d}</span> past week ·{" "}
              <span className="tabular-nums text-foreground">{members.new30d}</span> past month
            </span>
          </Metric>
          <Metric label="Signed in">
            <span className="text-xs text-muted-foreground">
              <span className="tabular-nums text-foreground">{members.signedIn7d}</span> past week ·{" "}
              <span className="tabular-nums text-foreground">{members.signedIn30d}</span> past month
            </span>
          </Metric>
        </MetricGroup>

        <MetricGroup title="Invites">
          {inviteRows.map((row) => (
            <Metric key={row.label} label={row.label}>
              {row.value}
              {row.joinedNames ? <JoinedNamesHint names={row.joinedNames} /> : null}
            </Metric>
          ))}
        </MetricGroup>
      </div>
    );
  } catch (err) {
    Sentry_captureException(err);
    flushSentry();
    return <HelperText>System metrics unavailable.</HelperText>;
  }
}
