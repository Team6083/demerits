import { getTranslations } from "next-intl/server";

import { Stack } from "@chakra-ui/react";
import { PageColumn, TitleBar } from "@team6083/ui";

import { pageViewer } from "@/components/common/PageGate";
import ReportsPanel, { NewReportButton } from "@/components/tasks/ReportsPanel";
import UnsentSlack from "@/components/tasks/UnsentSlack";
import { getTimeZone } from "@/lib/config";
import { toReportDTO } from "@/lib/data/dto";
import { getSettings } from "@/lib/data/records";
import { listUnsentSlack } from "@/lib/data/slack-messages";
import { listOwnReports, listReportsToReview, listTasksOfReports } from "@/lib/data/tasks";

export default async function ReportsPage() {
  const gate = await pageViewer();
  if ("page" in gate) return gate.page;
  const { viewer } = gate;

  const t = await getTranslations("Reports");
  // Others' reports are only for the officers who review them.
  const [mine, review, rules, unsent] = await Promise.all([
    listOwnReports(viewer.id),
    viewer.canEdit ? listReportsToReview() : null,
    getSettings(),
    viewer.canEdit ? listUnsentSlack({ reports: true }) : [],
  ]);
  const tasks = await listTasksOfReports([...mine, ...(review?.pending ?? []), ...(review?.handled ?? [])].map((r) => r.id));
  const toDTO = (r: (typeof mine)[number]) => toReportDTO(r, tasks);

  return (
    <PageColumn>
      <Stack gap={6}>
        <TitleBar title={t("title")} description={t("description")} end={<NewReportButton />} />
        <UnsentSlack messages={unsent} />
        <ReportsPanel mine={mine.map(toDTO)} now={new Date().toISOString()}
          review={review ? { pending: review.pending.map(toDTO), handled: review.handled.map(toDTO), rules, timeZone: getTimeZone() } : undefined} />
      </Stack>
    </PageColumn>
  );
}
