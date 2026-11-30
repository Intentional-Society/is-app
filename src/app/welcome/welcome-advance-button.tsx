"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { ErrorText } from "@/components/error-text";
import { Button } from "@/components/ui/button";
import { apiClient } from "@/lib/api";

// Stamps the step's marker, then returns to /welcome. The profile step's form
// stamps its own.
const STAMP = {
  agreements: () => apiClient.api.me["last-signed-agreements"].$put(),
  programs: () => apiClient.api.me["last-reviewed-programs"].$put(),
};

export function WelcomeAdvanceButton({ step, label }: { step: keyof typeof STAMP; label: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  const advance = async () => {
    setPending(true);
    setFailed(false);
    try {
      const res = await STAMP[step]();
      if (!res.ok) throw new Error(`welcome/${step}: ${res.status}`);
      router.push("/welcome");
      router.refresh();
    } catch {
      // Stay on the step so the member can retry.
      setFailed(true);
      setPending(false);
    }
  };

  return (
    <div className="flex flex-col items-center gap-2">
      <Button type="button" onClick={advance} disabled={pending}>
        {pending ? "Saving…" : label}
      </Button>
      <ErrorText className="text-base">{failed && "Couldn't save — please try again."}</ErrorText>
    </div>
  );
}
