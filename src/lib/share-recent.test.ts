import { describe, expect, it, vi } from "vitest";

import { shareRecent } from "./share-recent";

describe("shareRecent", () => {
  it("runs once per key within the window and shares the result", async () => {
    let time = 0;
    const share = shareRecent<string>(60_000, () => time);
    const run = vi.fn(async () => "new tokens");

    const first = share("a", run);
    time = 59_999;
    const second = share("a", run);

    expect(run).toHaveBeenCalledTimes(1);
    await expect(first).resolves.toBe("new tokens");
    await expect(second).resolves.toBe("new tokens");
  });

  it("runs again for another key or after the window", async () => {
    let time = 0;
    const share = shareRecent<number>(1_000, () => time);
    let calls = 0;
    const run = async () => ++calls;

    await share("a", run);
    await share("b", run);
    time = 1_000;
    await expect(share("a", run)).resolves.toBe(3);
  });

  it("forgets a failed run so the next call tries again", async () => {
    const share = shareRecent<string>(60_000, () => 0);
    const failing = share("a", async () => { throw new Error("unreachable"); });
    await expect(failing).rejects.toThrow("unreachable");

    await expect(share("a", async () => "ok")).resolves.toBe("ok");
  });
});
