# Demerits

Demerits keeps a club's violation and penalty records, one system for all its teams. A violation adds points to a member; a penalty (a task
such as cleaning the workshop) clears points once it is completed. The overview shows, for every member, the points
received, the points already scheduled or completed as penalties, and the points still outstanding.

- Everyone with a role in `ALLOWED_ROLES` can read every record, and report work that needs doing.
- People with a role in `OFFICER_ROLES` (captains, leads) and `ADMIN_ROLES` (mentors) add, change and delete
  records and members, review reports and publish tasks. Only admins change the rules: the lists of reasons and
  penalty tasks, seasons, reminder thresholds and the rules of tasks, and only they unlink sign-in accounts.
- Records belong to people, not teams: everyone follows the same rules, thresholds and seasons, and one numbering.
  Members carry the teams they are on (FRC 6083, FTC…) as labels for finding them; with `TEAM_SYNC_RULES` the labels
  and who is still on a team follow their Keycloak groups (see [docs/keycloak.md](docs/keycloak.md#6-teams-from-groups-optional)).
- Every change is recorded in an audit log (who, what, when, which fields changed from what to what), which admins
  and officers read on the Change log page.
- Points are counted per season. An admin starts a new season with a name and a start day; records dated from then
  on belong to it, so everyone starts again from zero. Earlier seasons stay readable through the season picker. The
  first season also takes every record dated before it, and without any season all records count together.
- Points are general or safety points. Admins mark which violation reasons add safety points; a violation takes its
  kind from the reason. A penalty clears one kind, and at most the points of that kind the member still has
  outstanding. Safety points are cleared by retaking the safety course (recorded as a penalty like any other).
- One violation can be recorded for several members at once (one record each), for example everyone absent from a
  meeting.
- Members see their own status. Admins put each member's email (in the team's sign-in system) on their record; the
  first sign-in with that verified email links the account to the member, as in the team's other apps, and from then
  on the account itself is matched. The overview and My points then show their outstanding points against the
  thresholds, penalties that are overdue or coming up, and records added in the last 7 days.
- Uncleared points are what a member still owes: a penalty only clears points once it is done.
- Outstanding points (violation points not yet covered by a scheduled or completed penalty) are colored by two
  thresholds an admin sets under Rules and reminders (by default yellow from 3 points, red from 5), and penalties show whether
  they are overdue or coming up. Admins see how many active members have no email yet and how many penalties are
  overdue or coming up.
- The overview lists members who owe points first and folds away the rest until asked for; admins schedule a penalty
  from a member's row, filled in with what they owe. Penalty lists put what needs doing first: overdue, then coming
  up, then completed.

### Tasks

Members clear general points by doing tasks:

1. Anyone reports work that needs doing, with a photo link and the day it is wanted by. Officers review it within 24
   hours, or the same day when it is wanted within two days; they see which reports are late.
2. An officer publishes it as one or more tasks (or publishes one without a report): what to do, when it counts as
   done, points per person, how many people, and when it is due. One point stands for 20 minutes of work, and one
   person clears at most 3 points per task.
3. The system works out how long the task can be claimed from when it is due: one hour when that is within 72 hours,
   otherwise 24 hours. Once published only the wording can change; anything else means cancelling and publishing again.
4. Members whose account is linked to them and who have outstanding general points claim it, one task at a time, and
   can withdraw until claims close. Everyone sees who claimed.
5. Then the system ranks the claims: most outstanding general points first, then the earliest claim. An officer
   confirms the result, and fills places left by assigning members directly, or takes fewer people. Each person gets a
   penalty dated when the task is due, for the task's points or what they have outstanding if that is less. It can only
   be changed from the task.
6. When the work is done, they hand in a link to the before and after photos. An officer checks it against the
   standard and confirms it, which clears the points, or sends it back with a reason, and with a new due time once the
   old one has passed. Handing in late is allowed and marked. Nobody decides about their own task.
7. When someone does not finish in time, an officer marks it, and their points are outstanding again. The first time in
   a season adds nothing; from the second on, each one adds a violation of 1 point dated when the task was due. The form
   to publish the task again opens, for as many people as did not finish. With a good reason the officer cancels that
   person's part instead, which does not count. Work handed in on time is never missed, also when it is checked later.
   A part marked by mistake can be undone, as long as the member has no other task on hand by then.

General points that have had no penalty for more than four weeks are for an officer to assign a task for directly:
those members are listed on the overview and come first when picking people. Penalties cover the oldest violations
first. The overview also shows officers what waits for them, and members their task and the ones they can claim.

With Slack set up, the app posts about new reports, tasks, who does them and how it went; see
[docs/configuration.md](docs/configuration.md#slack-messages).

The numbers above are the defaults; admins change them under Rules and reminders. A task keeps the numbers it was
published with.

The app replaces a shared spreadsheet; `scripts/import-xlsx.ts` imports that spreadsheet once.

## Tech stack

- [Next.js](https://nextjs.org) 16 (App Router, `standalone` output), React and TypeScript
- [Chakra UI](https://chakra-ui.com) v3 with [`@team6083/ui`](https://github.com/Team6083), and
  [next-intl](https://next-intl.dev) for English and Traditional Chinese (`messages/`)
- [Auth.js](https://authjs.dev) (`next-auth`) with Keycloak, server-side sign-in
- [Prisma](https://www.prisma.io) 6 with MongoDB (a replica set: Prisma needs transactions)
- [pino](https://getpino.io) JSON logs

## Local development

Requirements: Node.js matching `engines` in `package.json` (26), and MongoDB running as a replica set.

1. Install dependencies: `npm install`
2. Start MongoDB as a single-node replica set, for example:

   ```bash
   mongod --dbpath ./.mongo --replSet rs0 --bind_ip 127.0.0.1
   mongosh --eval 'rs.initiate()'
   ```

3. Create a `.env` file (git-ignored) with the settings in [docs/configuration.md](docs/configuration.md), at least:

   ```dotenv
   DATABASE_URL=mongodb://127.0.0.1:27017/demerits?replicaSet=rs0&directConnection=true
   AUTH_KEYCLOAK_ISSUER=https://sso.example.org/realms/team
   AUTH_KEYCLOAK_ID=demerits-web
   AUTH_KEYCLOAK_SECRET=...
   ADMIN_ROLES=...
   OFFICER_ROLES=...
   ALLOWED_ROLES=...
   TZ=Asia/Taipei
   ```

4. Create the Prisma client and the database indexes, then start the dev server:

   ```bash
   npx prisma generate
   npx prisma db push
   npm run dev
   ```

5. Open <http://localhost:3000>.

Checks, the same ones CI runs: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`,
`npm run build:jobs`.

`docker-compose.yaml` builds the production image and runs it with a local MongoDB replica set
(`docker compose up --build`); it reads the other settings from `.env`.

## Deployment

The image is published to `ghcr.io/team6083/demerits` (see [CONTRIBUTING.md](CONTRIBUTING.md#releases) for tags).
It listens on port 3000, runs as UID/GID 65532 and only writes to `.next/cache`.

- Health: `GET /api/healthz` (the process is up) and `GET /api/readyz` (the database answers; 503 while shutting
  down), on the main port.
- The process checks every setting at startup, prints all problems and exits with status 1 if any is wrong; on
  success it logs the effective settings with secrets masked.
- Keycloak setup: [docs/keycloak.md](docs/keycloak.md).

### One-off jobs

One-off jobs run from the same image as the app, with the same settings:

| Job | Command | When |
| --- | --- | --- |
| Prepare the database | `node dist/setup-db.cjs` | Once per database before first use, and for every release **before** the new version starts (with the new image): creates the indexes and fills in new fields, which the new version needs and the old one ignores. Run it **once more after the old version has stopped**, for the records it added in between. Safe to run again. |
| Import the spreadsheet | `node dist/import-xlsx.cjs <file.xlsx> [--dry-run] [--replace]` | Once, to move from the spreadsheet. |
| Sync teams from Keycloak | `node dist/sync-teams.cjs` | On a schedule (e.g. a nightly CronJob) when `TEAM_SYNC_RULES` is set, so people who stopped signing in follow their groups too. Needs `TEAM_SYNC_CLIENT_ID` / `TEAM_SYNC_CLIENT_SECRET`; see [docs/keycloak.md](docs/keycloak.md#scheduled-sync). |

For example, with Docker:

```bash
docker run --rm --env-file .env ghcr.io/team6083/demerits:latest node dist/setup-db.cjs
docker run --rm --env-file .env -v "$PWD/records.xlsx:/data/records.xlsx:ro" \
  ghcr.io/team6083/demerits:latest node dist/import-xlsx.cjs /data/records.xlsx --dry-run
```

From a checkout, the same jobs are `npm run setup:db`, `npm run import:xlsx -- <file.xlsx>` and `npm run sync:teams`.

### Importing the spreadsheet

The importer reads the workbook's sheets by position: 1 summary (members, with position/group), 2 violations,
3 penalties, 4 choices (violation reasons and penalty tasks). Dates are read as wall-clock times in `TZ`.

- `--dry-run` reads and checks everything and writes nothing. Run it first.
- Any problem (an unknown member, a missing date, points that are not whole numbers from 1 to 100) is reported with
  its sheet and row, and nothing is imported.
- It refuses to write into a database that already has records unless `--replace` is given, which first
  deletes members, records and choices (the audit log is kept).
- Everything is written in one transaction, recorded in the audit log as `import:<file name>`, and the record
  numbers continue from the highest imported number.

The spreadsheet holds members' names: keep it out of the repository (`*.xlsx` is git-ignored) and delete working
copies after the import.

## Deviations from the team's implementation standards

None known. Open an issue if you find one.

## License

[Apache-2.0](LICENSE)
