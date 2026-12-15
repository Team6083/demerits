import Link from "next/link";
import { getTranslations } from "next-intl/server";

import { Button } from "@chakra-ui/react";
import { StatusPage } from "@team6083/ui";
import { LuSearchX } from "react-icons/lu";

export default async function NotFound() {
  const t = await getTranslations("Common");
  return <StatusPage icon={<LuSearchX />} title={t("notFoundTitle")} description={t("notFoundDescription")}
    actions={<Button asChild><Link href="/">{t("home")}</Link></Button>} />;
}
