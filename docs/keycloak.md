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
provide all of that; keep them assigned as default scopes. No custom mapper is needed, unless people join teams from
their groups: then add the Group Membership mapper in [section 6](#6-teams-from-groups-optional).

The `email` claim is recorded as the actor in the audit log (the user ID when there is none), and the name and
email are shown in the account menu. A verified email (`email_verified` in the ID token) also links the account to
the member whose record has that email, at its first sign-in; an unverified one links nothing. The link is kept by
the account's `sub`, so changing the email in Keycloak later keeps it.

## 3. Roles

Decide which roles may read and which may change records, and set them:

- `ALLOWED_ROLES`: who may read, for example a realm role every current team member has. Leave it unset only if
  everyone in the realm may read every record.
- `ADMIN_ROLES`: who may add, change and delete records, for example the officers' role. Admins can always read.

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

People can join teams from their Keycloak groups or roles instead of an admin adding them. At sign-in and at every
token refresh the app reads the access token's groups and roles, matches them against `TEAM_SYNC_RULES`, and adds
or removes the person's places in teams to match.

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

`TEAM_SYNC_RULES` is a comma-separated list of `<match>=<team key>`:

| Rule | Puts people in |
| --- | --- |
| `/teams/*=$1` | the team whose key is the group's name, for every group directly under `/teams` |
| `/teams/frc6083/*=frc6083` | team `frc6083`, for everyone in any subgroup of `/teams/frc6083` |
| `frc-member=frc6083` | team `frc6083`, for everyone with the realm role `frc-member` (`<client>:<role>` for a client role) |

A match starting with `/` is a group path; anything else is a role. Each `*` stands for one path segment (or part of
a role name) and `$1`, `$2`… in the team key for what the first, second… `*` matched. A team's key is a short fixed
code set on the team, so renaming the team keeps the rules working; a key no team has is ignored, and the sync never
makes teams.

### What the sync changes

- A person whose groups put them in a team is added to it. Someone without a member record yet gets one, named after
  their Keycloak name and linked to their account, but only if Keycloak verified their email. Give members already
  on the list their email first, so they are linked rather than added twice.
- When the groups no longer put them in a team, their place there goes. If the team has records naming them, the
  place is kept and marked as left instead, so the records keep their name.
- A place an admin added by hand stays when the groups let go of it, and an admin cannot remove a place the groups
  keep (change the groups in Keycloak instead). Admins can still mark anyone as left.
- If the access token has no groups claim at all while a rule matches groups (a missing or renamed mapper), the sync
  changes nothing and logs a warning, rather than taking everyone out of their teams.
- Every change is in the audit log, by "Keycloak group sync". A person who never signs in again keeps their places
  until they do.
