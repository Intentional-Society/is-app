"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ComponentType } from "react";

import { ConfirmButton } from "@/components/confirm-button";
import { ErrorText } from "@/components/error-text";
import { SectionHeading } from "@/components/section-heading";
import { apiClient } from "@/lib/api";
import type { AdminProgramFeature } from "@/lib/api-types";
import { MESSAGE_BOX_FEATURE } from "@/lib/program-features";
import { readJson } from "@/lib/read-json";

import { MessageBoxAdmin } from "./message-box-admin";

const featuresQueryKey = (programId: string) => ["admin", "programs", programId, "features"] as const;

const fetchFeatures = async (programId: string): Promise<AdminProgramFeature[]> =>
  (
    await readJson(
      await apiClient.api.admin.programs[":id"].features.$get({ param: { id: programId } }),
      "admin/programs/features",
    )
  ).features;

// Per-feature admin controls shown under a feature's toggle once it is attached.
// A feature with nothing to manage has no entry.
const FEATURE_SETTINGS: Record<string, ComponentType<{ programId: string }>> = {
  [MESSAGE_BOX_FEATURE]: MessageBoxAdmin,
};

// Admin toggles for the program features in the code registry
// (docs/design-programs.md). Features are off until attached.
export function ProgramFeaturesPanel({ programId }: { programId: string }) {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: featuresQueryKey(programId), queryFn: () => fetchFeatures(programId) });

  const toggleMutation = useMutation({
    mutationFn: async (vars: { key: string; attach: boolean }) => {
      const param = { id: programId, key: vars.key };
      const res = vars.attach
        ? await apiClient.api.admin.programs[":id"].features[":key"].$put({ param })
        : await apiClient.api.admin.programs[":id"].features[":key"].$delete({ param });
      if (res.status === 409) throw new Error("Another program already has this feature.");
      if (!res.ok) throw new Error("Failed to update the feature.");
      return res.json();
    },
    onSuccess: () => {
      // Member-side caches of the program page now list a different feature set.
      queryClient.invalidateQueries({ queryKey: ["programs"] });
      // Awaited, so the confirm step closes on the refetched state.
      return queryClient.invalidateQueries({ queryKey: featuresQueryKey(programId) });
    },
  });

  return (
    <section className="flex flex-col gap-3 rounded border border-border p-3">
      <SectionHeading variant="label">Features</SectionHeading>
      {/* Keep the last good list when a refetch fails, so the per-feature controls (and
          any Undo still counting down in them) are not unmounted. */}
      {!query.data ? (
        query.isPending ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : (
          <ErrorText>Couldn't load features.</ErrorText>
        )
      ) : (
        <ul className="flex flex-col gap-4 text-sm">
          {query.data.map((feature) => {
            const Settings = FEATURE_SETTINGS[feature.key];
            return (
              <li key={feature.key} className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-3">
                  <span>
                    <span className="font-medium">{feature.name}</span>{" "}
                    <span className="text-muted-foreground">— {feature.description}</span>
                  </span>
                  <div className="flex shrink-0 gap-2">
                    <ConfirmButton
                      label={feature.attached ? "Turn off" : "Turn on"}
                      confirmLabel={feature.attached ? "Yes, turn off" : "Yes, turn on"}
                      pendingLabel={feature.attached ? "Turning off…" : "Turning on…"}
                      size="xs"
                      triggerVariant="secondary"
                      pending={toggleMutation.isPending}
                      onConfirm={() => toggleMutation.mutateAsync({ key: feature.key, attach: !feature.attached })}
                    />
                  </div>
                </div>
                {Settings && feature.attached && <Settings programId={programId} />}
              </li>
            );
          })}
        </ul>
      )}
      <ErrorText>{toggleMutation.error?.message}</ErrorText>
    </section>
  );
}
