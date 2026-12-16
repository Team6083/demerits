import { headers } from "next/headers";
import { getTranslations } from "next-intl/server";
import type { ReactElement } from "react";

import { Button } from "@chakra-ui/react";
import { NoAccessPage, StatusPage } from "@team6083/ui";
import { LuLogIn, LuShieldX } from "react-icons/lu";

import { signIn, signOutAndEndKeycloakSession } from "@/auth";
import { getViewer, type Viewer } from "@/lib/session";

/** Only a path on this site, so the sign-in cannot send people elsewhere afterwards. */
function safePath(value: string | null): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return "/";
  return value;
}

/**
 * Asks to sign in, coming back to this page afterwards. A page rather than an automatic redirect: the sign-in starts
 * from a POST on this site (Auth.js checks its CSRF token), and coming back from Keycloak's sign-out lands here
 * instead of starting a new sign-in on its own.
 */
async function SignInRequired() {
  const t = await getTranslations("SignIn");
  const back = safePath((await headers()).get("x-pathname"));
  return <StatusPage icon={<LuLogIn />} title={t("title")} description={t("description")} actions={
    <form action={async () => {
      "use server";
      await signIn("keycloak", { redirectTo: back });
    }}>
      <Button type="submit">{t("button")}</Button>
    </form>
  } />;
}

/** The team's shared page for "signed in, but no role in ALLOWED_ROLES", with a way to switch accounts. */
async function NoAccess() {
  const t = await getTranslations("AuthError");
  return <NoAccessPage actions={
    <form action={async () => {
      "use server";
      await signOutAndEndKeycloakSession();
    }}>
      <Button type="submit">{t("signOut")}</Button>
    </form>
  } />;
}

/** For admin pages opened by someone who may not use them. */
async function AdminOnly({ adminOnly }: { adminOnly: boolean }) {
  const t = await getTranslations("Common");
  return <StatusPage icon={<LuShieldX />} title={t("adminOnlyTitle")} description={t(adminOnly ? "adminOnlyDescription" : "editorsOnlyDescription")} />;
}

/** Every page starts here: the viewer, or the page to show instead. */
/** `edit`: for admins and officers; `admin`: for admins only. */
export async function pageViewer(options: { admin?: boolean; edit?: boolean } = {}): Promise<{ viewer: Viewer } | { page: ReactElement }> {
  const viewer = await getViewer();
  if (viewer === "signed_out") return { page: <SignInRequired /> };
  if (viewer === "no_access") return { page: <NoAccess /> };
  if (options.admin && !viewer.isAdmin) return { page: <AdminOnly adminOnly /> };
  if (options.edit && !viewer.canEdit) return { page: <AdminOnly adminOnly={false} /> };
  return { viewer };
}
