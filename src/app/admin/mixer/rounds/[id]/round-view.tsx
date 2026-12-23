"use client";

import { useQuery } from "@tanstack/react-query";

import { ErrorText } from "@/components/error-text";

import { Badge } from "../../fields";
import { fetchRound, roundKey } from "../../queries";
import { RoundDetail } from "./round-detail";
import { RoundEditor } from "./round-editor";

// A round is edited while it is a draft and read, with who-met corrections,
// once committed.
export function RoundView({ roundId }: { roundId: string }) {
  const query = useQuery({ queryKey: roundKey(roundId), queryFn: () => fetchRound(roundId) });

  if (query.isPending) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (query.isError) return <ErrorText>Couldn't load the round.</ErrorText>;
  const data = query.data;

  return (
    <div className="flex w-full max-w-3xl flex-col gap-6">
      <h2 className="flex items-center gap-2 text-xl font-semibold">
        {data.round.name}
        <Badge>{data.round.committedAt ? "Committed" : "Draft"}</Badge>
      </h2>
      {data.round.committedAt ? <RoundDetail data={data} /> : <RoundEditor data={data} />}
    </div>
  );
}
