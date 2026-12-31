import type { Prisma } from "@/generated/prisma";
import prisma from "../prisma";

const ATTEMPTS = 6;

/**
 * Whether MongoDB dropped the transaction because another one wrote the same documents. Prisma reports that as P2034,
 * or as P2028 when it only notices at the next operation; P2028 is also used for timeouts, which are not retried.
 */
function lostToAnother(error: unknown): boolean {
  const { code, message } = error as { code?: string; message?: string };
  return code === "P2034" || (code === "P2028" && !!message?.includes("has been aborted"));
}

/**
 * Runs a transaction, again when it lost to another one writing the same documents, e.g. two people adding records at
 * once: MongoDB aborts the later one instead of making it wait. `run` must have no effects outside
 * the transaction. Returning a failure commits what was written before it, so check first and write last.
 */
export async function transact<T>(run: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await prisma.$transaction(run);
    } catch (error) {
      if (!lostToAnother(error) || attempt === ATTEMPTS) throw error;
      // Random, so the ones that collided do not collide again.
      await new Promise((resolve) => setTimeout(resolve, Math.random() * 40 * 2 ** attempt));
    }
  }
}
