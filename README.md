# Demerits

Demerits keeps a team's violation and penalty records. A violation adds points to a member; a penalty (a task
such as cleaning the workshop) clears points once it is completed. The overview shows, for every member, the points
received, the points already scheduled or completed as penalties, and the points still outstanding.

- Records belong to teams. Teams form a tree, the whole club at the root and its teams below it, and a member can be
  in several teams, with a position and group in each. A record follows the rules of its team: the team's own
  violation reasons and penalty tasks plus those of the teams above it, and the team's own reminder thresholds,
  seasons and record numbers. A team picker switches between teams; picking a team with teams below it (the club)
  shows all of them together, each member counted by their own team's rules, to read only.
- People can join teams from Keycloak: `TEAM_SYNC_RULES` maps Keycloak groups or roles to teams, and at every sign-in
  and token refresh each person's places in teams follow them. Places an admin added by hand are kept; see
  [docs/keycloak.md](docs/keycloak.md#6-teams-from-groups-optional).
- Everyone with a role in `ALLOWED_ROLES` can read every record.
- Only people with a role in `ADMIN_ROLES` can add, change or delete records, members and the lists of reasons and
  penalty tasks.
- Every change is recorded in an audit log (who, what, when, which fields changed from what to what), which admins
  read on the Change log page.
- Points are counted per season. An admin starts a new season with a name and a start day; records dated from then
  on belong to it, so everyone starts again from zero. Earlier seasons stay readable through the season picker. The
  first season also takes every record dated before it, and without any season all records count together.
- One violation can be recorded for several members at once (one record each), for example everyone absent from a
  meeting.
- Members see their own status. Admins put each member's email (in the team's sign-in system) on their record; the
  first sign-in with that verified email links the account to the member, as in the team's other apps, and from then
  on the account itself is matched. The overview and My points then show their outstanding points against the
  thresholds, penalties that are overdue or coming up, and records added in the last 7 days.
- Outstanding points (violation points not yet covered by a scheduled or completed penalty) are colored by two
  thresholds an admin sets under Reminders (by default yellow from 3 points, red from 5), and penalties show whether
  they are overdue or coming up. Admins see how many active members have no email yet and how many penalties are
  overdue or coming up.
- The overview lists members who owe points first and folds away the rest until asked for; admins schedule a penalty
  from a member's row, filled in with what they owe. Penalty lists put what needs doing first: overdue, then coming
  up, then completed.

It replaces a shared spreadsheet; `scripts/import-xlsx.ts` imports that spreadsheet once.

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
| Prepare the database | `node dist/setup-db.cjs` | Once per database before first use, and after every release: it creates the indexes and fills in fields added since. Safe to run again. |
| Import the spreadsheet | `node dist/import-xlsx.cjs <file.xlsx> --team <name> [--dry-run] [--replace]` | Once per team, to move from its spreadsheet. |

For example, with Docker:

```bash
docker run --rm --env-file .env ghcr.io/team6083/demerits:latest node dist/setup-db.cjs
docker run --rm --env-file .env -v "$PWD/records.xlsx:/data/records.xlsx:ro" \
  ghcr.io/team6083/demerits:latest node dist/import-xlsx.cjs /data/records.xlsx --team "FRC 6083" --dry-run
```

From a checkout, the same jobs are `npm run setup:db` and `npm run import:xlsx -- <file.xlsx> --team <name>`.

### Importing the spreadsheet

The importer reads the workbook's sheets by position: 1 summary (members, with position/group), 2 violations,
3 penalties, 4 choices (violation reasons and penalty tasks). Dates are read as wall-clock times in `TZ`.

- `--team <name>` is the team the records belong to; a team by that name is made (at the top of the tree) if there
  is none. Members are added to the team as new people, even when someone of the same name is in another team.
- `--dry-run` reads and checks everything and writes nothing. Run it first.
- Any problem (an unknown member, a missing date, points that are not whole numbers from 1 to 100) is reported with
  its sheet and row, and nothing is imported.
- It refuses to write into a team that already has members or records unless `--replace` is given, which first
  deletes the team's members, records and choices, and people left in no team (the audit log is kept).
- Everything is written in one transaction, recorded in the audit log as `import:<file name>`, and the team's
  record numbers continue from the highest imported number.

The spreadsheet holds members' names: keep it out of the repository (`*.xlsx` is git-ignored) and delete working
copies after the import.

## Deviations from the team's implementation standards

None known. Open an issue if you find one.

## License

[Apache-2.0](LICENSE)
