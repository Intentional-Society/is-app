import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/api", () => ({ apiClient: { api: { me: { $put: vi.fn() } } } }));
// The real editor is a contenteditable that needs a browser; e2e covers it.
vi.mock("@/components/markdown-editor", () => ({
  MarkdownEditor: ({
    ariaLabel,
    value,
    onChange,
  }: {
    ariaLabel: string;
    value: string;
    onChange: (v: string) => void;
  }) => <textarea aria-label={ariaLabel} value={value} onChange={(e) => onChange(e.target.value)} />,
}));

import { WelcomeForm } from "@/app/welcome/profile/welcome-form";
import { apiClient } from "@/lib/api";

import { reply } from "./helpers";

const $put = vi.mocked(apiClient.api.me.$put);
const onSaved = vi.fn();

const initial = {
  displayName: "Ada",
  bio: "Writes programs.",
  keywords: ["maths", "engines"],
  location: "",
  supplementaryInfo: "",
  currentIntention: "",
};

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save" }));

// WelcomeForm and /me's ProfileForm are both thin shells over useProfileForm.
describe("the profile form", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    render(<WelcomeForm initial={initial} onSaved={onSaved} />);
  });

  it("sends trimmed fields, split keywords and nulls for blanks", async () => {
    $put.mockResolvedValue(reply());
    type("Display name", "  Ada Lovelace ");
    type("Keywords (comma-separated)", "maths, , engines ,poetry");
    save();
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect($put).toHaveBeenCalledWith({
      json: {
        displayName: "Ada Lovelace",
        bio: "Writes programs.",
        keywords: ["maths", "engines", "poetry"],
        location: null,
        supplementaryInfo: null,
        currentIntention: null,
      },
    });
  });

  it("requires a bio with visible text before it sends anything", async () => {
    type("Bio", "  \n ");
    save();
    expect(await screen.findByRole("alert")).toHaveTextContent("Bio is required.");
    expect($put).not.toHaveBeenCalled();
  });

  it("shows a failed save and stays on the step, ready to retry", async () => {
    $put.mockResolvedValue(reply({ error: "displayName is too long" }, 400));
    save();
    expect(await screen.findByRole("alert")).toHaveTextContent("displayName is too long");
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
    expect(onSaved).not.toHaveBeenCalled();
    expect(router.refresh).not.toHaveBeenCalled();
  });
});
