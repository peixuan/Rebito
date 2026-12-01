# Public source readiness review

## 2026-12-01 platform review

The review started at public main `ee1253c`. The four fixes end at `957902b`.
Six browser, server and operator entry points reach all 269 implementation modules
in `platform/client` and `platform/src`, including type-only imports.
Manual review followed account and administrator checks, runtime downloads, editor
writes, revision conflicts, storage cleanup, deployment admission and rollback.

| Condition | Verified behavior |
| --- | --- |
| The server creates a profile but its response is lost. | Retrying returns the same profile. The [DOS conflict test](../../platform/tests/e2e/dos-conflict.spec.ts) also drops the backup upload response and verifies the saved bytes of both the original and recovery profiles. |
| The emulator loader misses its startup deadline. | The [startup test](../../platform/tests/e2e/player-startup.spec.ts) checks that the frame is removed and starts the same DOS profile again. |
| A save contains bytes already present in the store. | The [blob tests](../../platform/tests/storage/blobs.test.ts) check integrity, reserve only the additional bytes and still reject saves below the disk reserve. |
| Directory synchronization fails after unlinking an empty save. | The [game deletion test](../../platform/tests/library/reclamation.test.ts) keeps the pending job through two failed attempts and clears it after synchronization succeeds. |

Windows with Node.js 26 and Linux with Node.js 24 each passed the format and
type checks, 1,012 application tests and a production build using disposable
PostgreSQL. All 113 Chromium end-to-end tests passed on Windows, including
emulator controls, editors, saves and account isolation. Seven focused Chromium
tests on Linux exercised session-gated downloads, profile creation, conflict
recovery and emulator startup. Both runs kept the browser sandbox enabled.

In a separate Docker upgrade from the public base, profile IDs, revision heads
and downloaded bytes survived migration from schema 7 to 8 and a subsequent
restart. A Linux rollback drill
restored both database and file volumes after an injected deployment failure.
Five test accounts published three successive 1 MiB saves each under concurrent load.
All 15 writes succeeded on the first attempt. Each owner retrieved the original
bytes and another account was denied every download.

The 39 tracked Markdown files passed the repository's offline link check. GitHub's
published SHA-256 digests for all three README screenshots matched the
[screenshot inventory](../screenshots/README.md). The application and installed
production dependency audits both returned zero findings for this review.

These checks used original test fixtures and disposable accounts.
The [runtime distribution review](RUNTIME_SOURCE_REVIEW.md) tracks the separate
permission question for assembled emulator cores.

## 2026-11-30 follow-up review of public main

The starting point was public `main` at `3f26d4c06de43c7c988a41eca951b34766059a76`.
The final application change was `e7a14371987894bfe6d15aa6e5d77478032b64d8`.
The browser regression suite was revised at `b46c834d830300c3ec008019f6a8ee238afbe5bc`.
The inventory covered all 740 tracked files, including 582 TypeScript, JavaScript
and Vue files and nine Python files. The six browser, server and command-line
entry points reached all 266 implementation modules through imports, including
type imports. Manual review traced authentication, game publication, save ownership
and retention, emulator startup and recovery, editor writes, and deployment
admission and rollback.

| Finding | Regression evidence |
| --- | --- |
| The release runner accepted a revision with no Python CodeQL result. | [Admission tests](../../platform/deploy/check_release_test.py) reject that check set. GitHub reported successful Actions, JavaScript/TypeScript and Python analyses on the public base. |
| A committed live edit could lose its HTTP response and leave DOS running with the old bytes. | A [real DOS test](../../platform/tests/e2e/editor-receipt.spec.ts) drops the response after the server commits, verifies the game stays paused and reloads the edited value. An explicit quota rejection allows play to resume. |
| Stop did nothing while the game file was still downloading. | The [startup test](../../platform/tests/e2e/player-startup.spec.ts) watches the request abort, then plays the same profile. All files of a starting revision share its cancellation signal. |
| The DOS configuration form represented only part of a legacy configuration as editable. | [Library tests](../../platform/tests/library/configuration.test.ts) cover mixer settings, repeated startup sections and duplicate CPU directives. A rename preserves the entire original configuration. |
| Offline cleanup could select a catalog-listed game with a temporary filename and miss interrupted writes beside the catalog. | [Maintenance tests](../../platform/tests/storage/maintenance.test.ts) check the preview, collection and retained game bytes in a disposable store. A malformed catalog prevents deletion. |
| Startup read and hashed a populated game library twice. | A [startup regression](../../platform/tests/server/library-startup.test.ts) counts one verified load and checks that a subsequent start rejects a same-length damaged asset. |

In a separate cold-start comparison, a catalog of 32 synthetic one-MiB entries
caused 64 MiB of asset reads on the public base and 32 MiB on the reviewed code.
Both instances reached readiness against real PostgreSQL. These are bytes read
by the application. Filesystem caching affects physical disk traffic.

Five save and memory editors were also checked against independent expected bytes
using synthetic data. Each ran ten values for one field against both an ordinary
byte array and an offset buffer. All 100 outputs matched the full expected array,
and the input and its surrounding bytes were preserved. For NES, 201 synthetic
byte, word and packed-decimal rules mapped back to their original RAM addresses.
These checks cover representative fields. Game-specific coverage and compatibility
evidence live in the [editor tests](../../platform/tests/editors) and [platform status](STATUS.md).

Both Windows (Node 26.13.0) and Linux (Node 24.22.3) passed formatting, type checks,
all 1,005 application tests and a production build against disposable PostgreSQL.
Five test accounts each saved two files concurrently. Racing two writes against
each account's original revision produced one success and one conflict per account.
Cross-account downloads were denied. Deleting one player's profile returned their
byte and revision totals to zero. The other four could still download the shared bytes.
The [concurrency harness](../../platform/scripts/load-five-users.mjs) and
[transaction tests](../../platform/tests/storage/revisions.test.ts) exercise admission
and competing writes in a local installation.

Twelve browser accessibility scans covered sign-in, library and game views in
English and Chinese, using light and dark themes and widths from 320 to 1180 CSS
pixels. The scans found no WCAG 2/2.1 A/AA violations or horizontal overflow in
those views. Phone and tablet dimensions were emulated.

The first Linux browser pass found that the NES restore test gave the running
game five seconds to become ready on its second launch, while its initial launch
allowed thirty. The [updated test](../../platform/tests/e2e/console-player.spec.ts)
uses the same readiness check at both starts and verifies the downloaded digest
of each restored file. The revised test passed three consecutive Linux runs.
The first full runs finished at 109/110 on Windows and 107/110 on Linux.
The other three failures occurred when the focused runs shared the first runs'
Playwright output directories and removed active traces. In separate clean
checkouts at `b46c834`, all 110 browser tests passed on Windows (24.0 minutes)
and Linux (24.3 minutes), with Chromium's sandbox enabled and no skips or retries.

All 26 repository and 36 deployment tests passed. The
[container checks](../../.github/workflows/platform.yml) verified private save
bytes after restart and recovered the original database and save volume following
a failed cutover. The development and installed production dependency audits each
reported zero known vulnerabilities at the time of review. Gitleaks examined the
source archive and reachable history. All 2,703 distinct file revisions reachable
at `b46c834` were text. The 749 historical paths included no ROM, BIOS, save,
executable, key or archive filename extensions checked by the review.
The three published documentation screenshots matched
their [recorded SHA-256 values](../screenshots/README.md#verify-a-copy). The
documented first-run command created fresh settings and refused to overwrite them.
Two builds of the [original ferry demo](../../platform/examples/ferry) produced
byte-identical four-file archives.

All runtime and data checks used local fixtures. A production update of the host
admission policy uses the [deployer installation procedure](../../platform/deploy/README.md#host-setup).

## 2026-11-30 local source review

The public base was `6845dd8571cbbd4973aa5b9a5c99d4c49a228fd8`. Both full
test suites and the container upgrade ran on application revision
`f1fd8c20af39939be383078fe0450dd7fea634d5`. The longer DOS and NES runs
kept their original emulator instances on earlier review builds. An additional
one-hour run used that exact application revision.
Use the [review guide](REVIEWING.md) to trace a save or reproduce a check.
GitHub Actions records hosted results after a branch is published.

| Check | Result |
| --- | --- |
| Application | Windows with Node 26.13.0 and Linux with Node 24.22.3 each passed lint, server and browser type checks, production builds and all 998 tests using real PostgreSQL. |
| Browser | All 108 flows passed on both Windows Chrome 158 and Linux Chrome for Testing 158 with the Chromium sandbox enabled. A separate keyboard walkthrough signed in, created a profile and launched the ferry using Tab, typing and Enter. |
| DOS autosave | The real DOS emulator crossed the river 120 times over four hours, alternating east and west. Each automatic upload left exactly one current revision. An independent launch recovered the last crossing and verified both stored files by SHA-256. |
| Console history | An original NES cartridge made 60 manual saves over 90 minutes. Rotation retained ten recent points and the protected first point. Two fresh launches restored the protected green screen and the newer blue screen through the history UI. Both the native save and snapshot digests were checked. |
| Final DOS build | A one-hour ferry session synchronized 30 alternating crossings. Every observation had one current revision. A new emulator session loaded the final west landing, and both stored files matched their recorded hashes. |
| Policy | All 26 repository tests and 35 deployment tests passed. The dependency policy covered 340 lockfile records. npm reported zero known vulnerabilities in both the development tree and the production install at review time. |
| Containers | A private save survived application and database restarts and a candidate upgrade. A new DOS session loaded its saved landing. The profile, release, revision and both file digests matched the pre-upgrade receipt. An injected failed deployment restored both the database and save volume. |
| Reader setup | A clean Linux container built the illustrated source archive without a Git directory or prepopulated caches. First-run configuration, refusal to overwrite private settings, a reproducible ferry ZIP and all three screenshot digests were checked. |
| Interface | Automated checks of 12 real views covered the two interface languages, light and dark themes and widths from 320 to 1180 CSS pixels. They detected no WCAG 2/2.1 A/AA violations or horizontal overflow in these views. The phone views used browser emulation. |

Contributors can run the browser suite without choosing a browser channel.
The full Chromium default from `809cced` passed all 108 flows again on
Windows and Linux with the channel override unset, with no skips or retries.
The tests inspect the running browser to verify that its sandbox is enabled.

Two independent DOSBox sessions exercised an offline conflict. One device crossed
east while offline. A second saved the west landing to the original profile.
After reconnection, the original profile still held the west landing and the
player recovered the east landing into a separate profile. Both native files
were downloaded and checked. The [recovery guide](../../platform/PLAYING.md#when-saving-stops)
explains why the disconnected tab must stay open.

For the small DOS fixture, the account reported 142 bytes at all 120 crossings.
All 210 physical storage samples found two referenced files totaling 142 bytes.
These figures cover the example's save files. Game sizes and database overhead
require separate capacity measurements.

The [image provenance record](../screenshots/README.md) lists the project's
original demo, cover artwork, fictional account, capture procedure and PNG hashes.
All 22 page and asset files in the capture server's application bundle matched a clean
build of `27ed040223de3fbc5a2ea987f3e071da57c31a37` byte for byte.
The reviewed images contained only PNG headers, image data and end markers.
The library and game walkthrough requested only the local application origin.
The Git history and source archive were scanned separately. Run Gitleaks from
the checkout or extracted archive root so its path-specific rules match the
reviewed files. The [licensing record](LICENSING.md) documents the remaining
limits on distributing emulator bundles and images.

## 2026-11-17 published history review

This review covered public main at `b927ddc` and the owner's
baseline-preserving history correction. Hosted acceptance must match the exact
published commit; local evidence does not replace GitHub's checks.

The independent 159-commit review also checks intermediate license statements.
An MIT project-license sentence was corrected in the status document's original
introduction, removing the following commit's redundant license correction.

Original source uses AGPL-3.0-or-later. This source review does not clear emulator
binaries, container releases or public runtime hosting. Read [licensing](LICENSING.md)
and [runtime evidence](RUNTIME_SOURCE_REVIEW.md).

### History and code review

Baseline `a20553aaf4bd0c506c8ddf8066ab74af6f9fdc03` and its ancestors remain
unchanged. The 109 original platform steps retain their chronology; five later
publication repairs are folded into their owning changes. Internationalization
accompanies the original features, as requested by the owner.

The reviewed lineage has 142 post-baseline changes. Scope review separates legal
text from project/community guidance, input controls from record browsing,
container logging from disk admission, dependency proposals from security updates,
and source licensing from secret scanning. Necessary tests, catalogs and operational
instructions remain with their implementation. Repeated file edits alone are not
a reason to merge independent behaviors.

The follow-up also preserves the editor guide across adjacent modules, introduces
its format explanation with the basic editor, and retains locale precompilation
when DOS/runtime build configuration changes. Immediate type/comment corrections
are folded into their original changes. The final application files are unchanged
from public main; the root commit guard now rejects any unrelated file accompanying
an approved license-text exception.

Review covers individual diffs, module boundaries, malformed-input/failure tests,
imports, formatting, documentation and dependencies. Editors remain independent of
HTTP, identity, storage and UI libraries. Stable message descriptors separate
translation from services. English/Simplified Chinese catalogs accompany features;
switching languages preserves games, drafts and table state. Chinese application
text stays in locale resources; README instructions and source/comments are English.

### Verification

The original 136 snapshots retain their 108 verified application inputs. Four added
dependency preparations pass application checks; two npm bootstrap steps pass
installation. Lint, server/browser type checks, production builds
and full unit/integration tests with real PostgreSQL cover those inputs. Reuse
requires matching platform files, configuration, lockfiles and the README consumed
by catalog tests. Repository scripts are verified separately for the changed historical input
variants; their current suite contains 26 tests. No assertions or gates were weakened.

An initial storage-UI split failed formatting and was corrected before acceptance;
the failure remains recorded. Its corrected intermediate version passes seven real
account, storage, library and language browser flows. The earlier DOS configuration
passes three real DOS/i18n flows with locale precompilation restored. Chromium's
sandbox remains enabled. Source-language boundaries and relative document paths
and heading anchors are checked across all snapshots.

For the unchanged final application, Windows Node 26 and Linux Node 24.22.3 each
passed 376 tests, lint, types and production builds. Line coverage was 98.20% and
98.65%, with 92.69% branch coverage. All 48 browser flows passed together. Earlier
runs found a stale Mega CD control-ID assertion and a DOS writeback wait timeout;
the assertion was corrected, and the unchanged DOS flow passed three repeats and
the complete run. Neither assertions nor timeouts were relaxed.

Ten historical lockfiles passed license review. Shared installed dependencies match
historical versions/integrity records, except the earlier compiler: all 11 pre-UI
TypeScript 7.0.2 inputs also passed checks using that exact compiler. Imports declare
their external dependencies. This is not a fresh installation, browser acceptance
or deployment test at every historical version. The separated administrator-upload
feature also passed its two real browser flows before catalog browsing was added.

A fresh Node 24 image passed admin bootstrap/authority, anonymous access rejection,
notice delivery and byte-exact save recovery after recreation without bootstrap
credentials. Browser/compiler dependencies were absent from the server install.
Verified caches were used; this is not an uncached online build or cloud deployment.
Disposable review containers and data were removed without changing the user's app.

Reachable history and candidate source inspections found no prohibited binary,
temporary/private-path artifact or unresolved secret. Gitleaks also passed the
source export. Synthetic saves and original generated programs are test fixtures;
ROMs, vendor BIOS, private saves and investigation output stay outside Git.

Dependency review covers 340 locked records. Vue I18n and its Vite plugin add 60
without changing prior versions. Bundled notices are retained and there is no CSP
relaxation or eval exception. Distribution obligations remain separate below.

### Commit accounting and dates

Subjects are concise, single-line Conventional Commits. Identity is preserved.
Original author and committer dates are recovered from source history, not the
previous replay's timestamps. All 109 source anchors remain unchanged; 33 split
parts have owner-authorized ordering offsets of at most 36 seconds. These offsets
are not measurements of development duration. See the [timestamp ledger](REPLAY_TIMESTAMPS.tsv).
Both sequences still advance at least three seconds; author time never follows
committer time. No chronology waiver was added. Recovery refs remain private.

Count additions/deletions using 50% rename detection, unlimited rename search and
no copy detection. Ordinary commits count every changed line, including lockfiles.
Only the approved canonical legal texts and `platform/package-lock.json` may exceed
500 lines in single-file commits; companion files always prevent the exception. Each initial
661-line canonical AGPL copy is the only file in its commit; the hash-bound
exception does not cover other changes. Authored notices count. Dependency preparation
remains installable; its purpose is recorded in the [engineering log](ENGINEERING_LOG.md).

### GitHub and distribution

At review, public main `b927ddc` had passing platform and CodeQL checks. GitHub
recognized AGPL-3.0; `NOTICE` retains the or-later grant. Private reporting,
dependency/malware alerts, secret scanning and push protection were enabled, with
zero open security alerts. Three verified private-route rate-limit false positives
remain closed with real database tests; the CodeQL query remains enabled.

Main requires the Node 24/26 application, commit policy, secrets and container
checks, current branches and linear history. It blocks deletion/force pushes with
no bypass actors. Require exact candidate checks before replacement, then restore
and verify protection after any owner-approved scoped exception. [GitHub Actions](https://github.com/peixuan/Rebito/actions)
is the live exact-commit acceptance record.

There are no binary releases. Eleven runtime source records and 33 retained review
materials are evidence, not complete corresponding source. Combined GPL/noncommercial
WASM permission, nested source completeness and native build provenance remain
unresolved. Resolve these blockers before runtime hosting or binary/container
distribution, and provide required source for modified network versions. Game/BIOS
rights and cloud TLS, network and disk acceptance remain operator responsibilities.
