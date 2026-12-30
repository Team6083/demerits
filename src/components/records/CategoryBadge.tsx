"use client";

import { useTranslations } from "next-intl";

import { Badge } from "@chakra-ui/react";

import type { PointCategory } from "@/lib/categories";

/** Marks safety points. General ones, nearly all of them, get no badge. */
export default function CategoryBadge({ category }: { category: PointCategory }) {
  const t = useTranslations("Categories");
  return category === "safety" ? <Badge size="xs" colorPalette="purple">{t("safety")}</Badge> : null;
}
