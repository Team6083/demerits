// What every server action goes through: the check of who is asking, a refresh of every page after a change, and
// errors that never leak internals.

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";

import { type ActionFailure, type ActionResult, fail } from "./action-result";
import { logger } from "./logger";
import { type Person, requireEditor, requirePerson } from "./session";

async function runAction<W extends object, T>(
  name: string,
  who: () => Promise<W | ActionFailure>,
  run: (who: W) => Promise<ActionResult<T>>,
): Promise<ActionResult<T>> {
  try {
    const caller = await who();
    if ("ok" in caller) return caller;
    const result = await run(caller);
    if (result.ok) revalidatePath("/", "layout");
    else logger.info({ action: name, code: result.code }, "action refused");
    return result;
  } catch (error) {
    unstable_rethrow(error);
    const code = (error as { code?: unknown })?.code;
    logger.error({ action: name, err: error instanceof Error ? error.name : "unknown", code: typeof code === "string" ? code : undefined }, "action failed");
    return fail("internal_error");
  }
}

/** For changes admins and officers make; with `adminOnly`, admins only. */
export function adminAction<T>(name: string, run: (actor: string) => Promise<ActionResult<T>>, { adminOnly = false } = {}): Promise<ActionResult<T>> {
  return runAction(name, () => requireEditor(adminOnly), ({ actor }) => run(actor));
}

/**
 * For what anyone who may use the app does for themselves. Who they are comes from the session, never from the
 * browser: `run` must take the account and member from `person`, and ignore any id sent for them.
 */
export function personAction<T>(name: string, run: (person: Person) => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  return runAction(name, requirePerson, run);
}

/** For officers deciding about someone's work, which they may not do for their own. */
export function officerAction<T>(name: string, run: (officer: Person) => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  return runAction(name, async () => {
    const editor = await requireEditor(false);
    return "ok" in editor ? editor : requirePerson();
  }, run);
}

export function isVersion(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) > 0;
}

export function isId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{24}$/.test(value);
}

export function badVersion() {
  return fail("invalid_request", { fields: [{ field: "version", code: "invalid" }] });
}
