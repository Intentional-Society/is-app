import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({
  apiClient: {
    api: {
      members: { $get: vi.fn() },
      invites: {
        $post: vi.fn(),
        mine: { $get: vi.fn() },
        ":code": { revoke: { $post: vi.fn() } },
      },
    },
  },
}));

import { InvitesPanel } from "@/app/invites/invites-panel";
import { apiClient } from "@/lib/api";
import type { Me } from "@/lib/api-types";

const $members = vi.mocked(apiClient.api.members.$get);
const $mine = vi.mocked(apiClient.api.invites.mine.$get);
const $create = vi.mocked(apiClient.api.invites.$post);
const $revoke = vi.mocked(apiClient.api.invites[":code"].revoke.$post);

const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as never;
const fail = (status: number, body: unknown = {}) => ({ ok: false, status, json: async () => body }) as never;

const invite = {
  code: "ABCDEFGHJK",
  note: "For Ada",
  createdAt: "2026-12-01T18:00:00.000Z",
  expiresAt: "2026-12-31T18:00:00.000Z",
  redeemedAt: null,
  revokedAt: null,
  status: "active",
};

const renderPanel = () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <InvitesPanel me={{ id: "me" } as Me} />
    </QueryClientProvider>,
  );
};

describe("InvitesPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    $members.mockResolvedValue(ok({ members: [] }));
    $mine.mockResolvedValue(ok({ invites: [invite] }));
  });

  it("lists the member's invites with status, code and actions", async () => {
    renderPanel();
    expect(await screen.findByText("For Ada")).toBeInTheDocument();
    expect(screen.getByText("active")).toBeInTheDocument();
    expect(screen.getByText("ABCDEFGHJK")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy link" })).toBeInTheDocument();
  });

  it("revokes only after the second click", async () => {
    $revoke.mockResolvedValue(ok({ ok: true }));
    renderPanel();
    fireEvent.click(await screen.findByRole("button", { name: "Revoke" }));
    expect($revoke).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect($revoke).toHaveBeenCalledWith({ param: { code: "ABCDEFGHJK" } }));
  });

  it("shows a failed revoke on its row", async () => {
    $revoke.mockResolvedValue(fail(500));
    renderPanel();
    fireEvent.click(await screen.findByRole("button", { name: "Revoke" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(await screen.findByText("Couldn't revoke this invite. Try again.")).toBeInTheDocument();
  });

  it("creates an invite, clears the form and refetches the list", async () => {
    $create.mockResolvedValue(ok({}));
    renderPanel();
    await screen.findByText("For Ada");
    fireEvent.change(screen.getByLabelText(/Who are you inviting/), { target: { value: "A friend from the garden" } });
    fireEvent.click(screen.getByRole("button", { name: "Create invite" }));

    await waitFor(() =>
      expect($create).toHaveBeenCalledWith({
        json: { note: "A friend from the garden", relationValue: null, hints: [] },
      }),
    );
    await waitFor(() => expect($mine).toHaveBeenCalledTimes(2));
    expect(screen.getByLabelText(/Who are you inviting/)).toHaveValue("");
  });

  it("explains the cap when creating hits 429", async () => {
    $create.mockResolvedValue(fail(429, { error: "too_many_active_invites", limit: 50 }));
    renderPanel();
    fireEvent.change(screen.getByLabelText(/Who are you inviting/), { target: { value: "One friend too many" } });
    fireEvent.click(screen.getByRole("button", { name: "Create invite" }));
    expect(await screen.findByText(/You already have 50 active invites/)).toBeInTheDocument();
  });

  it("shows a load error when the list fails to load", async () => {
    $mine.mockResolvedValue(fail(500));
    renderPanel();
    expect(await screen.findByText("Couldn't load invites.")).toBeInTheDocument();
  });
});
