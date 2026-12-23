// Editing a draft round's groups in the admin round editor. Groups are arrays
// of person ids; these return new arrays and leave empty groups in place, so a
// group the admin just emptied stays on screen to be refilled.

// Participants who are in no group.
export const unassigned = (participants: string[], groups: string[][]): string[] =>
  participants.filter((person) => !groups.some((group) => group.includes(person)));

// Puts a person at the end of group `to`, or takes them out of every group
// when `to` is null.
export const movePerson = (groups: string[][], person: string, to: number | null): string[][] =>
  groups.map((group, index) => {
    const without = group.filter((member) => member !== person);
    return index === to ? [...without, person] : without;
  });

// Two people trade places. When one of them is in no group, the other ends up
// in no group.
export const swapPeople = (groups: string[][], a: string, b: string): string[][] =>
  groups.map((group) => group.map((member) => (member === a ? b : member === b ? a : member)));

// What is saved: empty groups dropped.
export const filledGroups = (groups: string[][]): string[][] => groups.filter((group) => group.length > 0);
