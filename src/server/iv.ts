import { isActiveParticipant, resolveIVProgram } from "./iv/access";

// Drives the "IV Dashboard" menu link. It resolves the program and checks
// membership the way the IV pages do, so the link and the dashboard agree.
export const isIvParticipant = async (userId: string): Promise<boolean> => {
  const program = await resolveIVProgram();
  return program !== null && (await isActiveParticipant(program.id, userId));
};
