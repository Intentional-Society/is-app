import { describe, expect, it } from "vitest";

import { filledGroups, movePerson, swapPeople, unassigned } from "@/lib/mixer-draft";

const groups = [["ann", "bo"], ["cy"], []];

describe("mixer draft editing", () => {
  it("lists participants who are in no group", () => {
    expect(unassigned(["ann", "bo", "cy", "dee", "eli"], groups)).toEqual(["dee", "eli"]);
  });

  it("moves a person to the end of another group", () => {
    expect(movePerson(groups, "ann", 1)).toEqual([["bo"], ["cy", "ann"], []]);
  });

  it("moves an unassigned person into a group, and keeps a person already there in place of a duplicate", () => {
    expect(movePerson(groups, "dee", 2)).toEqual([["ann", "bo"], ["cy"], ["dee"]]);
    expect(movePerson(groups, "ann", 0)).toEqual([["bo", "ann"], ["cy"], []]);
  });

  it("takes a person out of every group", () => {
    expect(movePerson(groups, "cy", null)).toEqual([["ann", "bo"], [], []]);
  });

  it("swaps two people in place", () => {
    expect(swapPeople(groups, "ann", "cy")).toEqual([["cy", "bo"], ["ann"], []]);
  });

  it("swaps a grouped person with an unassigned one, leaving the first unassigned", () => {
    const swapped = swapPeople(groups, "bo", "dee");
    expect(swapped).toEqual([["ann", "dee"], ["cy"], []]);
    expect(unassigned(["ann", "bo", "cy", "dee"], swapped)).toEqual(["bo"]);
  });

  it("drops empty groups for saving, and does not change its input", () => {
    expect(filledGroups(groups)).toEqual([["ann", "bo"], ["cy"]]);
    expect(groups).toEqual([["ann", "bo"], ["cy"], []]);
  });
});
