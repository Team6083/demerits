"use client";

import { useTranslations } from "next-intl";

import { Badge } from "@chakra-ui/react";

import type { TaskPhase } from "@/lib/tasks";

const COLORS: Record<TaskPhase, string> = { claimable: "green", waiting: "orange", assigned: "blue", closed: "gray", cancelled: "gray" };

export default function PhaseBadge({ phase }: { phase: TaskPhase }) {
  const t = useTranslations("Tasks.phase");
  return <Badge colorPalette={COLORS[phase]}>{t(phase)}</Badge>;
}
