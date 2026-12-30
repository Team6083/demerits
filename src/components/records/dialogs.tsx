"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { SimpleGrid } from "@chakra-ui/react";

import {
  createMemberAction, createPenaltyAction, createViolationsAction, updateMemberAction, updatePenaltyAction, updateViolationAction,
} from "@/app/actions";
import { CheckboxField, formText, NoteField, SelectField, TextField } from "@/components/common/fields";
import FormDialog from "@/components/common/FormDialog";
import { POINT_CATEGORIES, type PointCategory, toPointCategory } from "@/lib/categories";
import type { ChoiceDTO, MemberDTO, PenaltyDTO, ViolationDTO } from "@/lib/data/dto";
import { toLocalDate, toLocalDateTime } from "@/lib/zoned-time";
import MemberPicker from "./MemberPicker";

type Open = { open: boolean; onOpenChange: (open: boolean) => void };

/** Active members, plus the one already on the record even if they have since left. */
function memberOptions(members: MemberDTO[], keepId?: string | null) {
  return members
    .filter((m) => m.active || m.id === keepId)
    .map((m) => ({ value: m.id, label: m.group ? `${m.name}（${m.group}）` : m.name }));
}

/** Picker values, plus the one already on the record even if it was since removed from the list. */
function choiceOptions(choices: ChoiceDTO[], keep?: string) {
  const labels = choices.map((c) => c.label);
  if (keep && !labels.includes(keep)) labels.unshift(keep);
  return labels.map((label) => ({ value: label, label }));
}

function useCategoryOptions() {
  const t = useTranslations("Categories");
  return POINT_CATEGORIES.map((value) => ({ value, label: t(value) }));
}

/** Points still outstanding by category, for the members whose points the page knows. */
export type Owed = Record<string, Record<PointCategory, number>>;

export function ViolationDialog(props: Open & {
  violation?: ViolationDTO;
  members: MemberDTO[];
  reasons: ChoiceDTO[];
  timeZone: string;
  defaultMemberId?: string;
}) {
  const { violation, members, reasons, timeZone, defaultMemberId, ...open } = props;
  const t = useTranslations("Violations");
  const tc = useTranslations("Common");
  // Adding: one or more members at once. Editing: the record's one member.
  const [memberIds, setMemberIds] = useState<string[]>(defaultMemberId ? [defaultMemberId] : []);
  // Follows the reason picked; it can still be changed for this record.
  const [category, setCategory] = useState<PointCategory>(violation?.category ?? "general");
  const categories = useCategoryOptions();

  const submit = (form: FormData) => {
    const shared = {
      occurredAt: formText(form, "occurredAt"),
      reason: formText(form, "reason"),
      points: formText(form, "points"),
      category: formText(form, "category"),
      note: formText(form, "note"),
    };
    return violation
      ? updateViolationAction(violation.id, violation.version, { ...shared, memberId: formText(form, "memberId") })
      : createViolationsAction({ ...shared, memberIds: form.getAll("memberIds") });
  };

  return (
    <FormDialog
      {...open}
      size={violation ? "md" : "lg"}
      title={violation ? t("editTitle", { number: violation.number }) : t("addTitle")}
      submitLabel={violation ? tc("save") : memberIds.length > 1 ? t("addMany", { count: memberIds.length }) : tc("add")}
      onSubmit={submit}
      renderBody={(fieldError) => <>
        <SimpleGrid columns={{ base: 1, sm: 2 }} gap={4}>
          <TextField name="occurredAt" type="datetime-local" required label={t("fields.occurredAt")} error={fieldError("occurredAt")}
            defaultValue={toLocalDateTime(violation ? new Date(violation.occurredAt) : new Date(), timeZone)} />
          <TextField name="points" type="number" inputMode="numeric" required label={t("fields.points")} error={fieldError("points")}
            defaultValue={String(violation?.points ?? 1)} />
        </SimpleGrid>
        {violation
          ? <SelectField name="memberId" required label={t("fields.member")} error={fieldError("memberId")} placeholder={tc("choose")}
            options={memberOptions(members, violation.memberId)} defaultValue={violation.memberId} />
          : <MemberPicker name="memberIds" label={t("fields.members")} members={members} selected={memberIds} onChange={setMemberIds}
            error={fieldError("memberIds")} />}
        <SelectField name="reason" required label={t("fields.reason")} error={fieldError("reason")} placeholder={tc("choose")}
          options={choiceOptions(reasons, violation?.reason)} defaultValue={violation?.reason}
          onChange={(label) => setCategory(reasons.find((r) => r.label === label)?.category ?? "general")} />
        <SelectField key={category} name="category" required label={t("fields.category")} error={fieldError("category")}
          options={categories} defaultValue={category} helper={t("categoryHelp")} />
        <NoteField name="note" label={tc("note")} error={fieldError("note")} defaultValue={violation?.note} />
      </>}
    />
  );
}

export function PenaltyDialog(props: Open & {
  penalty?: PenaltyDTO;
  members: MemberDTO[];
  tasks: ChoiceDTO[];
  timeZone: string;
  defaultMemberId?: string;
  /** Fills in the points when adding: everything the member still owes in the chosen category. */
  owed?: Owed;
}) {
  const { penalty, members, tasks, timeZone, defaultMemberId, owed = {}, ...open } = props;
  const t = useTranslations("Penalties");
  const tc = useTranslations("Common");
  const categories = useCategoryOptions();
  const [memberId, setMemberId] = useState(penalty?.memberId ?? defaultMemberId ?? "");
  const [category, setCategory] = useState<PointCategory>(() => {
    const points = defaultMemberId ? owed[defaultMemberId] : undefined;
    return penalty?.category ?? (points && points.general <= 0 && points.safety > 0 ? "safety" : "general");
  });
  const outstanding = penalty ? undefined : owed[memberId]?.[category];

  const submit = (form: FormData) => {
    const input = {
      scheduledOn: formText(form, "scheduledOn"),
      memberId: formText(form, "memberId"),
      supervisorId: formText(form, "supervisorId"),
      task: formText(form, "task"),
      points: formText(form, "points"),
      category: formText(form, "category"),
      completed: form.get("completed") === "true",
      note: formText(form, "note"),
    };
    return penalty ? updatePenaltyAction(penalty.id, penalty.version, input) : createPenaltyAction(input);
  };

  return (
    <FormDialog
      {...open}
      title={penalty ? t("editTitle", { number: penalty.number }) : t("addTitle")}
      submitLabel={penalty ? tc("save") : tc("add")}
      onSubmit={submit}
      renderBody={(fieldError) => <>
        <SimpleGrid columns={{ base: 1, sm: 2 }} gap={4}>
          <TextField name="scheduledOn" type="date" required label={t("fields.scheduledOn")} error={fieldError("scheduledOn")}
            defaultValue={toLocalDate(penalty ? new Date(penalty.scheduledOn) : new Date(), timeZone)} />
          {/* A new key fills in the points again for the member and category now chosen. */}
          <TextField key={`${memberId}:${category}`} name="points" type="number" inputMode="numeric" required label={t("fields.points")}
            error={fieldError("points")} defaultValue={String(penalty?.points ?? Math.max(outstanding ?? 1, 1))}
            helper={outstanding === undefined ? t("pointsHelp") : t("pointsOwed", { points: Math.max(outstanding, 0) })} />
        </SimpleGrid>
        <SelectField name="memberId" required label={t("fields.member")} error={fieldError("memberId")} placeholder={tc("choose")}
          options={memberOptions(members, penalty?.memberId)} defaultValue={memberId} onChange={setMemberId} />
        <SelectField name="category" required label={t("fields.category")} error={fieldError("category")} options={categories}
          defaultValue={category} onChange={(value) => setCategory(toPointCategory(value))}
          helper={category === "safety" ? t("safetyHelp") : undefined} />
        <SelectField name="task" required label={t("fields.task")} error={fieldError("task")} placeholder={tc("choose")}
          options={choiceOptions(tasks, penalty?.task)} defaultValue={penalty?.task} />
        <SelectField name="supervisorId" label={t("fields.supervisor")} error={fieldError("supervisorId")} placeholder={tc("none")}
          options={memberOptions(members, penalty?.supervisorId)} defaultValue={penalty?.supervisorId} />
        <NoteField name="note" label={tc("note")} error={fieldError("note")} defaultValue={penalty?.note} />
        <CheckboxField name="completed" label={t("fields.completed")} defaultChecked={penalty?.completed} />
      </>}
    />
  );
}

/** `email` is the member's sign-in email, which only admins see, so it is not part of MemberDTO. */
export function MemberDialog(props: Open & { member?: MemberDTO; email?: string | null }) {
  const { member, email, ...open } = props;
  const t = useTranslations("Members");
  const tc = useTranslations("Common");

  const submit = (form: FormData) => {
    const input = {
      name: formText(form, "name"),
      position: formText(form, "position"),
      group: formText(form, "group"),
      teams: formText(form, "teams"),
      note: formText(form, "note"),
      active: form.get("active") === "true",
      email: formText(form, "email"),
    };
    return member ? updateMemberAction(member.id, member.version, input) : createMemberAction(input);
  };

  return (
    <FormDialog
      {...open}
      title={member ? t("editTitle", { name: member.name }) : t("addTitle")}
      submitLabel={member ? tc("save") : tc("add")}
      onSubmit={submit}
      renderBody={(fieldError) => <>
        <TextField name="name" required label={t("fields.name")} error={fieldError("name")} defaultValue={member?.name} maxLength={50} />
        <SimpleGrid columns={{ base: 1, sm: 2 }} gap={4}>
          <TextField name="group" label={t("fields.group")} error={fieldError("group")} defaultValue={member?.group} maxLength={50}
            helper={t("groupHelp")} />
          <TextField name="position" label={t("fields.position")} error={fieldError("position")} defaultValue={member?.position} maxLength={50}
            helper={t("positionHelp")} />
        </SimpleGrid>
        <TextField name="teams" label={t("fields.teams")} error={fieldError("teams")} defaultValue={member?.teams.join(", ")} maxLength={300}
          helper={t(member?.synced ? "teamsSyncedHelp" : "teamsHelp")} />
        <TextField name="email" type="email" label={t("fields.email")} error={fieldError("email")} defaultValue={email} maxLength={254}
          helper={t("emailHelp")} />
        <NoteField name="note" label={tc("note")} error={fieldError("note")} defaultValue={member?.note} />
        <CheckboxField name="active" label={t("fields.active")} defaultChecked={member?.active ?? true} />
      </>}
    />
  );
}
