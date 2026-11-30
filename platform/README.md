# Developing Rebito

Use the [container guide](DEPLOYMENT.md) to run a personal installation. The
instructions here are for working on the source. The [review guide](../docs/platform/REVIEWING.md)
traces one save through the system and points to tests for each boundary.

## Build and run without Docker

Use Node.js 24 or 26 with npm, Git, and a running PostgreSQL 18 server with its
client commands available. The application can use a database on another host.
A clean build needs internet access to the npm registry and the pinned runtime
sources. From a fresh checkout:

```sh
cd platform
npm ci --ignore-scripts
npm run build
node scripts/configure.mjs
```

Keep this terminal in `platform/`. The build produces `dist/client/` and
`dist/server/main.js`. The last command creates a private `.env` for local use.
It refuses to overwrite existing settings. The generated `DATABASE_URL` points
to the local database `retro` with the generated `DATABASE_PASSWORD`.

On a new PostgreSQL installation, run these commands as a database administrator
with permission to create roles and databases. Enter the generated
`DATABASE_PASSWORD` at the password prompt. These commands create the application
database identity. Website players are created separately in the browser.

```sh
createuser --pwprompt --no-superuser --no-createdb --no-createrole retro
createdb --owner=retro retro
psql --dbname=postgres --command="REVOKE ALL ON DATABASE retro FROM PUBLIC"
```

For a database you already own, set `DATABASE_URL` in `.env` to that database's
connection URL. Its role must be able to create tables in the application schema.
Add `INITIAL_ADMIN_EMAIL` and `INITIAL_ADMIN_PASSWORD` to `.env` for the first
administrator. Choose a new password of 12–128 characters. Keep `.env` and the
writable data directory private. Start the built app from the same directory:

```sh
node --env-file=.env dist/server/main.js
```

Open <http://localhost:3000/health/ready> and look for `{"status":"ok"}`, then
sign in at <http://localhost:3000>. Open **Game management → Accounts** to create
a player. Remove the initial administrator credentials from the environment after
the first successful sign-in. Keep the authentication secret, database URL and
data directory for subsequent starts. The default data directory is
`platform/.data/`. Follow [deployment](DEPLOYMENT.md) for HTTPS and
[operations](OPERATIONS.md) for backups of both the database and files.

## Install

Use a Git checkout, Node.js 24 or 26, npm, and Docker with Compose v2. The
translation tests use Git to check tracked source files. From the repository root:

```sh
cd platform
npm ci --ignore-scripts
```

The runtime build downloads and verifies pinned emulator assets. The first build
requires network access. Downloaded archives and generated assets stay outside Git.
If a license or build material returns an HTTP error, the build prints the
exact upstream URL. Retry after connectivity or access to that URL is restored.
For a restricted development machine, copy `.runtime-cache/archives/` and
`.runtime-cache/materials/` from a successful build of the same checkout.
The build checks their contents against the committed hashes on every run.

## Tests with a disposable database

The integration tests create randomly named databases. The test service publishes
PostgreSQL on loopback and uses temporary storage. Keep personal data out of it.
CI pulls the same pinned database digest from Docker Hub if the ECR mirror is
unavailable. To use that fallback locally, set `POSTGRES_IMAGE_REGISTRY=docker.io/library`.
The test runner uses up to four workers because the suites share the same test
disk and database service. Keep each full test run on its own PostgreSQL service.

```sh
docker compose -f compose.test.yaml up -d --wait
```

In a POSIX shell:

```sh
export PG_TEST_URL=postgresql://retro_test:integration-test-only@127.0.0.1:55432/retro_test
```

In PowerShell:

```powershell
$env:PG_TEST_URL = 'postgresql://retro_test:integration-test-only@127.0.0.1:55432/retro_test'
```

From the same shell, `npm run check` runs lint, both TypeScript checks, the
coverage suite and a production build. Run `npm run audit:dependencies` for the
dependency audit. For a single suite, for example, run
`npx vitest run tests/storage/revisions.test.ts`.

Browser tests start the compiled application and a local test identity provider.
For headless Linux, give Chromium a working audio output. A PulseAudio null sink
works without speakers. A stalled Web Audio clock can freeze console emulation
even while the surrounding page continues to animate.
Install the full browser with `npx playwright install chromium`. The default
Chromium channel supports the security test that reads the launch flags from
`chrome://version`. To use an existing Google Chrome installation instead,
set `PLAYWRIGHT_CHANNEL=chrome` in your shell.
Then run:

```sh
npm run test:e2e
```

Leave ports 4317 and 4320 available. CI runs Chrome with its sandbox enabled on
Ubuntu 24.04. If Chromium reports `No usable sandbox`, install a system Chrome
supported by the host's policy or fix the host configuration. Keep
`chromiumSandbox: true` for manual Playwright sessions as well.
[Chromium's AppArmor guidance](https://chromium.googlesource.com/chromium/src/+/main/docs/security/apparmor-userns-restrictions.md)

## Interactive development

For frontend changes, start the database above and run `npm run build` once to
prepare the runtime files and license notices. In a POSIX shell with `PG_TEST_URL`
already set, start the API:

```sh
export DATABASE_URL="$PG_TEST_URL"
export AUTH_SECRET="$(node -p "require('node:crypto').randomBytes(32).toString('hex')")"
export APP_ORIGIN=http://127.0.0.1:5173
export ALLOW_REGISTRATION=true
npm run dev
```

The PowerShell equivalents are:

```powershell
$env:DATABASE_URL = $env:PG_TEST_URL
$env:AUTH_SECRET = node -p "require('node:crypto').randomBytes(32).toString('hex')"
$env:APP_ORIGIN = 'http://127.0.0.1:5173'
$env:ALLOW_REGISTRATION = 'true'
npm run dev
```

In a second terminal in `platform/`, run `npm run dev:web` and open
<http://127.0.0.1:5173>. Use that exact origin for sign-in and writes. The
development server forwards the API, built emulator frame, runtime files and
frontend notices to port 3000. Rebuild after changing the frame or its dependencies.

This setup enables registration on a local, disposable instance. For an
administrator, set the [initial administrator variables](DEPLOYMENT.md#creating-accounts)
before starting the API. Add [Rebito Ferry](examples/ferry/README.md) to exercise
a real game and a private save. Set `DATA_DIR` to a private development directory
if you want to keep generated files separate from the default `.data`.

To run the compiled service, set `APP_ORIGIN` to its actual browser URL
(`http://localhost:3000` by default) and use `npm start` after a build.
`/health/live` checks the process and `/health/ready` also checks the database.
See [server configuration](CONFIGURATION.md) for the remaining settings.

After tests or development, stop the local Node processes, then run
`docker compose -f compose.test.yaml down`. Removing the test service discards
its temporary databases. The [operations guide](OPERATIONS.md) covers backups
and restores for persistent installations.
