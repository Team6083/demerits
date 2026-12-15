import { describe, expect, it } from "vitest";

import en from "../../messages/en.json";
import zhTW from "../../messages/zh-TW.json";

function keys(value: unknown, prefix = ""): string[] {
  if (!value || typeof value !== "object") return [prefix];
  return Object.entries(value).flatMap(([key, child]) => keys(child, prefix ? `${prefix}.${key}` : key));
}

describe("messages", () => {
  it("has the same keys in every language", () => {
    expect(keys(zhTW).sort()).toEqual(keys(en).sort());
  });
});
