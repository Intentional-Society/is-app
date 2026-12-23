import { apiClient } from "@/lib/api";
import { readJson } from "@/lib/read-json";

// Query keys and fetchers shared by the mixer admin screens.

const mixer = apiClient.api.admin.mixer;

export const MIXER_PROGRAMS_KEY = ["admin", "mixer", "programs"] as const;
export const MIXER_PEOPLE_KEY = ["admin", "mixer", "people"] as const;
export const roundKey = (roundId: string) => ["admin", "mixer", "rounds", roundId] as const;
export const fairnessKey = (programId: string) => ["admin", "mixer", "fairness", programId] as const;

export const fetchMixerPrograms = async () =>
  (await readJson(await mixer.programs.$get(), "Couldn't load the mixer programs.")).programs;

export const fetchMixerPeople = async () => (await readJson(await mixer.people.$get(), "Couldn't load people.")).people;

export const fetchRound = async (roundId: string) =>
  readJson(await mixer.rounds[":id"].$get({ param: { id: roundId } }), "Couldn't load the round.");

export const fetchFairness = async (programId: string) =>
  (await readJson(await mixer.programs[":id"].fairness.$get({ param: { id: programId } }), "Couldn't load fairness."))
    .roster;

// What the API's mixer error codes mean to an admin.
export const MIXER_ERRORS: Record<string, string> = {
  not_found: "That no longer exists. Reload the page.",
  not_draft: "This round is already committed.",
  round_exists: "This program already has a round for that period.",
  no_groups: "Add at least one group before committing.",
  group_too_small: "Every group needs at least two people.",
  unknown_profile: "One of the selected members no longer exists. Reload the page.",
  not_participant: "Someone in a group is no longer a participant. Reload the page.",
  duplicate_person: "Someone is in two groups.",
};
