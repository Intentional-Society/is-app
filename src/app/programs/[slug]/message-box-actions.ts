import type { QueryClient } from "@tanstack/react-query";

import { apiClient } from "@/lib/api";
import { MESSAGE_GONE, messageBoxErrors } from "@/lib/message-box-errors";
import { readJson } from "@/lib/read-json";

import { messageBoxArchivedQueryKey, messageBoxQueryKey } from "./query-keys";

// The admin moderation calls and cache refreshes for the message box, shared by
// the program page and the admin archive list so both behave (and report
// failures) the same way.

// Archive (hide, reversible) or restore a message. Resolves to whether this
// request changed anything: false means someone else had already done it. Throws
// with a readable message on failure.
export const patchArchived = async (programId: string, messageId: string, archived: boolean): Promise<boolean> => {
  const res = await apiClient.api.admin.programs[":id"]["message-box"].messages[":messageId"].$patch({
    param: { id: programId, messageId },
    json: { archived },
  });
  const failure = archived ? "Couldn't archive the message." : "Couldn't restore the message.";
  const body = await readJson(res, failure, messageBoxErrors(MESSAGE_GONE));
  return "changed" in body ? body.changed : true;
};

// Permanent delete. The server only deletes a message that is archived.
export const deleteForever = async (programId: string, messageId: string) => {
  const res = await apiClient.api.admin.programs[":id"]["message-box"].messages[":messageId"].$delete({
    param: { id: programId, messageId },
  });
  await readJson(res, "Couldn't delete the message.", messageBoxErrors(MESSAGE_GONE));
};

// Hiding, restoring or deleting a message changes both lists.
export const refreshMessageBox = (queryClient: QueryClient, programId: string) =>
  Promise.all([
    queryClient.invalidateQueries({ queryKey: messageBoxQueryKey(programId) }),
    queryClient.invalidateQueries({ queryKey: messageBoxArchivedQueryKey(programId) }),
  ]);

// Deleting an archived message only changes the archive list.
export const refreshArchive = (queryClient: QueryClient, programId: string) =>
  queryClient.invalidateQueries({ queryKey: messageBoxArchivedQueryKey(programId) });
