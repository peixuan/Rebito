# Server configuration

Configuration is validated before startup. Never commit a real `.env` file.

| Variable                               | Meaning                                                                             |
| -------------------------------------- | ----------------------------------------------------------------------------------- |
| `APP_ORIGIN`                           | Required public origin, e.g. `https://games.example.com`; no path                   |
| `APP_SOURCE_URL`                       | Public source URL for this build; defaults to the upstream repository               |
| `DATABASE_URL`                         | Required PostgreSQL connection URL; keep credentials private                        |
| `AUTH_SECRET`                          | Required randomly generated secret, at least 32 characters                          |
| `DATA_DIR`                             | Private storage directory; defaults to `.data`                                      |
| `HOST`, `PORT`                         | Listener; defaults to `127.0.0.1:3000`                                              |
| `ALLOW_REGISTRATION`                   | Explicit `true` or `false`; defaults to closed registration                         |
| `MAX_PROFILES_PER_USER`                | Personal progress profiles per user; default 100, maximum 10,000                    |
| `MAX_REVISIONS_PER_USER`               | Retained revisions per user; default 2,000, maximum 1,000,000                       |
| `MAX_SAVE_BYTES_PER_USER`              | Logical retained bytes per user; default 2 GiB, maximum 1 TiB                       |
| `MAX_TOTAL_REVISIONS`                  | Retained revisions across all accounts; default 10,000, maximum 10,000,000          |
| `MAX_TOTAL_SAVE_BYTES`                 | Logical retained bytes across all accounts; default 10 GiB, maximum 1 TiB           |
| `MIN_FREE_DISK_BYTES`                  | Free-space reserve before blob writes; default 1 GiB; 0 disables the reserve margin |
| `OIDC_DISCOVERY_URL`                   | Optional provider discovery URL                                                     |
| `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` | Both required when OIDC is configured                                               |

Public origins and OIDC discovery require HTTPS; loopback HTTP is allowed for
local development. All three OIDC settings must be supplied together. LDAP/AD
integration uses an OIDC provider's directory federation, not application LDAP binds.

Storage limits must be positive integers. Logical usage counts all retained revision
files, including reused blobs and restored revisions. Exceeding a quota rejects the
new write with HTTP 507 (`quota_exceeded` for a personal limit or `site_quota_exceeded`
for the site limit). Existing progress stays readable even after lowering a limit.
Publication checks both limits in the transaction that advances the profile head.
History rotation and confirmed deletions release logical capacity at commit. Unique files
from removed history or failed saves are reclaimed after active storage operations finish.
Use offline maintenance for abandoned staging files after an unclean shutdown.

Blob writes check the data filesystem's available space and account for concurrent
pending writes in the same application process. Falling below the reserve returns
`507 disk_space_low`; the current revision remains unchanged and downloads still work.
This is an early stop, not an OS-enforced reservation: other processes/replicas,
database growth, backups and host disks backing virtual disks need separate monitoring.
Filesystem probe failures reject writes rather than bypassing the check.

Administrators can open **Game management → Save storage limits** to change the site
and account limits without restarting. The first visit uses the environment values;
saved settings take precedence and persist in the database. The dialog shows site
usage and the host's free-space reserve. The reserve is configured on the host and
also protects game uploads.

## Administrator access

`INITIAL_ADMIN_EMAIL` and `INITIAL_ADMIN_PASSWORD` optionally create the initial
administrator at startup. Both are required together; the login name is an email
address, and the password must contain 12-128 characters. `INITIAL_ADMIN_NAME`
sets the display name (default `Administrator`, maximum 100 characters).
Empty settings disable initialization. Invalid or partial settings fail startup
without printing their values. Never commit these credentials or expose them to
the browser; provide them through private deployment environment configuration.

Creation is serialized and bound to a reserved stable ID. An existing ordinary
account is never promoted by matching its email. A completed initialization is
recorded in the database and survives removal of these environment variables.
Their later values do not rename the account or reset its password. If creation
was interrupted, retain the original email and credentials until a retry succeeds.

`ADMIN_USER_IDS` is an optional comma-separated list of authenticated account IDs
allowed to manage the shared game library. It is empty by default. Use stable IDs
from `/api/session`, not email addresses, display names or provider group names.
An operator sets this once in deployment configuration; normal signups and OIDC
logins never grant administrator privileges. Restart the app after changing it.
Every management request checks the configured IDs plus the persisted initial
administrator ID server-side, before reading uploads.
This role can permanently delete a game and all associated users' progress after
an impact preview and explicit confirmation. It cannot read private save contents.

`MAX_LIBRARY_BYTES` limits retained shared game assets (default 10 GiB, maximum
1 TiB). Publication checks the combined catalog size under the import lock, across
all administrators. This is separate from personal save quotas. The operator import
CLI respects the same setting. Web uploads additionally reserve disk headroom.

## OIDC and directory integration

Create a confidential OIDC client with authorization-code flow and PKCE S256.
Register exactly `<APP_ORIGIN>/api/auth/callback/oidc` as its redirect URI, with no
wildcards. The provider must support `client_secret_post`, discovery, signed ID
tokens/JWKS and the `openid profile email` scopes. Supply stable `sub`, `name` and
`email` claims. The server verifies ID-token signatures and nonce through Better
Auth; credentials and tokens never go into browser local storage.

`ALLOW_REGISTRATION=false` closes password signup. Authorized users of the configured
OIDC provider can still create their account on first login. Restrict client access
at the identity provider if only a particular group may use this application.
Automatic email-based account linking is disabled: matching an existing password
account's email does not authorize taking it over. Plan any account migration
explicitly. Do not change the configured provider to another tenant/issuer against
an existing user database without migrating its external identity bindings.

For LDAP/Active Directory, configure a provider such as Keycloak's
[LDAP federation](https://www.keycloak.org/docs/latest/server_admin/index.html#_ldap),
then connect this application to that realm's OIDC discovery endpoint. Directory
credentials, group synchronization and MFA remain with the provider. The application
does not need direct directory network access or an LDAP service-account secret.

Local logout invalidates the application session. It does not promise global logout
of every application connected to the identity provider; a subsequent login may use
the provider's existing SSO session.

Browser tests run a separate, loopback-only `oidc-provider` 9.13.3 development
fixture. They verify a real code exchange, PKCE, isolated user saves, closed
password signup, and rejection of tampered state/nonce. They do not constitute
acceptance of a particular production LDAP directory or identity-provider policy.

Compose reads `DATABASE_PASSWORD` for the restricted application role and
`POSTGRES_PASSWORD` for database initialization; neither belongs in source control.
`npm run configure` creates independent random values. Compose supplies
`DATABASE_URL` automatically. All-empty OIDC fields disable the optional provider.

See [deployment](DEPLOYMENT.md) for setup, account provisioning and persistence,
and [platform status](../docs/platform/STATUS.md) for verified capabilities.
