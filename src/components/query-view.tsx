import type { UseQueryResult } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { ErrorText } from "@/components/error-text";
import { HelperText } from "@/components/helper-text";

// What a query shows at each stage: a loading line, an error, a note when the
// list is empty, or its data.
//
// A refetch that fails replaces the data with `error`. Pass `staleError` to keep
// the last good data on screen under that message instead: for rows whose
// controls must stay mounted, such as an Undo still counting down.
export function QueryView<T>({
  query,
  loading = "Loading…",
  error,
  staleError,
  empty,
  children,
}: {
  query: UseQueryResult<T>;
  loading?: string;
  error: string;
  staleError?: string;
  empty?: string;
  children: (data: T) => ReactNode;
}) {
  if (query.isPending) return <HelperText>{loading}</HelperText>;
  if (query.data === undefined || (query.isError && staleError === undefined)) return <ErrorText>{error}</ErrorText>;
  const isEmpty = Array.isArray(query.data) && query.data.length === 0;
  return (
    <>
      <ErrorText>{query.isError && staleError}</ErrorText>
      {isEmpty && empty !== undefined ? <HelperText>{empty}</HelperText> : children(query.data)}
    </>
  );
}
