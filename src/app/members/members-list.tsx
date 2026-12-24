"use client";

import { LayoutGrid, List } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { Avatar } from "@/components/avatar";
import { HelperText } from "@/components/helper-text";
import { KeywordChips } from "@/components/keyword-chips";
import { Input } from "@/components/ui/input";
import { ViewToggle } from "@/components/view-toggle";
import type { MemberSummary } from "@/lib/api-types";
import { memberHref } from "@/lib/member-href";
import { scoreMember } from "@/lib/member-search";

type ViewMode = "grid" | "list";

function MemberCard({ member }: { member: MemberSummary }) {
  const href = memberHref(member);
  return (
    // Prefetching dozens of profiles signs as many avatars at once, which can
    // exhaust Storage's DB pool (429).
    <Link
      href={href}
      prefetch={false}
      className="flex h-full flex-col rounded-sm border border-border hover:bg-muted/50 transition-colors overflow-hidden"
    >
      <Avatar
        name={member.displayName}
        url={member.avatarUrl}
        sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 256px"
        size="fill"
      />
      <div className="flex flex-col gap-1 p-4">
        <span className="font-semibold">{member.displayName}</span>
        {member.location && <HelperText as="span">{member.location}</HelperText>}
        <KeywordChips keywords={member.keywords} />
      </div>
    </Link>
  );
}

function MemberRow({ member }: { member: MemberSummary }) {
  const href = memberHref(member);
  return (
    <Link
      href={href}
      prefetch={false}
      className="flex items-center gap-3 rounded-sm border border-border px-4 py-2 hover:bg-muted/50 transition-colors"
    >
      <Avatar name={member.displayName} url={member.avatarUrl} sizes="40px" size="10" />
      <div className="flex min-w-0 flex-1 items-center gap-4">
        <span className="shrink-0 font-semibold">{member.displayName}</span>
        {member.location && (
          <HelperText as="span" className="hidden shrink-0 sm:inline">
            {member.location}
          </HelperText>
        )}
        <div className="hidden min-w-0 flex-1 lg:block">
          <KeywordChips keywords={member.keywords} max={3} className="flex flex-wrap gap-1" />
        </div>
      </div>
    </Link>
  );
}

const VIEWS = [
  { mode: "grid", label: "Grid view", icon: LayoutGrid },
  { mode: "list", label: "List view", icon: List },
] as const;

export function MembersList({ members }: { members: MemberSummary[] }) {
  const [query, setQuery] = useState("");
  const [viewMode, setViewMode] = useState<ViewMode>("grid");

  // Same matcher and threshold as MemberTypeahead (see lib/member-search).
  // Sort by score so the closest matches lead, like the typeahead does.
  const filtered = query.trim()
    ? members
        .map((m) => ({ m, score: scoreMember(m, query) }))
        .filter(({ score }) => score > 0)
        .sort((a, b) => b.score - a.score)
        .map(({ m }) => m)
    : members;

  return (
    <div className="flex w-full max-w-5xl flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <Input
          type="search"
          placeholder="Search by name, location, or keyword…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="max-w-sm"
        />
        <ViewToggle options={VIEWS} mode={viewMode} onChange={setViewMode} />
      </div>

      {filtered.length === 0 ? (
        <p className="text-muted-foreground">{query ? "No members match your search." : "No members yet."}</p>
      ) : viewMode === "grid" ? (
        <ul className="grid w-full grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {filtered.map((member) => (
            <li key={member.id}>
              <MemberCard member={member} />
            </li>
          ))}
        </ul>
      ) : (
        <ul className="flex w-full flex-col gap-2">
          {filtered.map((member) => (
            <li key={member.id}>
              <MemberRow member={member} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
