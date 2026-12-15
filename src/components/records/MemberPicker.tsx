"use client";

import { useTranslations } from "next-intl";
import { useId, useState } from "react";

import { Box, Button, Checkbox, HStack, Input, SimpleGrid, Stack, Text } from "@chakra-ui/react";

import type { MemberDTO } from "@/lib/data/dto";

/**
 * Picks one or more active members, grouped by team group, with a search box and a whole-group toggle. Each pick is
 * sent with the form as a `name` field, so `form.getAll(name)` lists them.
 *
 * Not inside a Chakra `Field`: a Field hands its one id to every control in it, which would tie all the checkboxes to
 * the same input.
 */
export default function MemberPicker(props: {
  name: string;
  label: string;
  members: MemberDTO[];
  selected: string[];
  onChange: (ids: string[]) => void;
  error?: string;
}) {
  const { name, label, members, selected, onChange, error } = props;
  const t = useTranslations("MemberPicker");
  const [query, setQuery] = useState("");
  const labelId = useId();
  const hintId = useId();

  const q = query.trim().toLowerCase();
  const visible = members.filter((m) => m.active && (!q || m.name.toLowerCase().includes(q)));
  const groups = new Map<string, MemberDTO[]>();
  for (const m of visible) {
    const key = m.group ?? "";
    groups.set(key, [...(groups.get(key) ?? []), m]);
  }

  const set = (ids: string[], on: boolean) => {
    const next = new Set(selected);
    for (const id of ids) {
      if (on) next.add(id);
      else next.delete(id);
    }
    // Keep the order of the member list, so records are numbered the way the list reads.
    onChange(members.filter((m) => next.has(m.id)).map((m) => m.id));
  };

  return (
    <Stack gap={1.5} w="full">
      <Text id={labelId} textStyle="sm" fontWeight="medium">
        {label}<Text as="span" color="fg.error" aria-hidden> *</Text>
      </Text>
      <HStack w="full" gap={2}>
        <Input size="sm" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("search")} aria-label={t("search")} />
        <Text textStyle="sm" color="fg.muted" whiteSpace="nowrap">{t("selected", { count: selected.length })}</Text>
        {selected.length > 0 && <Button size="xs" variant="ghost" onClick={() => onChange([])}>{t("clear")}</Button>}
      </HStack>
      <Box role="group" aria-labelledby={labelId} aria-describedby={hintId}
        w="full" maxH="18rem" overflowY="auto" borderWidth="1px" borderColor={error ? "border.error" : undefined} rounded="md" px={3} py={2}>
        {visible.length === 0 && <Text textStyle="sm" color="fg.muted">{t("noMatches")}</Text>}
        <Stack gap={3}>
          {[...groups.entries()].map(([group, list]) => {
            const ids = list.map((m) => m.id);
            const all = ids.every((id) => selected.includes(id));
            return (
              <Stack key={group} gap={1}>
                <HStack justify="space-between">
                  <Text textStyle="sm" fontWeight="semibold">{group || t("noGroup")}</Text>
                  <Button size="2xs" variant="ghost" onClick={() => set(ids, !all)}>{all ? t("clearGroup") : t("wholeGroup")}</Button>
                </HStack>
                <SimpleGrid columns={{ base: 2, sm: 3 }} gap={1}>
                  {list.map((m) => (
                    <Checkbox.Root key={m.id} size="sm" checked={selected.includes(m.id)} onCheckedChange={(e) => set([m.id], !!e.checked)}>
                      <Checkbox.HiddenInput aria-label={m.name} />
                      <Checkbox.Control />
                      <Checkbox.Label>{m.name}</Checkbox.Label>
                    </Checkbox.Root>
                  ))}
                </SimpleGrid>
              </Stack>
            );
          })}
        </Stack>
      </Box>
      {selected.map((id) => <input key={id} type="hidden" name={name} value={id} />)}
      <Text id={hintId} textStyle="xs" color={error ? "fg.error" : "fg.muted"}>{error ?? t("help")}</Text>
    </Stack>
  );
}
