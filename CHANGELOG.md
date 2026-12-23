# Changelog

Release notes follow [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
Version numbers use [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## Unreleased

### Security

- Updated [Vite](https://github.com/advisories/GHSA-p4f5-76q4-ffq7) to 8.3.8 and
  [Vue I18n](https://github.com/advisories/GHSA-786j-gfwp-vhm5) to 11.4.29.
- Updated the test identity provider's Koa dependency to 3.3.1 and restricted
  requests to the configured issuer host. The [Koa advisory](https://github.com/advisories/GHSA-hmmp-q352-cg4j)
  lists no confirmed fix. The provider runs only in local and CI tests.

## [0.1.1] - 2026-12-02

Rebito's first public source release brings browser play, private saves and
game-specific editors together on a self-hosted site.

### Added

- Play DOS, NES/Famicom, SNES/Super Famicom, Game Boy, Game Boy Advance,
  Mega Drive/Genesis, Master System, Game Gear and Mega CD/Sega CD in the browser.
  Switch between English and Simplified Chinese, see the active controller
  mappings, or open the touch keyboard or controller on a phone or tablet.
- Create separate playthroughs for the same game and continue them on another
  device. Each DOS playthrough keeps its current game files and any manual
  backups. Each console playthrough has ten numbered slots, five extra named
  saves and an independent resume point. If two devices save at the same time,
  the player can keep conflicting local progress in a separate playthrough.
- Edit DOS saves for *Uncharted Waters II*, *Heroes of Jin Yong* and *Sangokushi
  Eiketsuden*. Edit a paused console game's memory in *Phantasy Star IV*
  (Mega Drive) and *Romance of the Three Kingdoms III* (Mega CD). The separate
  NES cheat editor recognizes presets for 138 cartridge releases across 136 games
  and supports RAM searches and Game Genie codes.
- Manage the game library from the browser. Upload games and cover images, edit
  launch commands and save-file lists, associate editors, and reuse regional
  Mega CD BIOS files across games. Administrators can create accounts, assign
  roles and set storage limits. Players can preview the impact of deleting progress.
- Build directly with Node.js and PostgreSQL or locally with Docker Compose.
  An optional single-host deployer checks CI and takes a rollback copy before
  switching versions. An original DOS demo, *Rebito Ferry*, is included for
  verifying a new installation.

### Fixed

- Check console snapshot compatibility before replacing a resume point, and
  preserve the player's chosen source and destination when copying a save.
- Keep the game-cover file picker and format hint inside the edit form at phone,
  tablet and desktop widths in both interface languages.

### Security

- Require sign-in for private saves and emulator downloads. Registration is
  closed by default. Operators can enable registration or configure an OIDC
  provider for single sign-on.
- Update glob, minimatch and tar to address dependency advisories affecting
  static file serving and the build toolchain.

### Installation and compatibility

Start with the [installation guide](platform/README.md) or the
[Docker Compose guide](platform/DEPLOYMENT.md). The [player guide](platform/PLAYING.md)
explains saving, restoring and recovering from a conflict. Existing installations
can retain their database and data volume when upgrading.

Durable offline saving and Windows 9x games are outside this release's scope.
This release distributes source under AGPL-3.0-or-later. Operators supply their
own games and BIOS files. Emulator components carry separate terms, including
noncommercial restrictions for some cores. See the [licensing guide](docs/platform/LICENSING.md).

[0.1.1]: https://github.com/peixuan/Rebito/releases/tag/v0.1.1
