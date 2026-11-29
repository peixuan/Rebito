# Support

| What happened? | First check |
| --- | --- |
| A game stopped when the network dropped or another device saved | Keep the tab open. Follow [save recovery](platform/PLAYING.md#when-saving-stops). |
| A DOS game starts with the wrong files or misses a save slot | Check the launch command and declared paths in [game management](platform/LIBRARY.md#browser-administration). Try the same steps with the [original ferry example](platform/examples/ferry/README.md). |
| An upload or save reports that storage is full | Check the account and site allowances, then the host's free space. See [capacity planning](platform/OPERATIONS.md#capacity-planning). |
| A local installation never reaches sign-in | From `platform/`, run `docker compose ps` and check `/health/ready` on the configured address. See [deployment](platform/DEPLOYMENT.md). |

## Report a problem

Search [existing issues](https://github.com/peixuan/Rebito/issues) for the
symptom. For a new public report, include the following details.

- The Rebito revision, operating system and browser version. Operators can find
  the checkout revision with `git rev-parse --short HEAD`.
- The game system, title and edition. A SHA-256 digest can identify a particular
  cartridge or package without sharing the file.
- The steps from sign-in to the problem, what you expected, what appeared and
  whether the same steps work with an original fixture. For save problems,
  note which device last saved and whether you still have the game tab open.

Use original examples and redact personal data from diagnostic excerpts.
Keep game files, BIOS, private saves, database backups, credentials and session
cookies out of public reports.

Report suspected security vulnerabilities privately according to [SECURITY.md](SECURITY.md).
