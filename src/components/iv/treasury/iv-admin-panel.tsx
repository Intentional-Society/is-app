"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useId, useState } from "react";

import { Avatar } from "@/components/avatar";
import { ErrorText } from "@/components/error-text";
import { LocalTime } from "@/components/local-time";
import { MemberTypeahead } from "@/components/member-typeahead";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiClient } from "@/lib/api";
import type { MemberSummary } from "@/lib/api-types";
import { IV_ROLES, type IVAdminMemberRow, type IVRole } from "@/lib/iv/types";
import { IV_WIDGET_CATALOG, type IVWidgetType } from "@/lib/iv/widgets";
import { readJson } from "@/lib/read-json";

const ADMIN_MEMBERS_KEY = ["iv", "treasury", "admin", "members"] as const;

const memberHref = (slugOrId: string): `/members/${string}` => `/members/${slugOrId}`;

export function IVAdminPanel({
  initialMembers,
  onAfterWidgetInjection,
}: {
  initialMembers: IVAdminMemberRow[];
  onAfterWidgetInjection?: () => void;
}) {
  const queryClient = useQueryClient();
  const formId = useId();

  const [selectedCandidate, setSelectedCandidate] = useState<MemberSummary | null>(null);
  const [enrollRole, setEnrollRole] = useState<IVRole>("member");
  const [enrollHeadline, setEnrollHeadline] = useState("");

  const [entityType, setEntityType] = useState<"fund" | "venture">("fund");
  const [widgetType, setWidgetType] = useState<IVWidgetType>("financial_summary");
  const [widgetTitle, setWidgetTitle] = useState("");
  const [injectStatus, setInjectStatus] = useState<string | null>(null);

  const { data } = useQuery({
    queryKey: ADMIN_MEMBERS_KEY,
    queryFn: async () => readJson(await apiClient.api.iv.treasury.admin.members.$get(), "iv admin members"),
    initialData: { members: initialMembers },
  });

  const members = data.members;

  const enrollMutation = useMutation({
    mutationFn: async () => {
      if (!selectedCandidate) throw new Error("Select a member first.");
      return readJson(
        await apiClient.api.iv.treasury.admin.members.$post({
          json: {
            profileId: selectedCandidate.id,
            ivRole: enrollRole,
            headline: enrollHeadline.trim() || null,
          },
        }),
        "Could not enroll member",
      );
    },
    onSuccess: () => {
      setSelectedCandidate(null);
      setEnrollRole("member");
      setEnrollHeadline("");
      void queryClient.invalidateQueries({ queryKey: ADMIN_MEMBERS_KEY });
    },
  });

  const roleMutation = useMutation({
    mutationFn: async (input: { profileId: string; ivRole: IVRole }) =>
      readJson(
        await apiClient.api.iv.treasury.admin.members[":profileId"].$patch({
          param: { profileId: input.profileId },
          json: { ivRole: input.ivRole },
        }),
        "Could not update member role",
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ADMIN_MEMBERS_KEY });
    },
  });

  const injectMutation = useMutation({
    mutationFn: async () =>
      readJson(
        await apiClient.api.iv.treasury.admin["inject-widget"].$post({
          json: {
            entityType,
            widgetType,
            title: widgetTitle.trim() || null,
          },
        }),
        "Could not inject widget",
      ),
    onSuccess: (res) => {
      setWidgetTitle("");
      setInjectStatus(
        res.updatedCount === 0
          ? `All active ${entityType}s already include this widget.`
          : `Injected widget into ${res.updatedCount} ${entityType}${res.updatedCount === 1 ? "" : "s"}.`,
      );
      onAfterWidgetInjection?.();
    },
  });

  const eligibleWidgets = IV_WIDGET_CATALOG.filter((entry) => entry.surfaces.includes(entityType));

  const handleEntityTypeChange = (nextType: "fund" | "venture") => {
    setEntityType(nextType);
    const nextEligible = IV_WIDGET_CATALOG.filter((entry) => entry.surfaces.includes(nextType));
    if (!nextEligible.some((w) => w.type === widgetType) && nextEligible[0]) {
      setWidgetType(nextEligible[0].type);
    }
  };

  return (
    <section className="flex flex-col gap-6 rounded-xl border border-border bg-card p-5">
      <div>
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">IV Admin Console</p>
        <h2 className="text-lg font-semibold">Membership & Global Widget Governance</h2>
        <p className="text-xs text-muted-foreground">
          Enroll IS Web members into Intentional Ventures, manage IV Admin privileges, and roll out widgets across Funds
          or Ventures.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Enroll & Roster */}
        <div className="flex flex-col gap-4 rounded-lg border border-border bg-background p-4">
          <h3 className="text-sm font-semibold">Enroll IS Web Member</h3>
          <div className="flex flex-col gap-3">
            <MemberTypeahead
              label="IS Web Member"
              triggerLabel="Search IS Web directory…"
              selectedLabel={selectedCandidate?.displayName ?? null}
              selectedIds={members.map((m) => m.id)}
              onSelect={(m) => setSelectedCandidate(m)}
            />

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${formId}-role`}>IV Role</Label>
                <select
                  id={`${formId}-role`}
                  value={enrollRole}
                  onChange={(e) => setEnrollRole(e.target.value as IVRole)}
                  className="h-8 rounded-lg border border-input bg-background px-2.5 text-sm"
                >
                  {IV_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r === "admin" ? "IV Admin" : "IV Member"}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${formId}-headline`}>Headline (optional)</Label>
                <Input
                  id={`${formId}-headline`}
                  placeholder="e.g. Fund Steward"
                  value={enrollHeadline}
                  onChange={(e) => setEnrollHeadline(e.target.value)}
                  maxLength={200}
                />
              </div>
            </div>

            <div className="flex items-center gap-3">
              <Button
                type="button"
                variant="secondary"
                disabled={!selectedCandidate || enrollMutation.isPending}
                onClick={() => enrollMutation.mutate()}
              >
                {enrollMutation.isPending ? "Enrolling…" : "Enroll in IV"}
              </Button>
              <ErrorText>{enrollMutation.error?.message}</ErrorText>
            </div>
          </div>

          <div className="border-t border-border pt-3">
            <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Active IV Roster ({members.length})
            </h4>
            <ErrorText className="mb-2">{roleMutation.error?.message}</ErrorText>
            {members.length === 0 ? (
              <p className="text-xs text-muted-foreground">No active IV members yet.</p>
            ) : (
              <ul className="flex max-h-80 flex-col gap-2 overflow-y-auto pr-1">
                {members.map((member) => {
                  const nextRole: IVRole = member.ivRole === "admin" ? "member" : "admin";
                  return (
                    <li
                      key={member.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card p-2.5"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Avatar
                          name={member.displayName}
                          url={member.avatarUrl}
                          className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted text-xs font-semibold text-muted-foreground"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <Link
                              href={memberHref(member.slug ?? member.id)}
                              className="truncate text-sm font-medium hover:underline"
                            >
                              {member.displayName ?? "IS Member"}
                            </Link>
                            <span className="rounded-full border border-border px-2 py-0.5 text-[11px] uppercase text-muted-foreground">
                              {member.ivRole === "admin" ? "Admin" : "Member"}
                            </span>
                          </div>
                          <p className="truncate text-xs text-muted-foreground">
                            {member.headline ? `${member.headline} · ` : ""}
                            Joined <LocalTime iso={member.assignedAt} />
                          </p>
                        </div>
                      </div>
                      <Button
                        type="button"
                        variant="primary"
                        size="xs"
                        disabled={roleMutation.isPending}
                        onClick={() => roleMutation.mutate({ profileId: member.id, ivRole: nextRole })}
                      >
                        {member.ivRole === "admin" ? "Set Member" : "Make Admin"}
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        {/* Global Widget Injection */}
        <div className="flex flex-col gap-4 rounded-lg border border-border bg-background p-4">
          <div>
            <h3 className="text-sm font-semibold">Global Widget Injection</h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Appends a modular widget to every active Fund or Venture that does not already have one, saving a version
              snapshot first.
            </p>
          </div>

          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${formId}-entity-type`}>Target Space Type</Label>
              <select
                id={`${formId}-entity-type`}
                value={entityType}
                onChange={(e) => handleEntityTypeChange(e.target.value as "fund" | "venture")}
                className="h-8 rounded-lg border border-input bg-background px-2.5 text-sm"
              >
                <option value="fund">All Active Funds</option>
                <option value="venture">All Active Ventures</option>
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${formId}-widget-type`}>Widget Type</Label>
              <select
                id={`${formId}-widget-type`}
                value={widgetType}
                onChange={(e) => setWidgetType(e.target.value as IVWidgetType)}
                className="h-8 rounded-lg border border-input bg-background px-2.5 text-sm"
              >
                {eligibleWidgets.map((w) => (
                  <option key={w.type} value={w.type}>
                    {w.label}
                  </option>
                ))}
              </select>
              <p className="text-xs text-muted-foreground">
                {IV_WIDGET_CATALOG.find((w) => w.type === widgetType)?.description}
              </p>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${formId}-widget-title`}>Custom Widget Title (optional)</Label>
              <Input
                id={`${formId}-widget-title`}
                placeholder={IV_WIDGET_CATALOG.find((w) => w.type === widgetType)?.label ?? "Widget title"}
                value={widgetTitle}
                onChange={(e) => setWidgetTitle(e.target.value)}
                maxLength={120}
              />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="button"
                variant="secondary"
                disabled={injectMutation.isPending}
                onClick={() => {
                  setInjectStatus(null);
                  injectMutation.mutate();
                }}
              >
                {injectMutation.isPending ? "Injecting…" : "Inject Widget Globally"}
              </Button>
              {injectStatus ? <span className="text-xs text-foreground">{injectStatus}</span> : null}
            </div>
            <ErrorText>{injectMutation.error?.message}</ErrorText>
          </div>
        </div>
      </div>
    </section>
  );
}
