import { apiClient } from "@/lib/api";
import { readJson } from "@/lib/read-json";

// The member-facing join and leave calls, shared by the programs list and a
// program's own page. A failure throws with the text to show the member.
const attempt = async <R extends { ok: boolean; json(): Promise<unknown> }>(
  request: () => Promise<R>,
  doing: string,
  failure: string,
  messages: Record<string, string>,
) => {
  let res: R;
  try {
    res = await request();
  } catch {
    throw new Error(`Network error ${doing} program.`);
  }
  return readJson(res, failure, messages);
};

export const joinProgram = (id: string) =>
  attempt(() => apiClient.api.programs[":id"].join.$post({ param: { id } }), "joining", "Failed to join program.", {
    already_joined: "You've already joined this program.",
    signups_closed: "Signups for this program are closed.",
    not_found: "Failed to join program.",
  });

export const leaveProgram = (id: string) =>
  attempt(() => apiClient.api.programs[":id"].leave.$post({ param: { id } }), "leaving", "Failed to leave program.", {
    not_found: "Failed to leave program.",
  });
