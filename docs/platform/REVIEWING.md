# Reviewing Rebito

For a first review, play [Rebito Ferry](../../platform/examples/ferry/README.md)
on an empty, local installation. You can upload, play, sync and restore it from
its four text files. A review of private data handling or game compatibility has
different prerequisites. The routes below show where to start and how to observe
each behavior.

## Trace one save

1. Open a private profile and make an in-game save. The DOS adapter reads the
   release's configured native files. An explicit save can also capture the
   writable emulator filesystem. Console adapters capture their native save or
   emulator state according to the core. Start in [runtime adapters](../../platform/client/runtime).
2. The [client synchronizer](../../platform/client/runtime/progress-sync.ts)
   submits a captured collection with its base revision. A delayed request keeps
   the same capture. Inspect the [recovery rules](../../platform/SYNCHRONIZATION.md)
   before changing retry or exit behavior.
3. The [private HTTP boundary](../../platform/src/identity/private-api.ts)
   authenticates the account and checks mutation origins. The
   [save routes](../../platform/src/saves/routes.ts) and [service](../../platform/src/saves/service.ts)
   use that owner when looking up profiles and revisions.
4. The [revision repository](../../platform/src/storage/revisions.ts) publishes the
   manifest and advances the head in a transaction. PostgreSQL holds metadata.
   The [blob store](../../platform/src/storage/blobs.ts) holds the file bytes.
   Identical contents can share disk storage across revisions.
5. After publication, [history maintenance](../../platform/src/storage/history-maintenance.ts)
   rotates eligible points and drains queued file reclamation. Current heads
   and protected points survive. The [retention contract](HISTORY_RETENTION.md)
   explains the different treatment of DOS saves and console history.

## Choose a review scope

| Question | Implementation | Evidence to run or inspect |
| --- | --- | --- |
| Can one player access another player's progress? | [Identity](../../platform/src/identity) and [save HTTP handlers](../../platform/src/saves) | [Real auth/session tests](../../platform/tests/identity/auth.test.ts) and the [two-account browser flow](../../platform/tests/e2e/library.spec.ts) |
| Can a retry overwrite a newer save or publish twice? | [Admission queue](../../platform/src/saves/upload-queue.ts), revision transactions and client recovery | [Queue tests](../../platform/tests/saves/upload-queue.test.ts), [repository tests](../../platform/tests/storage/revisions.test.ts) and [DOS conflict flow](../../platform/tests/e2e/dos-conflict.spec.ts) |
| What persists after deleting or replacing a game? | [Catalog and administrative routes](../../platform/src/library), [storage activity lease](../../platform/src/storage/activity.ts) | [Game management](../../platform/LIBRARY.md), [deletion tests](../../platform/tests/e2e/admin-deletion.spec.ts) and [offline storage operations](../../platform/OPERATIONS.md) |
| Which bytes can an editor change? | [Adapter registrations](../../platform/src/editors/registry.ts) and [version-specific adapters](../../platform/src/editors) | [Editor matrix](../../platform/EDITORS.md), [byte-level fixtures](../../platform/tests/editors) and the associated browser test |
| What must be reviewed for a runtime or dependency update? | [Runtime pins](../../platform/runtime-lock.json), [material inventory](../../platform/runtime-materials.json) and [dependency policy](DEPENDENCIES.md) | [Runtime source evidence](RUNTIME_SOURCE_REVIEW.md), [browser runtime tests](../../platform/tests/e2e) and [container checks](../../platform/scripts/check-runtime-image.mjs) |

## Reproduce a check

The [development guide](../../platform/README.md) sets up the disposable database,
browser and build. For a focused pass, run these from `platform/` with
`PG_TEST_URL` pointing to that database:

```sh
npx vitest run tests/storage/revisions.test.ts tests/saves/upload-queue.test.ts
npm run build
npx playwright test tests/e2e/ferry.spec.ts
```

The ferry test signs in with a fixture administrator, builds and uploads the example,
types a crossing in the actual emulator, downloads the published native bytes and
reopens the game to verify the restored landing. A browser test needs the compiled
UI and a working sandboxed Chromium. Set `PLAYWRIGHT_CHANNEL=chrome` for installed
Chrome. The test servers use loopback ports 4317 and 4320.

For a full review, run the [contribution checks](../../CONTRIBUTING.md) and
inspect the [CI workflow](../../.github/workflows/platform.yml). The build verifies
upstream archives and the container job checks persistence after restart. Record
the exact commit, environment, commands and any skipped or blocked checks with
your findings. A passing synthetic game establishes a working path for that
fixture. Compatibility evidence for individual games is in [platform status](STATUS.md).

## What can be shared

Use original fixtures for examples and failure reports. Include the OS, browser,
runtime version, steps, expected result and observed result. Redact session
cookies, account data and private paths. Report security issues through
[the private security process](../../SECURITY.md).
The [screenshot guide](../screenshots/README.md) identifies each original asset
and explains how to recreate the library, player and phone views with fictional data.

The [public history review](OPEN_SOURCE_REVIEW.md) records earlier publication
checks at the revisions named there. Evaluate a new branch against its actual
base and head. The [license review](LICENSING.md) distinguishes project source
from emulator binaries, vendor firmware and operator-supplied games.
