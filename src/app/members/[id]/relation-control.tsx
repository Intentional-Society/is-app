"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { relationValueQueryKey } from "@/app/myweb/query-keys";
import type { RelatingTarget } from "@/app/myweb/relating-dialog";
import { RelatingDialog } from "@/app/myweb/relating-dialog";
import { HelperText } from "@/components/helper-text";
import { apiClient } from "@/lib/api";
import { readJson } from "@/lib/read-json";
import { isRelationValue, RELATION_VALUE_LABELS } from "@/lib/relation-value";

type Props = {
  memberId: string;
  memberName: string | null;
};

export function MemberRelationControl({ memberId, memberName }: Props) {
  const [dialogTarget, setDialogTarget] = useState<RelatingTarget | null>(null);

  const { data, isLoading, isError } = useQuery({
    queryKey: relationValueQueryKey(memberId),
    queryFn: async () =>
      readJson(
        await apiClient.api.relations.value[":relateeId"].$get({ param: { relateeId: memberId } }),
        "relations/value",
      ),
  });

  const value = isRelationValue(data?.value) ? data.value : null;

  return (
    <>
      <div className="flex items-center justify-center gap-3">
        <HelperText as="span">
          {isLoading
            ? "Loading…"
            : isError
              ? "Couldn't load connection"
              : value !== null
                ? `Connected · ${RELATION_VALUE_LABELS[value].headline}`
                : "Not connected"}
        </HelperText>
        <button
          type="button"
          onClick={() => setDialogTarget({ id: memberId, displayName: memberName, currentValue: value })}
          className="cursor-pointer text-sm text-muted-foreground underline hover:no-underline"
        >
          {value !== null ? "Edit" : "Connect"}
        </button>
      </div>

      <RelatingDialog target={dialogTarget} onClose={() => setDialogTarget(null)} />
    </>
  );
}
