# Rebito · 晚回舟

晚回舟（Rebito）是一個可在線遊玩經典遊戲的開源網站。其名取自李清照《如夢令》中的「興盡晚回舟」，寄意於溪亭日暮、藕花深處的一場舊日歡遊；Rebito 源於拉丁語，意為「返回」，與「回舟」相應。光陰自去，舊趣猶存。方寸屏間，自有一隅少年天地：故曲重聞，舊局再啟，昔年意氣，仍可於指間重拾。願君暫歇塵勞，循舊徑，訪舊遊，盡一晌清歡；待到興盡，便載今日歡喜，從容回舟。

Rebito (晚回舟) is an open-source website for playing classic games online.
Its Chinese name is drawn from Li Qingzhao’s lyric *Ru Meng Ling*—“Our revels over,
we rowed home at dusk”—evoking an outing remembered with delight: the streamside
pavilion at dusk, the boat deep among lotus blossoms. Rebito itself comes from a
Latin verb meaning “to return,” echoing that homeward journey. Time flows on; old
joys endure. A small screen holds a corner of the world we knew in youth: familiar
melodies return, old games begin anew, and the spirit of those days is once more
within reach. Lay aside the cares of the day, follow familiar paths, revisit old
adventures, and savor a little quiet joy. When you have played to your heart’s
content, carry today’s happiness with you as you row gently home.

Name sources: [Li Qingzhao's Ru Meng Ling](https://zh.wikisource.org/zh-hans/如夢令_(李清照)/如夢令_(常記溪亭日暮)) ·
[Latin: rebito](https://www.latin-english.com/latin/rebito/)

Games run on players' devices. The server handles authentication, the game library,
save revisions and optional game-specific save editors. The page footer shows the
application version and links to the source used by the deployment.
See the [changelog](CHANGELOG.md) for release notes and compatibility details.

![The Rebito library with platform filters, three original demos and the River crossing profile](https://github.com/peixuan/Rebito/releases/download/docs-images-2026-11-30/library.png)

## Features and scope

- Play DOS, FC/NES, SFC/SNES, GB, GBA, Sega MD/Genesis, Master System, Game Gear
  and Mega CD/Sega CD in one page. Administrators supply games and any required BIOS.
- Administrators can upload games, configure launch commands and save files, edit
  configurations, and review the impact before deleting games and related data.
- Saves are private to each account. Revision checks, bounded queuing and safe
  retries protect concurrent saves; conflicts preserve local progress.
- DOS profiles keep one current collection of game files, including in-game slots,
  plus any backups a player makes. Each console profile has ten numbered slots,
  five additional named saves and a separate resume point. Snapshots include
  native battery saves when the game supports them.
- DOS save editors cover Uncharted Waters II, Heroes of Jin Yong and Sangokushi
  Eiketsuden. Phantasy Star IV (MD) and Romance of the Three Kingdoms III
  (Mega CD) use game-specific memory editors. The independent NES live editor
  provides cartridge presets, RAM searches and Game Genie codes.
- English and Simplified Chinese interfaces follow the browser's language on first
  use, fall back to English, and remember manual language changes.

Compatibility depends on the game release and emulator core. Windows games and
durable offline saving remain outside the current release. The [Windows 95/98/ME
evaluation](docs/platform/WIN9X.md) explains the tested disk behavior and proposed scope.
The [player guide](platform/PLAYING.md)
covers controls, saving and recovery. See [verified scope](docs/platform/STATUS.md)
for runtime evidence and known limits.

## Inside a game

![Rebito Ferry running in the DOS player with save, backup and pause controls above the river scene](https://github.com/peixuan/Rebito/releases/download/docs-images-2026-11-30/player.png)

The example starts at Lantern Quay. Type `EAST` and press Enter to cross to
Reed Landing. You can reopen that crossing from the same private profile.
The [player guide](platform/PLAYING.md) shows the on-screen keyboard on a phone.
All screenshots use original programs, the platform's own illustrations and a
fictional account. See the [capture notes](docs/screenshots/README.md).

## Run locally

Choose the [direct Node.js and PostgreSQL build](platform/README.md#build-and-run-without-docker)
for an existing database, or use the following Docker quick start for an isolated
installation. The latter requires Docker Engine or Docker Desktop, Compose v2,
and Node.js 24 or 26 for setup.

```sh
cd platform
node scripts/configure.mjs
```

In the newly generated private `platform/.env`, add `INITIAL_ADMIN_EMAIL` with
your sign-in address and `INITIAL_ADMIN_PASSWORD` with a new 12–128 character
password. Keep the generated secrets. Registration is closed by default.
Then run the following from the same `platform` directory:

```sh
docker compose up -d --build --wait
```

Open <http://localhost:3000> and sign in. For a first game, build and upload
[Rebito Ferry](platform/examples/ferry/README.md), an original text-mode demo.
Cross the river, stop the game and reopen the same profile to check your save.
See the [deployment guide](platform/DEPLOYMENT.md) for account setup and the
[library guide](platform/LIBRARY.md) for supported upload formats.

The build downloads pinned emulator assets. Their licenses differ from the project's
own code; see below. Internet-facing deployments need an HTTPS reverse proxy and a
correct `APP_ORIGIN`.

PostgreSQL holds accounts and revision metadata. Game and save files reside in
persistent volumes. Do not run `docker compose down --volumes` against a real
deployment. See [operations](platform/OPERATIONS.md) for backups, recovery, capacity
and deletion. The [five-user capacity test](docs/platform/CAPACITY_SAVE_QUEUE.md)
used local limits of 2 CPUs and 2 GiB; it does not replace network and disk tests on
your target cloud server.

## Development and contributions

The stack is TypeScript, Vue, Fastify and PostgreSQL. Emulators reuse js-dos and
EmulatorJS. Platform services, emulator adapters and pure save transformations
are separate; see the [architecture](docs/platform/ARCHITECTURE.md).

Start with the [review guide](docs/platform/REVIEWING.md) for a code and test map,
or the [development setup](platform/README.md) to run the checks. Read
[CONTRIBUTING.md](CONTRIBUTING.md) before submitting changes. Quality gates cover formatting,
types, unit tests, real-database integration, browser tests with Chromium's sandbox
enabled, and container persistence. Commits must be independently reviewable,
follow Conventional Commits and contain no more than 500 handwritten added and
deleted lines. [The source review](docs/platform/OPEN_SOURCE_REVIEW.md) records
the scope and results of final-tree and per-commit checks.

## Licensing and game content

Original source, documentation and test programs in this repository use
[AGPL-3.0-or-later](LICENSE). AGPL permits commercial use subject to its copyright,
license and corresponding-source obligations. Modified versions offered over a
network must prominently offer their corresponding source to users of that service.
This project publishes source only, not precompiled runtime bundles or Docker images.

Third-party components retain their own licenses. The project's AGPL grant does
not remove their restrictions. The following selected cores contain noncommercial
terms; without separate authorization from the relevant rights holders, they must
not be used in commercial products or activities:

| Core | Current use | Upstream terms |
| --- | --- | --- |
| Snes9x | SFC / SNES | [Noncommercial terms](https://github.com/EmulatorJS/snes9x/blob/6ca2343e5f3b0acbea49ca958251e3a0af58a81d/LICENSE) |
| Genesis Plus GX | MD, Master System, Game Gear | [Noncommercial and component terms](https://github.com/EmulatorJS/Genesis-Plus-GX/blob/594cdf3a666546f65f46391c3615ac5e9550bfc1/LICENSE.txt) |
| PicoDrive | Mega CD / Sega CD | [Noncommercial and component terms](https://github.com/EmulatorJS/picodrive/blob/3cf1e26179584fc06b4794b0b2bf5d41c01b19dd/COPYING) |

**Free-of-charge, noncommercial use does not automatically resolve incompatible
licenses.** Current builds link RetroArch (GPLv3) and these noncommercial cores into
the same WASM. Additional authorization covering that combination has not been
confirmed. Build scripts download these assets from upstream; download URLs do not
confer redistribution permission through this project, and these combinations must
not be treated as approved release bundles. Public deployments also deliver
JavaScript and WASM copies to browsers, so distribution and corresponding-source
obligations still apply. See [licensing](docs/platform/LICENSING.md) and the
[runtime source review](docs/platform/RUNTIME_SOURCE_REVIEW.md) for evidence and limits.

The [source-only release guide](docs/platform/LICENSING.md#what-a-source-only-release-delivers)
also covers local Docker builds, distributing an image and delivering WASM to a player's browser.

The repository supplies no commercial games, vendor BIOS, system images, game saves
or legacy editor executable. Tests generate original minimal programs and synthetic
saves at runtime. Do not attach game files you cannot redistribute to issues, pull
requests or releases. Game names identify compatibility only; this project is not
affiliated with game publishers or console manufacturers.

See [support](SUPPORT.md) for usage questions. Report security issues privately
under the [security policy](SECURITY.md).
