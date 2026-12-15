// Everything the record pages show. The team is small (tens of members, hundreds of records a season), so pages load
// whole lists and filter in the browser.

import { getTimeZone } from "../config";
import { summarize } from "../summary";
import { toChoiceDTO, toMemberDTO, toPenaltyDTO, toViolationDTO } from "./dto";
import { listChoices, listMembers, listPenalties, listViolations } from "./records";

export async function loadRecords(memberId?: string) {
  const where = memberId ? { memberId } : {};
  const [members, violations, penalties, choices] = await Promise.all([
    listMembers(),
    listViolations(where),
    listPenalties(memberId ? { OR: [{ memberId }, { supervisorId: memberId }] } : {}),
    listChoices(),
  ]);

  const memberDTOs = members.map(toMemberDTO);
  return {
    timeZone: getTimeZone(),
    members: memberDTOs,
    violations: violations.map(toViolationDTO),
    penalties: penalties.map(toPenaltyDTO),
    reasons: choices.violationReasons.map(toChoiceDTO),
    tasks: choices.penaltyTasks.map(toChoiceDTO),
    summary: summarize(memberDTOs, violations, penalties.filter((p) => !memberId || p.memberId === memberId)),
  };
}
