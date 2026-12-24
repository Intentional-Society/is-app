import { fireEvent, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({
  apiClient: {
    api: {
      relations: {
        value: {
          ":relateeId": {
            $put: vi.fn(),
            $delete: vi.fn(),
          },
        },
      },
    },
  },
}));

import { RELATION_CANDIDATES_QUERY_KEY, relationMiniMapQueryKey, relationValueQueryKey } from "@/app/myweb/query-keys";
import { RelatingDialog, type RelatingTarget } from "@/app/myweb/relating-dialog";
import { apiClient } from "@/lib/api";

import { renderWithQuery, reply, testQueryClient } from "./helpers";

const $put = vi.mocked(apiClient.api.relations.value[":relateeId"].$put);
const $delete = vi.mocked(apiClient.api.relations.value[":relateeId"].$delete);

const renderDialog = (target: RelatingTarget | null, onClose = vi.fn()) => {
  renderWithQuery(<RelatingDialog target={target} onClose={onClose} />);
  return { onClose };
};

// As the callers do: one dialog, whose target comes and goes.
function OneDialog() {
  const [target, setTarget] = useState<RelatingTarget | null>({ id: "m1", displayName: "Ada" });
  return (
    <>
      <button type="button" onClick={() => setTarget({ id: "m2", displayName: "Bao" })}>
        next member
      </button>
      <RelatingDialog target={target} onClose={() => setTarget(null)} />
    </>
  );
}

beforeEach(() => vi.clearAllMocks());

describe("RelatingDialog — No Relationship option", () => {
  it("offers the No Relationship option when a relationship already exists", async () => {
    renderDialog({ id: "m1", displayName: "Ada", currentValue: 3 });

    expect(await screen.findByRole("button", { name: /No Relationship/ })).toBeVisible();
  });

  // Removing has no confirm step, so the key press that opened the dialog mustn't
  // land on it.
  it("doesn't open with the remove button focused", async () => {
    renderDialog({ id: "m1", displayName: "Ada", currentValue: 3 });
    await waitFor(() => expect(screen.getByRole("dialog")).toHaveFocus());
  });

  it("hides the No Relationship option for a fresh suggestion with no relationship", async () => {
    renderDialog({ id: "m1", displayName: "Ada" });

    // The 1–4 buttons render, but there's nothing to remove.
    expect(await screen.findByRole("button", { name: /Acquaintance/ })).toBeVisible();
    expect(screen.queryByRole("button", { name: /No Relationship/ })).toBeNull();
  });

  it("shows the member's avatar in the header (#420)", () => {
    // No photo set → the Avatar falls back to initials, distinct from the
    // "Who is Bao Tran to you?" title text.
    renderDialog({ id: "m1", displayName: "Bao Tran" });
    expect(screen.getByText("BT")).toBeVisible();
  });

  it("removes via DELETE and closes the dialog on success", async () => {
    $delete.mockResolvedValue(reply({ ok: true }));
    const { onClose } = renderDialog({ id: "m1", displayName: "Ada", currentValue: 3 });

    fireEvent.click(await screen.findByRole("button", { name: /No Relationship/ }));

    await waitFor(() => expect($delete).toHaveBeenCalledWith({ param: { relateeId: "m1" } }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });
});

describe("RelatingDialog — rating a member", () => {
  it("saves the clicked depth, closes, and tells the caller", async () => {
    $put.mockResolvedValue(reply({ ok: true }));
    const onClose = vi.fn();
    const onRelated = vi.fn();
    renderWithQuery(
      <RelatingDialog target={{ id: "m1", displayName: "Ada" }} onClose={onClose} onRelated={onRelated} />,
    );
    fireEvent.click(await screen.findByRole("button", { name: /Close Friend/ }));
    await waitFor(() => expect(onRelated).toHaveBeenCalledWith("m1"));
    expect($put).toHaveBeenCalledWith({ param: { relateeId: "m1" }, json: { value: 3 } });
    expect(onClose).toHaveBeenCalled();
  });

  it("takes 1–4 as shortcuts, but leaves browser shortcuts like Ctrl+1 alone", async () => {
    $put.mockResolvedValue(reply({ ok: true }));
    const { onClose } = renderDialog({ id: "m1", displayName: "Ada" });
    for (const modifier of ["ctrlKey", "metaKey", "altKey"]) {
      // fireEvent returns false when a handler prevented the default.
      expect(fireEvent.keyDown(window, { key: "1", [modifier]: true })).toBe(true);
    }
    expect($put).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: "2" });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect($put).toHaveBeenCalledExactlyOnceWith({ param: { relateeId: "m1" }, json: { value: 2 } });
  });

  it("marks the member's relation and mini-map stale, for the profile page behind it", async () => {
    $put.mockResolvedValue(reply({ ok: true }));
    const client = testQueryClient();
    const shown = [relationValueQueryKey("m1"), relationMiniMapQueryKey("m1")];
    for (const key of shown) client.setQueryData(key, {});
    const onClose = vi.fn();
    renderWithQuery(<RelatingDialog target={{ id: "m1", displayName: "Ada" }} onClose={onClose} />, client);
    fireEvent.click(await screen.findByRole("button", { name: /Close Friend/ }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(shown.map((key) => client.getQueryState(key)?.isInvalidated)).toEqual([true, true]);
  });

  it("takes the member's card out of a cached suggestion feed", async () => {
    $put.mockResolvedValue(reply({ ok: true }));
    const client = testQueryClient();
    client.setQueryData(RELATION_CANDIDATES_QUERY_KEY, { suggestions: [{ id: "m1" }, { id: "m2" }], otherMembers: [] });
    renderWithQuery(<RelatingDialog target={{ id: "m1", displayName: "Ada" }} onClose={vi.fn()} />, client);
    fireEvent.click(await screen.findByRole("button", { name: /Close Friend/ }));
    await waitFor(() =>
      expect(client.getQueryData(RELATION_CANDIDATES_QUERY_KEY)).toEqual({
        suggestions: [{ id: "m2" }],
        otherMembers: [],
      }),
    );
  });

  it("clears a failure when the dialog closes, so the next member starts clean", async () => {
    $put.mockResolvedValue(reply({}, 500));
    renderWithQuery(<OneDialog />);
    fireEvent.click(await screen.findByRole("button", { name: /Friend.*genuine/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't save the relationship.");

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(screen.getByText("next member"));
    expect(await screen.findByText("Bao")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
