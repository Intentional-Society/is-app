import { apiClient } from "@/lib/api";
import { readJson } from "@/lib/read-json";

// The member-facing join and leave calls, shared by the programs list and a
// program's own page. A failure throws with the text to show the member.

export const joinProgram = async (id: string) =>
  readJson(await apiClient.api.programs[":id"].join.$post({ param: { id } }), "Failed to join program.", {
    already_joined: "You've already joined this program.",
    signups_closed: "Signups for this program are closed.",
    not_found: "Failed to join program.",
  });

export const leaveProgram = async (id: string) =>
  readJson(await apiClient.api.programs[":id"].leave.$post({ param: { id } }), "Failed to leave program.", {
    not_found: "Failed to leave program.",
  });
