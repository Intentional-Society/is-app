"use client";

import { apiClient } from "@/lib/api";
import { readJson } from "@/lib/read-json";

import { EmailList } from "../email-list";

const fetchEmails = async () =>
  (await readJson(await apiClient.api.admin["member-emails"].$get(), "admin/member-emails")).emails;

export function MemberEmailsPanel() {
  return (
    <EmailList
      queryKey={["admin", "member-emails"]}
      queryFn={fetchEmails}
      label="Active member email addresses"
      summary={(count) => `All ${count} active members`}
    />
  );
}
