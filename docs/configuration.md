# Configuration

All settings are environment variables read at runtime, so one image serves every environment. Names follow the
frameworks' own first (Auth.js `AUTH_*`, Prisma `DATABASE_URL`, Node `TZ`, Next.js `PORT`).

At startup the process checks every setting, prints every problem at once and exits with status 1 if any is wrong.
When they are valid it logs one `config:` line with the effective values, passwords and secrets masked, and warns
about settings that start but probably do not do what you want.

## Settings

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `DATABASE_URL` | Yes | | MongoDB connection string (`mongodb://` or `mongodb+srv://`). The server must be a replica set. |
| `AUTH_KEYCLOAK_ISSUER` | Yes | | Keycloak realm URL, e.g. `https://sso.example.org/realms/team`. Must be https (plain http only for `localhost`). |
| `AUTH_KEYCLOAK_ID` | Yes | | Client ID, `demerits-web` (see [keycloak.md](keycloak.md)). Access tokens must carry it as `azp`. |
| `AUTH_KEYCLOAK_SECRET` | Yes | | Client secret. Secret. |
| `AUTH_SECRET` | In production | | Encrypts the session cookie. Secret; generate with `openssl rand -base64 33`. Changing it signs everyone out. |
| `AUTH_URL` | No | from the request | The https address people open, e.g. `https://demerits.example.org`. Set it when the proxy in front does not pass the original host. |
| `AUTH_TRUST_HOST` | No | | Auth.js setting: `true` to trust the `Host` / `X-Forwarded-*` headers, usually needed behind a reverse proxy when `AUTH_URL` is not set. |
| `ADMIN_ROLES` | No (warned) | | Comma-separated roles that may change everything (the mentors). Realm roles as-is (`mentor`), client roles as `<client>:<role>`. Unset: nobody can change the rules. |
| `OFFICER_ROLES` | No | | Comma-separated roles of the team officers (captains, leads), who change records and members but not the rules (choices, seasons, reminder settings) or account links. Unset: no officers. |
| `ALLOWED_ROLES` | No (warned) | | Comma-separated roles that may read. Admins and officers are always allowed. Unset: everyone who can sign in to the realm can read every record, which is rarely right for member data. |
| `TEAM_SYNC_RULES` | No | | Comma-separated `<group or role>=<team>` rules that set members' teams and whether they are on one from Keycloak, e.g. `/teams/*=$1`. Unset: teams are kept by hand. See [keycloak.md](keycloak.md#6-teams-from-groups-optional). |
| `OIDC_GROUPS_CLAIM` | No | `groups` | Access token claim (a dot path) that lists the person's groups, for rules that match groups. |
| `AUTH_KEYCLOAK_ALGORITHMS` | No | `RS256` | Comma-separated access token signature algorithms to accept. Asymmetric only (`RS*`, `PS*`, `ES*`, `EdDSA`). |
| `SLACK_WEBHOOK_URL` | For Slack | | Webhook that posts about reports and tasks (see [Slack messages](#slack-messages)). Secret: whoever has the address can post. |
| `SLACK_REPORTS_CHANNEL_ID` | For Slack | | ID of the channel for new reports, e.g. `C0123456789`. |
| `SLACK_CLAIMS_CHANNEL_ID` | For Slack | | ID of the channel tasks are announced in. |
| `SLACK_ASSIGNMENTS_CHANNEL_ID` | For Slack | | ID of the channel for who does a task, and its result. |
| `PUBLIC_BASE_URL` | For Slack | | The https address people open, for the links in messages. |
| `SLACK_LOCALE` | No | `en` | Language of the messages: `en` or `zh-TW`. |
| `ORG_NAME` | No | | Organisation name shown next to the app name and in the footer. |
| `TZ` | No | the system's | IANA time zone in which dates are shown, entered and imported, e.g. `Asia/Taipei`. Set it: container images default to UTC. |
| `LOG_LEVEL` | No | `info` | `debug`, `info`, `warn` or `error`. |
| `CSP_REPORT_ONLY` | No | `false` | `true` sends the Content Security Policy as report-only, for diagnosing a blocked resource. |
| `PORT` | No | `3000` | Port the server listens on (health endpoints included). |

Roles are re-read from the access token on every request and the token is refreshed shortly before it expires, so a
role removed in Keycloak takes effect within one access token lifetime.

The scheduled team sync job (`node dist/sync-teams.cjs`) also reads:

| Variable | Required | Description |
| --- | --- | --- |
| `TEAM_SYNC_CLIENT_ID` | For the job | Client with a service account that may view users (see [keycloak.md](keycloak.md#scheduled-sync)). |
| `TEAM_SYNC_CLIENT_SECRET` | For the job | Its secret. Secret. |

## Slack messages

The app posts when someone reports work, a task is published, its people are confirmed, work is done or sent back, and
a task is cancelled. Set all five settings marked "For Slack", or none: with none the app starts normally and logs
that Slack messages are off; with only some it does not start.

1. Create one webhook that may post to all three channels. This app sends the channel with every message, so it needs
   [overlooking-bot](https://github.com/Team6083/overlooking-bot)'s webhook relay: Slack's own webhooks only post to
   the channel they were made for. A workspace owner creates the webhook in the bot's App Home.
2. Invite the bot to each channel; private ones do not work without it.
3. Copy the channel IDs from each channel's details on Slack.

Messages mention people by the email on their member record, which the relay looks up on Slack. Results are posted in
the thread of the message they belong to when the relay returns its `X-Slack-Message-Ts` header; without it they are
ordinary messages in the channel that name the task.

A change is saved first and its message sent after. When that fails nothing is lost: officers see "Not on Slack yet"
on the task or the reports page, and send it again there.

## Build arguments

Set by CI when building the image; not settings.

| Argument | Description |
| --- | --- |
| `NEXT_PUBLIC_VERSION` | Release tag, e.g. `v1.2.0`. Shown in the footer and the `X-App-Version` header. |
| `NEXT_PUBLIC_COMMIT_SHA` | Commit the image was built from. Shown in the footer and the `X-App-Commit` header; pages opened before a new version was deployed disable their save buttons until reloaded. |
| `NEXT_PUBLIC_BUILD_DATE` | Build time; defaults to the time of the build. |

## Logs

JSON lines on stdout (pino), one object per line with `time`, `level`, `app` and `msg`. Requests carry an
`X-Request-ID` header (taken from the proxy when present, otherwise generated) that is returned in the response.
Refused actions (missing role, invalid input, version conflicts) are logged at `info` or `warn`; unexpected errors
at `error`. Record contents, tokens and the Slack webhook
address are never logged.
