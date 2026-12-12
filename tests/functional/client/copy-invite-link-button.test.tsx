import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CopyInviteLinkButton } from "@/components/copy-invite-link-button";

describe("CopyInviteLinkButton", () => {
  let writeText: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  });

  afterEach(() => vi.useRealTimers());

  it("copies the signup link and shows Copied! for two seconds", async () => {
    vi.useFakeTimers();
    render(<CopyInviteLinkButton code="ABCDEFGHJK" />);

    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Copy link" })));
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/signup?code=ABCDEFGHJK`);
    expect(screen.getByRole("button", { name: "Copied!" })).toBeInTheDocument();

    await act(async () => vi.advanceTimersByTime(2000));
    expect(screen.getByRole("button", { name: "Copy link" })).toBeInTheDocument();
  });

  it("renders both labels so the width never changes, hiding the inactive one", () => {
    render(<CopyInviteLinkButton code="ABCDEFGHJK" />);
    expect(screen.getByText("Copied!")).toHaveClass("invisible");
    expect(screen.getByText("Copy link")).not.toHaveClass("invisible");
  });
});
