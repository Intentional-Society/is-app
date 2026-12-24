import { captureException as Sentry_captureException } from "@sentry/nextjs";

import { HelperText } from "@/components/helper-text";
import { serverApiClient } from "@/lib/api-server";
import { flushSentry } from "@/lib/sentry-flush";

import { JoinedNamesHint } from "./joined-names-hint";

type JoinedName = { id: string; name: string | null };

const pct = (n: number, total: number): string => (total > 0 ? `${Math.round((n / total) * 100)}%` : "—");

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
        <div className="rounded border border-border bg-background">
          <div className="border-b border-border px-3 py-2 text-sm font-medium">Members</div>
          <dl className="divide-y divide-border">
            <div className="flex items-baseline justify-between px-3 py-1.5 text-sm">
              <dt className="text-muted-foreground">
                Total Members <span className="text-xs">(Deactivated: {members.deactivated})</span>
              </dt>
              <dd className="tabular-nums">{members.total}</dd>
            </div>
            <div className="flex items-baseline justify-between px-3 py-1.5 text-sm">
              <dt className="text-muted-foreground">Onboarding: Agreements / Profile / MyWeb</dt>
              <dd className="tabular-nums">
                {members.signedAgreements} / {members.updatedProfile} / {members.builtWeb}
              </dd>
            </div>
            <div className="flex items-baseline justify-between px-3 py-1.5 text-sm">
              <dt className="text-muted-foreground">Have a Current Intention</dt>
              <dd className="tabular-nums">
                {members.setIntention}
                <HelperText as="span" size="xs" className="ml-2">
                  {pct(members.setIntention, members.total)}
                </HelperText>
              </dd>
            </div>
            <div className="flex items-baseline justify-between px-3 py-1.5 text-sm">
              <dt className="text-muted-foreground">In a program (other than Weekly Web Updates)</dt>
              <dd className="tabular-nums">
                {members.joinedProgram}
                <HelperText as="span" size="xs" className="ml-2">
                  {pct(members.joinedProgram, members.total)}
                </HelperText>
              </dd>
            </div>
          </dl>
        </div>

        <div className="rounded border border-border bg-background">
          <div className="border-b border-border px-3 py-2 text-sm font-medium">Activity</div>
          <dl className="divide-y divide-border">
            <div className="flex items-baseline justify-between px-3 py-1.5 text-sm">
              <dt className="text-muted-foreground">Signed up</dt>
              <dd className="text-xs text-muted-foreground">
                <span className="tabular-nums text-foreground">{members.new7d}</span> past week ·{" "}
                <span className="tabular-nums text-foreground">{members.new30d}</span> past month
              </dd>
            </div>
            <div className="flex items-baseline justify-between px-3 py-1.5 text-sm">
              <dt className="text-muted-foreground">Signed in</dt>
              <dd className="text-xs text-muted-foreground">
                <span className="tabular-nums text-foreground">{members.signedIn7d}</span> past week ·{" "}
                <span className="tabular-nums text-foreground">{members.signedIn30d}</span> past month
              </dd>
            </div>
          </dl>
        </div>

        <div className="rounded border border-border bg-background">
          <div className="border-b border-border px-3 py-2 text-sm font-medium">Invites</div>
          <dl className="divide-y divide-border">
            {inviteRows.map((row) => (
              <div key={row.label} className="flex items-baseline justify-between px-3 py-1.5 text-sm">
                <dt className="text-muted-foreground">{row.label}</dt>
                <dd className="tabular-nums">
                  {row.value}
                  {row.joinedNames ? <JoinedNamesHint names={row.joinedNames} /> : null}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    );
  } catch (err) {
    Sentry_captureException(err);
    flushSentry();
    return <HelperText>System metrics unavailable.</HelperText>;
  }
}
