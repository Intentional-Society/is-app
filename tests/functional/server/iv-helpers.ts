import { randomUUID } from "node:crypto";
import { vi } from "vitest";

import { INTENTIONAL_VENTURES_FEATURE } from "@/lib/program-features";
import { db } from "@/server/db";
import { type ResolvedIVProgram, resolveIVProgram } from "@/server/iv/access";
import { programFeatures } from "@/server/schema";

import { createProgram } from "./helpers";

// The real resolveIVProgram returns the DB's oldest IV program, which parallel
// test files share. A file that uses these helpers spies on the module first:
//
//   vi.mock(import("@/server/iv/access"), { spy: true });
//
// Each test then creates an IV program of its own and points the resolver at
// it; resetIVProgram() restores the real resolver.

export const createIVProgram = async (name = "IV Test"): Promise<ResolvedIVProgram> => {
  const slug = `iv-${randomUUID().slice(0, 8)}`;
  const program = { id: await createProgram({ slug, name }), slug, name };
  await db.insert(programFeatures).values({ programId: program.id, featureKey: INTENTIONAL_VENTURES_FEATURE });
  vi.mocked(resolveIVProgram).mockResolvedValue(program);
  return program;
};

export const resetIVProgram = () => {
  vi.mocked(resolveIVProgram).mockReset();
};
