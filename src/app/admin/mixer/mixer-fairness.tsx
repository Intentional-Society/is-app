"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { ErrorText } from "@/components/error-text";
import { Label } from "@/components/ui/label";
import type { MixerFairnessRow, MixerProgram } from "@/lib/api-types";

import { Badge, FLAG_LABELS, Select } from "./fields";
import { fairnessKey, fetchFairness } from "./queries";

type SortKey = "name" | "timesMet" | "lastRound";

const COLUMNS: { key: SortKey; label: string }[] = [
  { key: "name", label: "Name" },
  { key: "timesMet", label: "Connections" },
  { key: "lastRound", label: "Last round" },
];

const compare = (key: SortKey) => (a: MixerFairnessRow, b: MixerFairnessRow) =>
  key === "timesMet" ? a.timesMet - b.timesMet : (a[key] ?? "").localeCompare(b[key] ?? "");

// Who has been included least: the program's participants with their
// connections across every mixer program.
export function MixerFairness({ programs }: { programs: MixerProgram[] }) {
  const [programId, setProgramId] = useState(programs[0]?.id ?? "");
  const [sort, setSort] = useState<{ key: SortKey; descending: boolean }>({ key: "timesMet", descending: false });
  const query = useQuery({
    queryKey: fairnessKey(programId),
    queryFn: () => fetchFairness(programId),
    enabled: programId !== "",
  });

  if (programs.length === 0) return <p className="text-sm text-muted-foreground">No mixer programs yet.</p>;

  const rows = [...(query.data ?? [])].sort(compare(sort.key));
  if (sort.descending) rows.reverse();

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <Label htmlFor="fairness-program">Program</Label>
        <Select id="fairness-program" value={programId} onChange={(e) => setProgramId(e.target.value)} className="w-64">
          {programs.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
      </div>

      {query.isPending ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : query.isError ? (
        <ErrorText>Couldn't load fairness.</ErrorText>
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">This program has no participants yet.</p>
      ) : (
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-border">
              {COLUMNS.map((column) => (
                <th
                  key={column.key}
                  aria-sort={sort.key !== column.key ? "none" : sort.descending ? "descending" : "ascending"}
                  className="py-1 pr-3 font-semibold"
                >
                  <button
                    type="button"
                    className="cursor-pointer underline-offset-2 hover:underline"
                    onClick={() =>
                      setSort({ key: column.key, descending: sort.key === column.key && !sort.descending })
                    }
                  >
                    {column.label}
                    {sort.key === column.key && (sort.descending ? " ↓" : " ↑")}
                  </button>
                </th>
              ))}
              <th className="py-1 font-semibold">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.profileId} className="border-b border-border/50">
                <td className="py-1 pr-3">{row.name}</td>
                <td className="py-1 pr-3 tabular-nums">{row.timesMet}</td>
                <td className="py-1 pr-3">{row.lastRound ?? "Never"}</td>
                <td className="py-1">{row.flag && <Badge>{FLAG_LABELS[row.flag]}</Badge>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
