import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getTranslations } from "next-intl/server";

import type { NavItem } from "@team6083/ui";
import {
  LuBellRing, LuBrush, LuCalendarRange, LuClipboardList, LuFolderClock, LuGavel, LuHistory, LuListChecks, LuMegaphone, LuSettings2, LuShieldCheck,
  LuUserRound, LuUsers,
} from "react-icons/lu";

import { auth, signIn, signOutAndEndKeycloakSession } from "@/auth";
import { getOrgName } from "@/lib/config";
import AppFrame from "./_components/AppFrame";
import { Providers } from "./providers";

// ORG_NAME and the session are read at request time, so never prerender at build time.
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("App");
  const orgName = getOrgName();
  return {
    title: t("name"),
    description: orgName ? t("descriptionWithOrg", { org: orgName }) : t("description"),
    robots: { index: false, follow: false },
  };
}

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#09090b" },
  ],
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const orgName = getOrgName();
  // Set by src/proxy.ts; next-themes' inline script needs it to run under the CSP.
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const locale = await getLocale();
  const t = await getTranslations("App");
  const session = await auth();
  const user = session?.user;

  const nav: NavItem[] = !user?.allowed ? [] : [
    { href: "/", label: t("nav.overview"), icon: <LuClipboardList /> },
    { href: "/me", label: t("nav.me"), icon: <LuUserRound /> },
    { href: "/tasks", label: t("nav.tasks"), icon: <LuBrush /> },
    { href: "/reports", label: t("nav.reports"), icon: <LuMegaphone /> },
    {
      label: t("nav.records"),
      icon: <LuFolderClock />,
      items: [
        { href: "/violations", label: t("nav.violations"), icon: <LuGavel /> },
        { href: "/penalties", label: t("nav.penalties"), icon: <LuListChecks /> },
      ],
    },
    ...(user.canEdit ? [{
      label: t("nav.admin"),
      icon: <LuShieldCheck />,
      items: [
        { href: "/admin/members", label: t("nav.members"), icon: <LuUsers /> },
        // The rules: admins only.
        ...(user.isAdmin ? [
          { href: "/admin/choices", label: t("nav.choices"), icon: <LuSettings2 /> },
          { href: "/admin/seasons", label: t("nav.seasons"), icon: <LuCalendarRange /> },
          { href: "/admin/settings", label: t("nav.settings"), icon: <LuBellRing /> },
        ] : []),
        { href: "/admin/audit", label: t("nav.audit"), icon: <LuHistory /> },
      ],
    }] : []),
  ];

  const handleSignIn = async () => {
    "use server";
    await signIn("keycloak");
  };

  const handleSignOut = async () => {
    "use server";
    await signOutAndEndKeycloakSession();
  };

  return (
    <html lang={locale} suppressHydrationWarning>
      <body>
        <NextIntlClientProvider>
          <Providers locale={locale} nonce={nonce}>
            <AppFrame
              appName={t("name")}
              orgName={orgName}
              nav={nav}
              user={user ? { name: user.name, email: user.email, image: user.image } : undefined}
              signInAction={handleSignIn}
              signOutAction={handleSignOut}
              footer={orgName ? <>© {new Date().getFullYear()} {orgName}</> : undefined}
            >
              {children}
            </AppFrame>
          </Providers>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
