"use client";

import NextLink from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useLocale } from "next-intl";

import { AccountMenu, AppShell, BuildInfo, LanguageMenu, type NavItem, SignInButton, SignOutMenuItem } from "@team6083/ui";

import { LANGUAGES, LOCALE_COOKIE } from "@/i18n/locales";

/** AppShell needs a link renderer and the current path, so the server layout hands its data to this client frame. */
export default function AppFrame(props: {
  appName: string;
  orgName?: string;
  nav: NavItem[];
  user?: { name?: string | null; email?: string | null; image?: string | null };
  signInAction: () => Promise<void>;
  signOutAction: () => Promise<void>;
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  const { appName, orgName, nav, user, signInAction, signOutAction, footer, children } = props;
  const pathname = usePathname();
  const router = useRouter();
  const locale = useLocale();

  // The server picks the locale from this cookie, so re-render with it set.
  const setLocale = (value: string) => {
    document.cookie = `${LOCALE_COOKIE}=${encodeURIComponent(value)}; path=/; max-age=31536000; samesite=lax`;
    router.refresh();
  };

  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`));
  const navWithActive = nav.map((item): NavItem => item.items
    ? { ...item, items: item.items.map((link) => ({ ...link, active: isActive(link.href) })) }
    : { ...item, active: isActive(item.href) });

  return (
    <AppShell
      appName={appName}
      orgName={orgName || undefined}
      width="wide"
      nav={navWithActive}
      renderLink={(href, linkChildren) => <NextLink href={href}>{linkChildren}</NextLink>}
      account={user
        ? <AccountMenu name={user.name ?? user.email ?? ""} detail={user.email ?? undefined} image={user.image ?? undefined}>
          <LanguageMenu languages={LANGUAGES} value={locale} onChange={setLocale} />
          <SignOutMenuItem onSelect={() => void signOutAction()} />
        </AccountMenu>
        : <SignInButton onClick={signInAction} />}
      buildInfo={<BuildInfo
        version={process.env.NEXT_PUBLIC_VERSION}
        commit={process.env.NEXT_PUBLIC_COMMIT_SHA}
        builtAt={process.env.NEXT_PUBLIC_BUILD_DATE}
      />}
      footer={footer}
    >
      {children}
    </AppShell>
  );
}
