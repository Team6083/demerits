"use client";

import type { ReactNode } from "react";

import { Checkbox, Field, Input, NativeSelect, Textarea } from "@chakra-ui/react";

type Base = { name: string; label: ReactNode; error?: string; required?: boolean; helper?: ReactNode };

function Wrap({ label, error, required, helper, children }: Omit<Base, "name"> & { children: ReactNode }) {
  return (
    <Field.Root required={required} invalid={!!error}>
      <Field.Label>{label}{required && <Field.RequiredIndicator />}</Field.Label>
      {children}
      {helper && !error && <Field.HelperText>{helper}</Field.HelperText>}
      <Field.ErrorText>{error}</Field.ErrorText>
    </Field.Root>
  );
}

export function TextField(props: Base & {
  defaultValue?: string | null;
  type?: string;
  maxLength?: number;
  inputMode?: "numeric" | "url";
  onChange?: (value: string) => void;
}) {
  const { name, defaultValue, type = "text", maxLength, inputMode, onChange, ...rest } = props;
  return (
    <Wrap {...rest}>
      <Input name={name} type={type} defaultValue={defaultValue ?? ""} maxLength={maxLength} inputMode={inputMode}
        onChange={(e) => onChange?.(e.target.value)} />
    </Wrap>
  );
}

export function NoteField(props: Base & { defaultValue?: string | null }) {
  const { name, defaultValue, ...rest } = props;
  return (
    <Wrap {...rest}>
      <Textarea name={name} defaultValue={defaultValue ?? ""} rows={2} maxLength={500} autoresize />
    </Wrap>
  );
}

export function SelectField(props: Base & {
  defaultValue?: string | null;
  placeholder?: string;
  options: { value: string; label: string }[];
  onChange?: (value: string) => void;
}) {
  const { name, defaultValue, placeholder, options, onChange, ...rest } = props;
  return (
    <Wrap {...rest}>
      <NativeSelect.Root>
        <NativeSelect.Field name={name} defaultValue={defaultValue ?? ""} onChange={(e) => onChange?.(e.target.value)}>
          {placeholder !== undefined && <option value="">{placeholder}</option>}
          {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </NativeSelect.Field>
        <NativeSelect.Indicator />
      </NativeSelect.Root>
    </Wrap>
  );
}

export function CheckboxField(props: { name: string; label: ReactNode; defaultChecked?: boolean }) {
  return (
    <Checkbox.Root name={props.name} defaultChecked={props.defaultChecked} value="true">
      <Checkbox.HiddenInput />
      <Checkbox.Control />
      <Checkbox.Label>{props.label}</Checkbox.Label>
    </Checkbox.Root>
  );
}

/** Form text as the action expects it: an empty box is "not set". */
export function formText(form: FormData, name: string): string | undefined {
  const value = form.get(name);
  return typeof value === "string" && value !== "" ? value : undefined;
}
