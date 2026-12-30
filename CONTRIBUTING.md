# Contributing

Thanks for helping. Set up a local copy as described in the [README](README.md#local-development).

## Before opening a pull request

Run the same checks as CI:

```bash
npm run lint
npm run typecheck
npm test
npm run build
npm run build:jobs
```

- Keep pull requests to one change, and describe what changes for people using the app.
- Add or update tests for logic outside React components (`src/lib`, `scripts`); they run with Vitest.
- Tests that need MongoDB (`*.db.test.ts`: transactions, two requests at once) are skipped unless `TEST_DATABASE_URL`
  points at a replica set. Run them after changing `src/lib/data`; they delete everything in that database (and in
  the ones named after it, one per test worker), so its name must end in `_test`: `TEST_DATABASE_URL="mongodb://127.0.0.1:27017/demerits_test?replicaSet=rs0&directConnection=true" npm test`
- Text people see goes in both `messages/en.json` and `messages/zh-TW.json`; a test checks that the two have the
  same keys.
- A new setting goes through `src/lib/config.ts` (checked at startup) and is documented in
  [docs/configuration.md](docs/configuration.md).
- A change to the indexes in `prisma/schema.prisma` also goes in `scripts/db-indexes.ts` (a test compares them). A new
  required field on existing documents is filled in by `scripts/setup-db.ts`: Prisma cannot read documents without
  it. Release notes then say to run `node dist/setup-db.cjs` before the new version starts.
- Never commit real names or records: use made-up names in tests, fixtures and screenshots. Keep organisation
  names, domains and server addresses out of the code; they are settings.
- Repository text (code, comments, docs, commit messages) is in English.

## Server actions

Every action that changes data:

1. checks the admin role itself (`adminAction` in `src/app/actions.ts`),
2. validates its input on the server (`src/lib/validation.ts`), returning field errors with the codes `required`,
   `invalid`, `too_long`, `too_many`, `surrounding_whitespace`, `duplicate`, `not_found`, `unknown_field` or
   `out_of_range`,
3. sends the record's `version` and fails with `version_conflict` if someone changed it meanwhile,
4. writes the change and its audit entry in one transaction (`src/lib/data/records.ts`).

Deleting something other records still use fails with `blocked_by_dependency` and says what blocks it.

Created and deleted violations and penalties also record their `number` in the audit entry, so the change log can
name them after they are gone.

## Releases

Images are published to `ghcr.io/team6083/demerits`:

| Event | Tags |
| --- | --- |
| Push to `main` | `main`, `sha-<7 characters>` |
| Release tag `vX.Y.Z` | `X.Y.Z`, `X.Y`, `latest` |
| Release tag `vX.Y.Z-rc.N` | `X.Y.Z-rc.N` |

To release, create a GitHub Release with a new tag in strict semver (`v1.2.0`; no leading zeros or build
metadata). Its notes list what changed for people using the app and any job to run (for example
`node dist/setup-db.cjs`).

Image signing with cosign is off unless the repository variable `ENABLE_SIGNING` is `true`. Signatures go to the
public Rekor transparency log, so keep it off while the repository is private.
