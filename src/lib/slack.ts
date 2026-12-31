// Posting to Slack through an incoming webhook, or overlooking-bot's relay, which works the same and can also reply in
// a thread and mention people by email. Whatever people typed goes into rich text elements, which Slack shows as they
// are: "<!channel>" in a title notifies nobody.

import type { SlackConfig } from "./config";

/** A piece of a line: plain text, bold text, a link or a person to mention. */
export type SlackPart = string | { bold: string } | { link: string; url: string } | { mention: string };

export type SlackContent = {
  title: string;
  lines: SlackPart[][];
};

export type SlackPost = SlackContent & {
  channel: string;
  /** The message to reply to. */
  threadTs?: string | null;
};

const TITLE_MAX = 150;
const TIMEOUT_MS = 5_000;

/** `&`, `<` and `>` are control characters in Slack's own text format, which the notification text uses. */
export function escapeSlack(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function element(part: SlackPart): object {
  if (typeof part === "string") return { type: "text", text: part };
  if ("bold" in part) return { type: "text", text: part.bold, style: { bold: true } };
  if ("link" in part) return { type: "link", url: part.url, text: part.link };
  return { type: "user", user_id: part.mention };
}

/** The request body for a message. */
export function slackPayload({ channel, threadTs, title, lines }: SlackPost) {
  const heading = title.length > TITLE_MAX ? `${title.slice(0, TITLE_MAX - 1)}…` : title;
  const sections = lines.map((line, i) => ({
    type: "rich_text_section",
    elements: [...line.map(element), ...(i < lines.length - 1 ? [{ type: "text", text: "\n" }] : [])],
  }));
  return {
    channel,
    ...(threadTs ? { thread_ts: threadTs } : {}),
    // Shown in notifications, and where blocks cannot be.
    text: escapeSlack(heading),
    unfurl_links: false,
    blocks: [{ type: "rich_text", elements: [{ type: "rich_text_section", elements: [element({ bold: `${heading}\n` })] }, ...sections] }],
  };
}

/** Why a message did not go out. Never holds the webhook's address, which is a secret. */
export class SlackError extends Error {}

/** Posts a message. Returns its ts when the webhook tells it (overlooking-bot's X-Slack-Message-Ts), or null. */
export async function postToSlack({ webhookUrl }: Pick<SlackConfig, "webhookUrl">, post: SlackPost): Promise<string | null> {
  let response: Response;
  try {
    response = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(slackPayload(post)),
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    // The original error can quote the address, so only its kind goes on.
    throw new SlackError((error as Error).name === "TimeoutError" ? "timeout" : "unreachable");
  }
  if (!response.ok) {
    // Slack's reasons are short codes such as "channel_not_found".
    const reason = (await response.text().catch(() => "")).trim();
    throw new SlackError(`HTTP ${response.status}${/^[a-z_]{1,40}$/.test(reason) ? ` ${reason}` : ""}`);
  }
  const ts = response.headers.get("x-slack-message-ts");
  return ts && /^\d+\.\d+$/.test(ts) ? ts : null;
}
