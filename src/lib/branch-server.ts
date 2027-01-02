import { prisma } from "./prisma";
import { branchProfile, type BranchProfile } from "./branch";

/** Perfil do ramo da loja (Settings.branch); assistência é o padrão. */
export async function getBranchProfile(): Promise<BranchProfile> {
  const s = await prisma.settings.findUnique({
    where: { id: "main" },
    select: { branch: true },
  }).catch(() => null);
  return branchProfile(s?.branch);
}
