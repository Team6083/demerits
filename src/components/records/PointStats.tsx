import { SimpleGrid, Stat } from "@chakra-ui/react";

import { pointLevel, type ReminderSettings } from "@/lib/reminders";

export type PointStat = { label: string; value: number; help?: string };

/**
 * Color for an outstanding-points card. With settings (one member's points), by threshold: red from the alert
 * threshold, yellow from the warning one, gray below them. Without (a team total), red whenever anything is owed.
 * Green when nothing is owed.
 */
export function outstandingPalette(points: number, settings?: ReminderSettings) {
  if (points <= 0) return "green";
  if (!settings) return "red";
  const level = pointLevel(points, settings);
  return level === "alert" ? "red" : level === "warn" ? "yellow" : "gray";
}

/**
 * Points as large figures in cards. The first card, outstanding points (the number the thresholds apply to), is
 * heavier and colored with `palette`.
 */
export default function PointStats({ first, rest, palette }: { first: PointStat; rest: PointStat[]; palette: string }) {
  return (
    <SimpleGrid columns={{ base: 2, md: 4 }} gap={4}>
      <Stat.Root colorPalette={palette} borderWidth="2px" borderColor="colorPalette.solid" bg="colorPalette.subtle" rounded="l3" p={5}>
        <Stat.Label color="colorPalette.fg" fontWeight="semibold">{first.label}</Stat.Label>
        <Stat.ValueText color="colorPalette.fg" fontSize={{ base: "4xl", md: "5xl" }} lineHeight="1">{first.value}</Stat.ValueText>
        {first.help && <Stat.HelpText color="colorPalette.fg">{first.help}</Stat.HelpText>}
      </Stat.Root>
      {rest.map((s) => (
        <Stat.Root key={s.label} borderWidth="1px" rounded="l3" p={5}>
          <Stat.Label>{s.label}</Stat.Label>
          <Stat.ValueText fontSize={{ base: "3xl", md: "4xl" }} lineHeight="1">{s.value}</Stat.ValueText>
          {s.help && <Stat.HelpText>{s.help}</Stat.HelpText>}
        </Stat.Root>
      ))}
    </SimpleGrid>
  );
}
