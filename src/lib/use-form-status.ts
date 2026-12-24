import { useState } from "react";

export type FormStatus =
  { kind: "idle" } | { kind: "submitting" } | { kind: "success" } | { kind: "error"; message: string };

// Where a form's save stands, for <FormStatusLine> and for locking its controls.
// `run` performs the save and resolves to whether it worked; the save throws an
// Error whose message is what to show. `fail` reports a problem found before
// anything is sent.
export function useFormStatus() {
  const [status, setStatus] = useState<FormStatus>({ kind: "idle" });
  const fail = (message: string) => setStatus({ kind: "error", message });
  const run = async (save: () => Promise<unknown>): Promise<boolean> => {
    setStatus({ kind: "submitting" });
    try {
      await save();
      setStatus({ kind: "success" });
      return true;
    } catch (err) {
      fail(err instanceof Error ? err.message : "Unexpected error while saving.");
      return false;
    }
  };
  return { status, submitting: status.kind === "submitting", run, fail };
}
