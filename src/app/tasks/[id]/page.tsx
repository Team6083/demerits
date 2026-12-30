import { notFound } from "next/navigation";

import { PageColumn } from "@team6083/ui";

import { pageViewer } from "@/components/common/PageGate";
import TaskView from "@/components/tasks/TaskView";
import { getTimeZone } from "@/lib/config";
import { toTaskDTO } from "@/lib/data/dto";
import { loadAccountLink } from "@/lib/data/page-data";
import { getSettings } from "@/lib/data/records";
import { loadTaskPeople } from "@/lib/data/task-data";
import { getTask } from "@/lib/data/tasks";

export default async function TaskPage({ params }: { params: Promise<{ id: string }> }) {
  const gate = await pageViewer();
  if ("page" in gate) return gate.page;

  const { id } = await params;
  if (!/^[0-9a-f]{24}$/.test(id)) notFound();
  const [task, rules, link] = await Promise.all([getTask(id), getSettings(), loadAccountLink(gate.viewer)]);
  if (!task) notFound();
  const myId = link.status === "linked" ? link.memberId : null;
  const people = await loadTaskPeople(task, { memberId: myId, canEdit: gate.viewer.canEdit }, rules);

  return (
    <PageColumn>
      <TaskView task={toTaskDTO(task)} people={people} myId={myId} rules={rules} timeZone={getTimeZone()} canEdit={gate.viewer.canEdit}
        now={new Date().toISOString()} />
    </PageColumn>
  );
}
