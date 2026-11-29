"use client";

import { apiClient } from "@/lib/api";
import { readJson } from "@/lib/read-json";

import { EmailList } from "../../email-list";

export function ProgramEmailsPanel({ programId }: { programId: string }) {
  return (
    <EmailList
      // Nested under the program-detail key on purpose: invalidating
      // ["admin", "programs", id] after an add/remove also refreshes this
      // list (TanStack invalidation is prefix-matched).
      queryKey={["admin", "programs", programId, "participant-emails"]}
      queryFn={async () =>
        (
          await readJson(
            await apiClient.api.admin.programs[":id"]["participant-emails"].$get({ param: { id: programId } }),
            "admin/programs/participant-emails",
          )
        ).emails
      }
      label="Participant email addresses"
      summary={(count) => `${count} mailable participant${count === 1 ? "" : "s"}`}
      // Participants can exist while this is empty: the excluded accounts
      // are filtered out server-side.
      empty="No mailable participants"
    />
  );
}
