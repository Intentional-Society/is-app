import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => {
  const byKey = { $put: vi.fn(), $delete: vi.fn() };
  const features = { $get: vi.fn(), ":key": byKey };
  return { apiClient: { api: { admin: { programs: { ":id": { features } } } } } };
});

import { ProgramFeaturesPanel } from "@/app/admin/programs/[id]/program-features-panel";
import { apiClient } from "@/lib/api";

const features = apiClient.api.admin.programs[":id"].features;
const $get = vi.mocked(features.$get);
const $put = vi.mocked(features[":key"].$put);
const $delete = vi.mocked(features[":key"].$delete);

const listed = (attached: boolean) =>
  ({
    ok: true,
    status: 200,
    json: async () => ({ features: [{ key: "a-feature", name: "A feature", description: "Does things.", attached }] }),
  }) as never;
const response = (status: number) => ({ ok: status === 200, status, json: async () => ({ ok: true }) }) as never;

const renderPanel = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ProgramFeaturesPanel programId="p1" />
    </QueryClientProvider>,
  );

const click = async (name: string) => fireEvent.click(await screen.findByRole("button", { name }));

describe("ProgramFeaturesPanel", () => {
  beforeEach(() => vi.resetAllMocks());

  it("asks before turning a feature on", async () => {
    $get.mockResolvedValueOnce(listed(false)).mockResolvedValue(listed(true));
    $put.mockResolvedValue(response(200));
    renderPanel();

    await click("Turn on");
    expect($put).not.toHaveBeenCalled();
    await click("Yes, turn on");
    await screen.findByRole("button", { name: "Turn off" });
    expect($put).toHaveBeenCalledWith({ param: { id: "p1", key: "a-feature" } });
  });

  it("asks before turning a feature off, and Cancel changes nothing", async () => {
    $get.mockResolvedValueOnce(listed(true)).mockResolvedValue(listed(false));
    $delete.mockResolvedValue(response(200));
    renderPanel();

    await click("Turn off");
    await click("Cancel");
    expect($delete).not.toHaveBeenCalled();
    await click("Turn off");
    await click("Yes, turn off");
    await screen.findByRole("button", { name: "Turn on" });
    expect($delete).toHaveBeenCalledTimes(1);
  });

  it("says when another program took the feature first", async () => {
    $get.mockResolvedValue(listed(false));
    $put.mockResolvedValue(response(409));
    renderPanel();

    await click("Turn on");
    await click("Yes, turn on");
    await waitFor(() => expect(screen.getByText("Another program already has this feature.")).toBeInTheDocument());
  });
});
