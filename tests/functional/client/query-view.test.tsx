import { type QueryClient, useQuery } from "@tanstack/react-query";
import { act, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { QueryView } from "@/components/query-view";

import { renderWithQuery, testQueryClient } from "./helpers";

const load = vi.fn<() => Promise<string[]>>();

function Names({ staleError }: { staleError?: string }) {
  const query = useQuery({ queryKey: ["names"], queryFn: load });
  return (
    <QueryView query={query} error="Couldn't load names." staleError={staleError} empty="No names yet.">
      {(names) => <p>{names.join(", ")}</p>}
    </QueryView>
  );
}

const refetch = (client: QueryClient) => act(() => client.refetchQueries({ queryKey: ["names"] }));

describe("QueryView", () => {
  it("shows a loading line, then the data", async () => {
    load.mockResolvedValue(["Ada", "Bao"]);
    renderWithQuery(<Names />);
    expect(screen.getByText("Loading…")).toBeInTheDocument();
    expect(await screen.findByText("Ada, Bao")).toBeInTheDocument();
  });

  it("shows the empty note for an empty list, and the error for a failed load", async () => {
    load.mockResolvedValue([]);
    const { unmount } = renderWithQuery(<Names />);
    expect(await screen.findByText("No names yet.")).toBeInTheDocument();
    unmount();

    load.mockRejectedValue(new Error("down"));
    renderWithQuery(<Names />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load names.");
  });

  it("replaces the data when a refetch fails, or keeps it under staleError", async () => {
    for (const staleError of [undefined, "Out of date."]) {
      const client = testQueryClient();
      load.mockResolvedValue(["Ada"]);
      const { unmount } = renderWithQuery(<Names staleError={staleError} />, client);
      await screen.findByText("Ada");

      load.mockRejectedValue(new Error("down"));
      await refetch(client);
      expect(await screen.findByRole("alert")).toHaveTextContent(staleError ?? "Couldn't load names.");
      expect(screen.queryByText("Ada") !== null).toBe(staleError !== undefined);
      unmount();
    }
  });
});
