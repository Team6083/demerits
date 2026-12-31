import { auth } from "@/auth";
import { type ActionFailure, fail } from "./action-result";
import { resolveAccountLink } from "./data/records";

export type Viewer = {
  id: string;
  name: string;
  email: string | null;
  /** `email` when the identity provider verified it, else null. */
  verifiedEmail: string | null;
  image: string | null;
  /** Admins (ADMIN_ROLES): everything, including the rules and account links. */
  isAdmin: boolean;
  /** Admins and officers (OFFICER_ROLES): records and members. */
  canEdit: boolean;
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
    canEdit: session.user.canEdit,
  };
}

/**
 * For server actions that change data: every action checks for itself, never relying on the page that showed the
 * button. Returns the actor recorded in the audit log, or the failure to return.
 */
export async function requireEditor(adminOnly: boolean): Promise<{ actor: string } | ActionFailure> {
  const session = await auth();
  if (!session?.user) return fail("unauthenticated");
  if (!session.user.allowed) return fail("missing_role");
  if (!(adminOnly ? session.user.isAdmin : session.user.canEdit)) return fail("forbidden");
  return { actor: session.user.email ?? session.user.id ?? "unknown" };
}

/** Someone acting for themselves: `memberId` is the member their account is linked to, if any. */
export type Person = { actor: string; accountId: string; name: string; memberId: string | null };

/** For server actions anyone who may use the app can take for themselves, e.g. reporting work or claiming a task. */
export async function requirePerson(): Promise<Person | ActionFailure> {
  const viewer = await getViewer();
  if (viewer === "signed_out") return fail("unauthenticated");
  if (viewer === "no_access") return fail("missing_role");
  if (!viewer.id) return fail("forbidden");
  const link = await resolveAccountLink({ accountId: viewer.id, accountName: viewer.name, email: viewer.verifiedEmail });
  return { actor: viewer.email ?? viewer.id, accountId: viewer.id, name: viewer.name, memberId: "memberId" in link ? link.memberId : null };
}
