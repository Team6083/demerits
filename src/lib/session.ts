import { auth } from "@/auth";
import { type ActionFailure, fail } from "./action-result";

export type Viewer = {
  id: string;
  name: string;
  email: string | null;
  /** `email` when the identity provider verified it, else null. */
  verifiedEmail: string | null;
  image: string | null;
  isAdmin: boolean;
};

/**
 * For pages: the signed-in user, "signed_out" when nobody is signed in, or "no_access" when they are signed in but
 * lack ALLOWED_ROLES. Pages show the matching page (src/components/common/PageGate.tsx).
 */
export async function getViewer(): Promise<Viewer | "signed_out" | "no_access"> {
  const session = await auth();
  if (!session?.user) return "signed_out";
  if (!session.user.allowed) return "no_access";
  return {
    id: session.user.id ?? "",
    name: session.user.name ?? session.user.email ?? "",
    email: session.user.email ?? null,
    verifiedEmail: session.user.verifiedEmail ?? null,
    image: session.user.image ?? null,
    isAdmin: session.user.isAdmin,
  };
}

/**
 * For server actions that change data: every action checks for itself, never relying on the page that showed the
 * button. Returns the actor recorded in the audit log, or the failure to return.
 */
export async function requireAdminActor(): Promise<{ actor: string } | ActionFailure> {
  const session = await auth();
  if (!session?.user) return fail("unauthenticated");
  if (!session.user.allowed) return fail("missing_role");
  if (!session.user.isAdmin) return fail("forbidden");
  return { actor: session.user.email ?? session.user.id ?? "unknown" };
}
