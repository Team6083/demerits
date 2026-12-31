"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Alert, Badge, Checkbox, HStack, Stack, Text } from "@chakra-ui/react";
import { toaster } from "@team6083/ui";

import { assignTaskAction } from "@/app/task-actions";
import FormDialog from "@/components/common/FormDialog";
import type { TaskDTO } from "@/lib/data/dto";
import type { TaskPeople } from "@/lib/data/task-data";
import { pointsToClear } from "@/lib/tasks";

/** Confirms who does a task: the claimants the ranking chose, and members picked for the places left. */
export default function AssignDialog({ task, people, onClose }: { task: TaskDTO; people: TaskPeople; onClose: () => void }) {
  const t = useTranslations("Tasks");
  const router = useRouter();
  const [direct, setDirect] = useState<string[]>([]);
  const [fewerSlots, setFewerSlots] = useState(false);

  const selected = people.claims.filter((c) => c.selected);
  const open = task.slots - selected.length;
  const unfilled = open - direct.length;
  const total = selected.length + direct.length;
  const clears = (points: number) => t("clears", { points: pointsToClear(task.points, points), outstanding: points });

  const submit = async () => {
    const result = await assignTaskAction(task.id, task.version, { selected: selected.map((c) => c.memberId), direct, fewerSlots: unfilled > 0 && fewerSlots });
    // Show the new order behind the message that asks to look again.
    if (!result.ok && result.code === "ranking_changed") {
      setDirect([]);
      router.refresh();
    }
    return result;
  };

  return (
    <FormDialog
      open
      onOpenChange={(next) => { if (!next) onClose(); }}
      title={t("assignTitle")}
      submitLabel={t("assignConfirm", { count: total })}
      onSubmit={submit}
      onDone={() => toaster.create({ type: "success", description: t("assigned") })}
      renderBody={(fieldError) => (
        <Stack gap={5}>
          <Stack gap={2}>
            <Text fontWeight="semibold">{t("selectedTitle", { count: selected.length, slots: task.slots })}</Text>
            {selected.length === 0 && <Text color="fg.muted">{t("selectedEmpty")}</Text>}
            {selected.map((c) => (
              <HStack key={c.memberId} justify="space-between" gap={3}>
                <Text>{c.rank}. {c.name}</Text>
                <Text textStyle="sm" color="fg.muted">{clears(c.points)}</Text>
              </HStack>
            ))}
          </Stack>

          {open > 0 && (
            <Stack gap={2}>
              <HStack>
                <Text fontWeight="semibold">{t("directTitle")}</Text>
                <Badge colorPalette={unfilled > 0 ? "orange" : "green"}>{t("placesLeft", { count: Math.max(unfilled, 0) })}</Badge>
              </HStack>
              <Text textStyle="sm" color="fg.muted">{t("directHelp")}</Text>
              {people.candidates.length === 0 && <Text>{t("directEmpty")}</Text>}
              <Stack gap={2} maxH="15rem" overflowY="auto" role="group" aria-label={t("directTitle")}>
                {people.candidates.map((m) => {
                  const picked = direct.includes(m.memberId);
                  return (
                    <Checkbox.Root key={m.memberId} checked={picked} disabled={!picked && unfilled <= 0}
                      onCheckedChange={(e) => setDirect(e.checked ? [...direct, m.memberId] : direct.filter((id) => id !== m.memberId))}>
                      <Checkbox.HiddenInput />
                      <Checkbox.Control />
                      <Checkbox.Label flex="1">{m.name}{m.longUncleared && <Badge ms={2} size="xs" colorPalette="red">{t("longUncleared")}</Badge>}</Checkbox.Label>
                      <Text textStyle="sm" color="fg.muted">{clears(m.points)}</Text>
                    </Checkbox.Root>
                  );
                })}
              </Stack>
              {unfilled > 0 && total > 0 && (
                <Checkbox.Root checked={fewerSlots} onCheckedChange={(e) => setFewerSlots(e.checked === true)}>
                  <Checkbox.HiddenInput />
                  <Checkbox.Control />
                  <Checkbox.Label>{t("fewerSlots", { count: total })}</Checkbox.Label>
                </Checkbox.Root>
              )}
            </Stack>
          )}

          {fieldError("direct") && (
            <Alert.Root status="error">
              <Alert.Indicator />
              <Alert.Content><Alert.Description>{fieldError("direct")}</Alert.Description></Alert.Content>
            </Alert.Root>
          )}
          <Text textStyle="sm" color="fg.muted">{t("assignHelp")}</Text>
        </Stack>
      )}
    />
  );
}
