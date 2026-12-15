// Turns audit entries into what the audit page shows: which record each one is about, by the number or name people
// know it by, even when the record has since been deleted.

import type { AuditEntry } from "@/generated/prisma";
import prisma from "../prisma";
import type { AuditChange, AuditDTO } from "./dto";

function changesOf(entry: AuditEntry): AuditChange[] {
  return Array.isArray(entry.changes) ? (entry.changes as AuditChange[]) : [];
}

/** A field's value as the entry recorded it: the new value, or the old one for a deletion. */
function recorded(changes: AuditChange[], field: string): unknown {
  const change = changes.find((c) => c.field === field);
  return change ? (change.to ?? change.from) : undefined;
}

export async function toAuditDTOs(entries: AuditEntry[]): Promise<AuditDTO[]> {
  const idsOf = (type: string) => [...new Set(entries.filter((e) => e.objectType === type).map((e) => e.objectId))];
  const [violations, penalties, members, seasons] = await Promise.all([
    prisma.violation.findMany({ where: { id: { in: idsOf("violation") } }, select: { id: true, number: true } }),
    prisma.penalty.findMany({ where: { id: { in: idsOf("penalty") } }, select: { id: true, number: true } }),
    prisma.member.findMany({ where: { id: { in: idsOf("member") } }, select: { id: true, name: true } }),
    prisma.season.findMany({ where: { id: { in: idsOf("season") } }, select: { id: true, name: true } }),
  ]);
  const numbers = new Map([...violations, ...penalties].map((r) => [r.id, r.number]));
  const names = new Map([...members, ...seasons].map((r) => [r.id, r.name]));
  // Choices are deleted outright and never renamed, so their label in the entry is all there is.

  return entries.map((entry) => {
    const changes = changesOf(entry);
    const number = numbers.get(entry.objectId) ?? recorded(changes, "number");
    const name = names.get(entry.objectId) ?? recorded(changes, entry.objectType === "choice" ? "label" : "name");
    const exists = numbers.has(entry.objectId) || names.has(entry.objectId);
    return {
      id: entry.id,
      at: entry.at.toISOString(),
      actor: entry.actor,
      action: entry.action,
      objectType: entry.objectType,
      objectId: entry.objectId,
      changes,
      subject: {
        ...(typeof number === "number" ? { number } : {}),
        ...(typeof name === "string" ? { name } : {}),
        gone: entry.objectType !== "choice" && !exists,
      },
    };
  });
}
