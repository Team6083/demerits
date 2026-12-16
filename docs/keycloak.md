# Keycloak setup

Demerits signs people in on the server (Auth.js, authorization code flow with PKCE) and reads their roles from the
access token. One confidential client is needed. In the steps below, replace `https://demerits.example.org` with
the address people open.

## 1. Client

Create an OpenID Connect client in the realm:

| Setting | Value |
| --- | --- |
| Client ID | `demerits-web` (goes in `AUTH_KEYCLOAK_ID`) |
| Client authentication | On (confidential); copy the secret from the Credentials tab into `AUTH_KEYCLOAK_SECRET` |
| Authentication flow | Standard flow only. Turn off direct access grants, implicit flow, service accounts and device grant. |
| PKCE method (Advanced) | `S256` |
| Root URL / Home URL | `https://demerits.example.org` |
| Valid redirect URIs | `https://demerits.example.org/api/auth/callback/keycloak` |
| Web origins | `+` |
| Front channel logout | Off |

`AUTH_KEYCLOAK_ISSUER` is the realm URL, `https://<keycloak>/realms/<realm>`.

## 2. Mappers

The app checks that every access token was issued to this client (`azp` equals `demerits-web`) and reads roles from
`realm_access.roles` and `resource_access.<client>.roles`. The default client scopes `roles`, `profile` and `email`
provide all of that; keep them assigned as default scopes. No custom mapper is needed, unless members' teams come
from their groups: then add the Group Membership mapper in [section 6](#6-teams-from-groups-optional).

The `email` claim is recorded as the actor in the audit log (the user ID when there is none), and the name and
email are shown in the account menu. A verified email (`email_verified` in the ID token) also links the account to
the member whose record has that email, at its first sign-in; an unverified one links nothing. The link is kept by
the account's `sub`, so changing the email in Keycloak later keeps it.

## 3. Roles

Decide which roles may read and which may change records, and set them:

- `ALLOWED_ROLES`: who may read, for example a realm role every current team member has. Leave it unset only if
  everyone in the realm may read every record.
- `OFFICER_ROLES`: the team officers (captains, leads), who add, change and delete records and members.
- `ADMIN_ROLES`: the mentors, who can also change the rules (reasons, penalty tasks, seasons, reminder thresholds)
  and unlink accounts. Admins and officers can always read.

Realm roles are written as-is (`officer`); client roles as `<client>:<role>` (`demerits-web:admin`). People without an
allowed role can sign in but see a "no access" page with a sign-out button.

## 4. Token lifetimes

Roles are re-checked on every request, and the access token is refreshed shortly before it expires, so a removed
role takes effect within one access token lifetime.

| Setting | Suggested value |
| --- | --- |
| Access Token Lifespan | 5 minutes |
| SSO Session Idle / Max | the realm's defaults |
| Revoke Refresh Token (realm, Tokens tab) | On, with Refresh Token Max Reuse 0 |

If refreshing is refused (the session ended in Keycloak, or the user was disabled), the person is signed out at
their next request.

## 5. Logout redirect

Signing out ends both the app's session and the Keycloak session (end_session endpoint with `id_token_hint`) and
returns to the app. Allow that return:

| Setting | Value |
| --- | --- |
| Valid post logout redirect URIs | `https://demerits.example.org` |

## 6. Teams from groups (optional)

Members carry the teams they are on (FRC 6083, FTC…) as labels for finding them; points and rules are the same for
everyone. Instead of officers keeping the labels by hand, they can follow Keycloak: at sign-in and at every token
refresh the app reads the access token's groups and roles and matches them against `TEAM_SYNC_RULES`.

### Mapper

For rules that match groups, add a **Group Membership** mapper to the client's dedicated scope (`demerits-web-dedicated`):

| Setting | Value |
| --- | --- |
| Token Claim Name | `groups` (or set `OIDC_GROUPS_CLAIM` to the name used) |
| Full group path | On, so groups arrive as paths such as `/teams/frc6083` |
| Add to access token | On |

Rules that only match roles need no mapper. With full scope allowed off, a role used in a rule must also be
assigned to the client's dedicated scope, or it is not in the token.

### Rules

`TEAM_SYNC_RULES` is a comma-separated list of `<match>=<team>`:

| Rule | Gives the team |
| --- | --- |
| `/teams/*=$1` | named after the group, for every group directly under `/teams` |
| `/teams/frc6083/*=FRC 6083` | `FRC 6083`, for everyone in any subgroup of `/teams/frc6083` |
| `ftc-member=FTC` | `FTC`, for everyone with the realm role `ftc-member` (`<client>:<role>` for a client role) |

A match starting with `/` is a group path; anything else is a role. Each `*` stands for one path segment (or part of
a role name) and `$1`, `$2`… in the team for what the first, second… `*` matched.

### What the sync changes

- A person whose groups put them on a team gets those teams. Someone without a member record yet gets one, named
  after their Keycloak name and linked to their account, but only if Keycloak verified their email. Give members
  already on the list their email first, so they are linked rather than added twice.
- Someone who joins a team again after leaving is marked as on the team again. One an officer marked as left while
  still in a group stays so.
- When the groups put them on no team any more, they are marked as left; their records stay. People never on a team
  through Keycloak (mentors, people kept by hand) are not touched.
- Members kept by the sync cannot be deleted in the app (they would come back at their next sign-in): change their
  groups in Keycloak.
- If the access token has no groups claim at all while a rule matches groups (a missing or renamed mapper), the sync
  changes nothing and logs a warning, rather than marking everyone as left.
- Every change is in the audit log, by "Keycloak group sync".

### Scheduled sync

Sign-ins only update the people who sign in. So that people who stopped signing in (or whose account was deleted or
disabled) are also marked as left, run `node dist/sync-teams.cjs` on a schedule, for example nightly as a Kubernetes
CronJob with the app's settings. It asks Keycloak's admin API about every account linked to a member and applies the
same rules. It needs its own client:

| Setting | Value |
| --- | --- |
| Client ID | `demerits-sync` (goes in `TEAM_SYNC_CLIENT_ID`) |
| Client authentication | On; copy the secret into `TEAM_SYNC_CLIENT_SECRET` |
| Authentication flow | Service accounts only; every other flow off |
| Service account roles | `realm-management` `view-users`; also `view-clients` if a rule names a client role |

An account Keycloak cannot be asked about is skipped and left as it is, and the job exits with status 1.
