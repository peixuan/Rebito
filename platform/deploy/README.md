# Single-host deployment

This optional Linux deployment uses Docker Compose, Python 3.9+ and systemd.
GitHub runs CI; the host polls the public repository over HTTPS. There is no
incoming webhook, GitHub token, hosted image publication or persistent CI worker.
Network/API failures leave the running release unchanged.

`check_release.py` admits only protected `main`, with successful GitHub Actions
application checks for Node 24/26, repository policy, secret scan, container and
CodeQL analyses for Actions, JavaScript/TypeScript and Python. The host rechecks main after
reading results. Missing, pending, failed or incomplete evidence denies admission.
Changing required job names requires an explicit update to this admission policy.

The cutover transaction closes proxy traffic, stops both services and captures
both persistent volumes. Only then may the candidate start and migrate data.
An unsuccessful startup restores that unpublished attempt before restarting the
old release. A durable journal allows the next invocation to recover interruptions.
If recovery fails, traffic stays closed and the backup/journal remain available.
The successful revision is recorded before opening traffic: subsequent recovery
must never restore old data over saves accepted by a published release.
Failed cutovers require an operator retry; the timer must not loop over them.
Fetch/build outages occur before cutover and can retry on the next timer tick.
The host also checks a candidate's temporary security exception before building
and immediately before cutover. An expired approval or changed dependency lock
leaves the running release untouched, even if CI passed earlier or the image is
cached. This guard does not stop an already running release when approval expires.
See the [bounded exception](../../docs/platform/DEPENDENCIES.md#temporary-build-dependency-exception).

`deploy.py` serializes deployments with a host lock. It fetches the admitted commit,
builds before stopping the old release, refuses automatic PostgreSQL image changes,
and checks free space. Backups capture cleanly stopped PostgreSQL and save volumes,
with checksums verified before restoration. It retains the current, previous and
failed release artifacts only; Docker's separate build-cache policy bounds cache.
These same-host rollback copies are not disaster recovery: keep encrypted off-site
backups separately. Recovery downtime includes copying the complete game library.

`restore_drill.py --platform /path/to/platform --image IMAGE` requires root on Linux
and an already-built image. It creates disposable, randomly named Compose resources,
mutates real database/file data during a rejected startup, verifies restoration and
then verifies a successful cutover and restart. CI runs this drill automatically.

Run the deployment tests from the repository root:

```sh
python3 -B -m unittest discover -s platform/deploy -p '*_test.py'
```

Deployment does not establish permission to redistribute emulator assets. Read
the [hosting and source obligations](../DEPLOYMENT.md#source-publication-and-public-hosting)
before exposing a deployment to users. Keep all host credentials and user data
outside the source checkout.

## When Git cannot reach GitHub

The timer first tries a normal fast-forward fetch with a 45-second deadline.
Only a timeout or a recognized connection failure permits recovery. Certificate,
permission and non-fast-forward errors stop that attempt. No other repository,
proxy, token, published artifact or incoming network port is needed.

1. Recheck protected main and all required checks through `api.github.com`.
2. In a private bare repository, recover missing commits from the GitHub Git
   commits API and the original date offset in each patch header. Git must produce
   the exact admitted commit ID and every parent back to the cached main.
3. Fetch each commit's [source archive](https://docs.github.com/en/repositories/working-with-files/using-files/downloading-source-code-archives)
   from `codeload.github.com`. Hash regular file bytes and executable modes with
   Git, reversing the checkout line endings for BAT and CMD scripts. Reject any
   tree mismatch. Never extract archive paths to the filesystem.
4. Checkpoint the next parent after verifying each commit and tree. Work backwards
   in batches of up to eight commits per poll, with no total commit-count limit.
   For example, a gap of 18 commits takes at least three polls (8 + 8 + 2).
   Partial batches leave the source ref, worktrees and running site unchanged.
   A newer admitted tip can reuse already verified ranges. When its exact parent
   ID matches a cached tip, recovery resumes at that range's first missing parent.
   Only newly downloaded commits consume the batch budget.
5. Run a full strict Git integrity check and prove linear ancestry from the
   original base. Recheck admission and the local base before a fast-forward
   import with object checks enabled. The usual revision, clean worktree, expiry,
   storage, build and final admission checks still run before maintenance begins.

Each poll tries native Git first. The root-only cache under
`/opt/rebito/source.git/rebito-recovery.git` is disposable. A changed local base
invalidates all ranges. A network interruption or exhausted API
quota can delay the next batch without losing completed downloads. The checkpoint
only schedules work. A damaged object or missing parent blocks import. Successful
fetches clear the cache. Recovery reserves 3 GiB of free space plus scratch or
import headroom. The separate build and backup space checks still apply.

Recovery supports linear, unsigned, single-line commits with
matching author and committer UTC offsets. Each archive is limited to 16 MiB
compressed, 64 MiB expanded and 8,192 entries. Links and submodules are unsupported.
Other histories require a successful native fetch. Failed verification leaves
the current site running. Inspect `journalctl -u rebito-deploy.service`
for the transport and verified revision. No manual ref changes are needed.

## Serial promotion to main

The optional `release-window` Actions check runs on pushes to repository branches
other than `main`. Before the next fast-forward, it reads protected main, the
anonymous site's `/api/session` source URL and protected main again. Both reads
must agree with the exact live revision. Only GitHub receives the read-only
Actions token. The host still checks the latest main and all eight CI results
independently. Never require the window on the host or on a push to main itself.
Either would make a new release wait for its own publication.

### Enable the release window

1. Set the Actions repository secret `REBITO_RELEASE_ORIGIN` to the site's HTTPS
   origin, including a nondefault port if needed, without a path or trailing slash.
   Set the repository variable `REBITO_SERIAL_RELEASES=true` outside the upstream
   repository. GitHub-hosted runners must be able to reach the anonymous endpoint.
2. Push reviewed changes to a branch in the repository, including changes from
   forks after review. Fork pull requests do not receive the site secret.
3. After observing a successful run, require `release-window` from GitHub Actions
   on main alongside the existing strict checks. Keep linear history and the
   force-push ban. Promote one reviewed branch at a time. Refresh stale checks
   before promoting a stacked branch. A passing check records a point in time.
   It cannot lock the Git ref after the check completes.

A pending publication, network error or missing evidence keeps the window
closed. Probes retry once a minute for up to 300 attempts, subject to the
330-minute job deadline. Rerun the check after a longer outage. If main cannot
deploy and needs a code fix, an administrator can set the Actions repository
variable `REBITO_RELEASE_REPAIR` to `BLOCKED_MAIN_SHA:REPAIR_BRANCH_SHA` (two full
lowercase IDs). Rerun that branch's window check and remove the variable after
use. This waives only the live-site wait for that pair. It grants no CI,
branch protection, deployment or failed-cutover retry exemption.

## Host setup

Use a dedicated Linux host with Docker/Compose, Git, Python 3.9+, GNU tar, Nginx
and Certbot. The service template assumes Docker's default `/var/lib/docker` root.
Two CPUs and 2 GiB RAM can run this small installation; builds need additional
headroom or swap. Limits in `compose.prod.yaml` reserve 512 MiB for the app and
384 MiB for PostgreSQL. They are ceilings, not measured steady-state usage.

1. Point the domain to the host. Allow SSH, TCP 80 for ACME and TCP 62001 for HTTPS
   in the cloud security group. Keep application port 3000 and PostgreSQL private.
2. Clone the public repository bare at `/opt/rebito/source.git`. With `umask 022`,
   create `/opt/rebito/releases/FULL_SHA` as a detached worktree of an admitted main
   revision. Public checkout files must be readable by container users. Do not put
   configuration, credentials or backups in a checkout.
3. Generate an environment file using the existing [deployment setup](../DEPLOYMENT.md),
   place it at `/etc/rebito/app.env` (root-owned, mode 0600), set the exact HTTPS
   `APP_ORIGIN`, closed registration and initial administrator credentials. Copy
   `compose.prod.yaml` to `/etc/rebito/`. Keep these database secrets stable.
4. Build `rebito-app:FULL_SHA` from that worktree's `platform/`. Export
   `REBITO_IMAGE=rebito-app:FULL_SHA` and use the same Compose command as below with
   `up -d --no-build --wait`. Verify login, then remove the `INITIAL_ADMIN_*` values
   and recreate the app. Verify that administrator access survives.
5. Obtain a certificate with Certbot's webroot method, adapt `nginx.conf.example`
   and test/reload Nginx. Enable the distribution's renewal timer and a deploy hook
   that runs `nginx -t && systemctl reload nginx`; verify `certbot renew --dry-run`.
6. Create `/var/lib/rebito` mode 0755 so Nginx can stat the maintenance marker;
   state and backup files stay private. Initialize root-only `release.json` with
   `{"current":"FULL_SHA"}`. Copy the reviewed Python modules into root-owned
   `/opt/rebito/deployer/`. The timer deliberately does not self-update its code.
   When updating these modules, stop the timer, wait for the active service to
   finish, install all reviewed modules (including `source_fetch.py` and
   `security_window.py`), run their tests on the host, and restart the timer.
   The service keeps Docker CLI/buildx state in `/var/lib/rebito/docker-cli`;
   `ProtectHome=true` deliberately leaves the default home directory inaccessible.
   Preserve the service's private umask and do not copy registry credentials there.
7. Put `REBITO_REPOSITORY=owner/repository` in `/etc/rebito/deploy.env`. Install the
   service/timer in `/etc/systemd/system`, run `systemd-analyze verify` on them,
   then `systemctl daemon-reload` and `systemctl enable --now rebito-deploy.timer`.

The Compose command, including project name, must stay consistent:

```sh
export REBITO_IMAGE=rebito-app:FULL_SHA
docker compose -p rebito --env-file /etc/rebito/app.env \
  -f /opt/rebito/releases/FULL_SHA/platform/compose.yaml \
  -f /etc/rebito/compose.prod.yaml up -d --no-build --wait
```

Use `systemctl start rebito-deploy.service` for an immediate check and
`journalctl -u rebito-deploy.service` for results. A failed command records its
program and exit status or timeout. Compose can quote a malformed private setting
in its diagnostics. Inspect those diagnostics in a private terminal, for example
by running the same Compose invocation with `config --quiet` to check configuration.
Anonymous GitHub API limits and outages defer deployment. No incoming webhook is needed.
After diagnosing a failed
revision, stop the timer and run `python3 -B /opt/rebito/deployer/deploy.py
owner/repository --retry`, then restart the timer. Never remove a pending journal
or bypass maintenance to expose an unverified or partly restored database.

The service replaces application/database containers but never removes production
volumes. Do not run simultaneous operator imports, cleanup commands or additional
app replicas during deployment. The physical PostgreSQL rollback archive requires
the exact database image; version upgrades are manual maintenance operations.
The maintenance marker blocks new proxy requests; shutting down the app drains
existing connections. Verify an actual HTTP 503 while the marker exists.

Keep the existing [build-cache GC](../OPERATIONS.md#build-cache-retention), bounded
container logs and host journal/Nginx log rotation. Tune game/save quotas to leave
space for up to three retained rollback copies, an active capture and a build. The free-space
guard refuses an update instead of deleting user data when capacity is insufficient.
These copies protect cutovers, not disk loss or mistakes after a release is live.
