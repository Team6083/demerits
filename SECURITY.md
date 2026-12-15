# Security policy

## Reporting a vulnerability

Please report vulnerabilities privately through GitHub's
[private vulnerability reporting](https://github.com/Team6083/demerits/security/advisories/new) for this repository,
not in a public issue or pull request. Include what you found, how to reproduce it and what it lets someone do.

We will acknowledge the report within a week and keep you informed until it is fixed. Please give us a reasonable
time to release a fix before disclosing it.

## Supported versions

Only the latest release receives fixes.

## Data this app holds

The database holds members' names, their positions and groups, and records about them. Treat a database dump, a
backup and the original spreadsheet as personal data: keep them out of this repository, issues and logs, and use
made-up names in tests, screenshots and bug reports.

## How the app protects it

- Sign-in happens on the server only (authorization code flow with PKCE, state and nonce). Tokens stay in an
  encrypted, http-only session cookie and never reach page scripts.
- Access tokens are verified (signature with asymmetric algorithms only, issuer, expiry, `azp`) when signing in and
  after every refresh; a refreshed token must belong to the same person.
- Roles are evaluated on every request, and every server action checks the admin role itself rather than relying on
  the page that showed the button.
- Input is validated on the server: unknown fields, lengths, surrounding whitespace, ranges and references are
  rejected with field-level errors. Updates and deletes use version checks, so a stale page cannot overwrite a newer
  change.
- Every change is written to an audit log in the same transaction as the change.
- Pages are sent with a per-request nonce Content Security Policy, `X-Content-Type-Options: nosniff`,
  `Referrer-Policy`, `Permissions-Policy` and `frame-ancestors 'none'`, and ask search engines not to index them.
- The image runs as a non-root numeric user and can only write to its cache directory.
