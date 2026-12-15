import Link from "next/link";
import { getTranslations } from "next-intl/server";

import { Button } from "@chakra-ui/react";
import { NoAccessPage, StatusPage } from "@team6083/ui";
import { LuShieldAlert } from "react-icons/lu";

import { signOutAndEndKeycloakSession } from "@/auth";

const KNOWN_ERRORS = ["VerificationUnavailable", "AccessDenied", "Configuration"] as const;

export default async function AuthErrorPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const t = await getTranslations("AuthError");

  const actions = <>
    {/* Ends the Keycloak SSO session too; otherwise signing in again silently comes back here. */}
    <form action={async () => {
      "use server";
      await signOutAndEndKeycloakSession();
    }}>
      <Button type="submit">{t("signOut")}</Button>
    </form>
    <Button variant="outline" asChild><Link href="/">{t("home")}</Link></Button>
  </>;

  // The team's shared page for "signed in, but no role in ALLOWED_ROLES".
  if (error === "MissingRole") return <NoAccessPage actions={actions} />;

  const key = (KNOWN_ERRORS as readonly string[]).includes(error ?? "") ? error as (typeof KNOWN_ERRORS)[number] : "generic";
  return <StatusPage icon={<LuShieldAlert />} title={t(`${key}.title`)} description={t(`${key}.description`)} actions={actions} />;
}
