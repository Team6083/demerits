import { Fragment, type ReactNode } from "react";

import { Box, HStack, Icon, Separator, Stack, Text } from "@chakra-ui/react";
import { LuCircleAlert, LuInfo, LuTriangleAlert } from "react-icons/lu";

export type ReminderStatus = "error" | "warning" | "info";
export type ReminderRow = { key: string; status: ReminderStatus; title?: string; text: string; action?: ReactNode };

const ORDER: Record<ReminderStatus, number> = { error: 0, warning: 1, info: 2 };
const ICON = { error: <LuCircleAlert />, warning: <LuTriangleAlert />, info: <LuInfo /> };
const COLOR = { error: "fg.error", warning: "fg.warning", info: "fg.info" };

/** The most serious status among the rows, for coloring what holds them. */
export function topStatus(rows: ReminderRow[]): ReminderStatus | null {
  return rows.reduce<ReminderStatus | null>((top, r) => (top === null || ORDER[r.status] < ORDER[top] ? r.status : top), null);
}

/** Reminders as one list, the most serious first, each with an icon in its color. */
export default function ReminderRows({ rows }: { rows: ReminderRow[] }) {
  const sorted = [...rows].sort((a, b) => ORDER[a.status] - ORDER[b.status]);
  return (
    // Separators are drawn here rather than with Stack's `separator`: server components render this too, and the
    // children Stack receives from one are not ones it can place separators between the same way on the server and
    // in the browser (a hydration mismatch).
    <Stack gap={3}>
      {sorted.map((row, i) => (
        <Fragment key={row.key}>
          {i > 0 && <Separator />}
          <HStack align="flex-start" gap={3}>
            {/* The icon goes in as a child, not `as`: this also renders in server components, which cannot pass functions. */}
            <Icon color={COLOR[row.status]} boxSize={5} mt={row.title ? 0.5 : 0} flexShrink={0}>{ICON[row.status]}</Icon>
            <Box flex="1" minW={0}>
              {row.title && <Text fontWeight="semibold" color={COLOR[row.status]}>{row.title}</Text>}
              <Text textStyle="sm" color={row.title ? "fg.muted" : undefined}>{row.text}</Text>
            </Box>
            {row.action && <Box flexShrink={0} alignSelf="center">{row.action}</Box>}
          </HStack>
        </Fragment>
      ))}
    </Stack>
  );
}
