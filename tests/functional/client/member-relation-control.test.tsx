import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({
  apiClient: {
    api: {
      relations: {
        value: {
          ":relateeId": {
            $get: vi.fn(),
            $put: vi.fn(),
          },
        },
      },
    },
  },
}));

import { MemberRelationControl } from "@/app/members/[id]/relation-control";
import { apiClient } from "@/lib/api";

import { renderWithQuery, reply } from "./helpers";

const $get = vi.mocked(apiClient.api.relations.value[":relateeId"].$get);

const mockValue = (value: number | null) => {
  $get.mockResolvedValue(reply({ value }));
};

const mockFailure = () => {
  $get.mockResolvedValue(reply({}, 500));
};

describe("MemberRelationControl", () => {
  it("shows the relation strength headline for an existing relation", async () => {
    mockValue(2);
    renderWithQuery(<MemberRelationControl memberId="m1" memberName="Ada" />);

    // Regression guard: the label must render the headline string, not the
    // RELATION_VALUE_LABELS object (which stringifies to "[object Object]").
    expect(await screen.findByText("Connected · Friend")).toBeVisible();
    expect(screen.getByRole("button", { name: "Edit" })).toBeVisible();
  });

  it("shows a connect affordance when there is no relation", async () => {
    mockValue(null);
    renderWithQuery(<MemberRelationControl memberId="m1" memberName="Ada" />);

    expect(await screen.findByText("Not connected")).toBeVisible();
    expect(screen.getByRole("button", { name: "Connect" })).toBeVisible();
  });

  it("surfaces a load error instead of masking it as 'not connected'", async () => {
    mockFailure();
    renderWithQuery(<MemberRelationControl memberId="m1" memberName="Ada" />);

    expect(await screen.findByText("Couldn't load connection")).toBeVisible();
  });
});
