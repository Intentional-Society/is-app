// Code registry of program features (docs/design-programs.md, "Definition and
// attachment"). The registry is static and holds no components, so importing
// it from client code ships no feature code. Which programs have which
// features is data: the `program_features` table.

export const MESSAGE_BOX_FEATURE = "message-box";
export const INTENTIONAL_VENTURES_FEATURE = "intentional-ventures";

export type ProgramFeatureKey = typeof MESSAGE_BOX_FEATURE | typeof INTENTIONAL_VENTURES_FEATURE;

export type ProgramFeatureDefinition = {
  key: ProgramFeatureKey;
  name: string;
  description: string;
  // At most one program may have it. Admins aren't offered it on any other.
  singleProgram?: true;
};

export const PROGRAM_FEATURES: readonly ProgramFeatureDefinition[] = [
  {
    key: MESSAGE_BOX_FEATURE,
    name: "Message box",
    description: "Participants can leave short messages on the program page.",
  },
  {
    key: INTENTIONAL_VENTURES_FEATURE,
    name: "Intentional Ventures",
    description:
      "Collaborative workspace for IV funds, ventures, sessions, decision logs, treasury, and learning commons.",
    singleProgram: true,
  },
];

export const isProgramFeatureKey = (key: unknown): key is ProgramFeatureKey =>
  PROGRAM_FEATURES.some((f) => f.key === key);
