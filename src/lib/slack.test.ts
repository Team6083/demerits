import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";

import { postToSlack, slackPayload } from "./slack";

const post = { channel: "C0000000001", title: "New task: <!channel> & more", lines: [["Tidy the <shelves>"], [{ bold: "Who: " }, { mention: "alex@example.test" }], [{ link: "Open", url: "https://demerits.example.test/tasks/1" }]] };

describe("slackPayload", () => {
  it("cannot notify a channel from what people typed", () => {
    const { text, blocks } = slackPayload(post);
    expect(text).toBe("New task: &lt;!channel&gt; &amp; more");
    // Rich text shows these as they are; nothing here is Slack's own text format.
    expect(JSON.stringify(blocks)).not.toContain("mrkdwn");
    expect(JSON.stringify(blocks)).toContain("New task: <!channel> & more");
  });

  it("replies in a thread only when it knows the message", () => {
    expect(slackPayload({ ...post, threadTs: "12.34" })).toMatchObject({ thread_ts: "12.34" });
    expect(slackPayload({ ...post, threadTs: null })).not.toHaveProperty("thread_ts");
  });
});

describe("postToSlack", () => {
  let server: Server | undefined;
  afterEach(() => { server?.close(); });

  const answering = async (status: number, body: string, headers: Record<string, string> = {}) => {
    server = createServer((_, res) => { res.writeHead(status, headers).end(body); });
    await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
    return { webhookUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/services/W1/very-private` };
  };

  it("returns which message it posted, when it is told", async () => {
    expect(await postToSlack(await answering(200, "ok", { "X-Slack-Message-Ts": "1767.0001" }), post)).toBe("1767.0001");
  });

  it("works with webhooks that do not tell", async () => {
    expect(await postToSlack(await answering(200, "ok"), post)).toBeNull();
  });

  it("says why it failed, never where it posted", async () => {
    await expect(postToSlack(await answering(404, "channel_not_found"), post)).rejects.toThrow("HTTP 404 channel_not_found");
    await expect(postToSlack(await answering(302, "", { Location: "http://127.0.0.1:1/very-private" }), post)).rejects.toThrow(/^unreachable$/);
    const gone = { webhookUrl: "http://127.0.0.1:1/services/W1/very-private" };
    await expect(postToSlack(gone, post)).rejects.toThrow(/^unreachable$/);
  });
});
