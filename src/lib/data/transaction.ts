import type { Prisma } from "@/generated/prisma";
import prisma from "../prisma";

const ATTEMPTS = 6;

/**
 * Runs a transaction, again when it lost to another one writing the same documents (Prisma P2034), e.g. two people
 * adding records at once: MongoDB aborts the later one instead of making it wait. `run` must have no effects outside
 * the transaction. Returning a failure commits what was written before it, so check first and write last.
 */
export async function transact<T>(run: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await prisma.$transaction(run);
    } catch (error) {
      if ((error as { code?: string }).code !== "P2034" || attempt === ATTEMPTS) throw error;
      // Random, so the ones that collided do not collide again.
      await new Promise((resolve) => setTimeout(resolve, Math.random() * 40 * 2 ** attempt));
    }
  }
}
