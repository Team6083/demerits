import { getTranslations } from "next-intl/server";

import { Stack } from "@chakra-ui/react";
import { TitleBar } from "@team6083/ui";

import { pageViewer } from "@/components/common/PageGate";
import TasksPanel, { PublishButton } from "@/components/tasks/TasksPanel";
import { getTimeZone } from "@/lib/config";
import { toTaskDTO } from "@/lib/data/dto";
import { loadAccountLink } from "@/lib/data/page-data";
import { getSettings } from "@/lib/data/records";
import { heldTaskId } from "@/lib/data/task-data";
import { listTasks } from "@/lib/data/tasks";

export default async function TasksPage() {
  const gate = await pageViewer();
  if ("page" in gate) return gate.page;

  const t = await getTranslations("Tasks");
  const [{ active, finished }, rules, link] = await Promise.all([listTasks(), getSettings(), loadAccountLink(gate.viewer)]);
  const mine = await heldTaskId(link.status === "linked" ? link.memberId : null);

  return (
    <Stack gap={6}>
      <TitleBar title={t("title")} description={t("description")} end={gate.viewer.canEdit && <PublishButton rules={rules} timeZone={getTimeZone()} />} />
      <TasksPanel active={active.map(toTaskDTO)} finished={finished.map(toTaskDTO)} mine={mine} now={new Date().toISOString()} />
    </Stack>
  );
}
