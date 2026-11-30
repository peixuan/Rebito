# Screenshots

The illustrated README and player guide show the English interface of a local
Rebito instance. **River Guide** is a fictional account. The library and saves
were created specifically for these examples. Chrome 158.0.8127.88 on Windows
captured the page area at a device scale factor of 1.

| Image | What it shows | CSS viewport |
| --- | --- | --- |
| `library.png` | Three project-authored programs and the selected ferry profile | 1180 × 750 |
| `player.png` | The original ferry demo running in DOSBox, with its current landing and save controls | 1180 × 750 |
| `touch-keyboard.png` | The same game in a touch-enabled Chrome viewport, with the DOS keyboard open | 430 × 980 |

## Where the visible material comes from

- The original program, text and ASCII river scene are in [Rebito Ferry](../../platform/examples/ferry).
  The two other entries are Rebito test programs, generated from the
  [NES cartridge fixture](../../platform/tests/library/nes-fixture.ts) and
  [Game Boy memory fixture](../../platform/tests/library/handheld-fixtures.ts).
- The illustrated header is [CreekMark](../../platform/client/CreekMark.vue).
  Each library cover is the default [GameCover](../../platform/client/GameCover.vue)
  illustration for its medium. No box covers, game manuals, vendor firmware,
  commercial gameplay, publisher logos or external images were used.
- The application uses ordinary system fonts and the emulator renders the DOS
  terminal. English platform names identify compatible hardware. Original project
  material has the [project license](../../LICENSE). The [license inventory](../platform/LICENSING.md)
  explains the separate handling of third-party components.

## Recreate the views

1. Start a clean local instance with a disposable database, name the administrator
   **River Guide** and follow the [ferry walkthrough](../../platform/examples/ferry/README.md).
   Use **River crossing** as the profile name.
2. For the other two cards, start `node` from `platform/` and paste the
   commands below into its prompt. Each writes to a new file. Upload the
   generated fixtures as **Cartridge RAM Study** (FC)
   and **Pocket Memory Study** (GB). Keep both default covers.
3. Choose English and **Day view**. Use a browser at 100% zoom and device scale
   factor 1. Open the profile and start the game. The player image shows the
   first visit to West landing. The library image was taken after a crossing,
   **Back up current game**, and **Stop game**. Its two revisions are the current
   DOS save and that manual backup.
4. For the phone view, use a touch-enabled 430 × 980 viewport, open the same
   profile and expand **DOS keyboard**. The captured phone view is browser
   emulation, not a photograph of a physical device.

```js
const { writeFile } = await import("node:fs/promises");
const { nesFixture } = await import("./tests/library/nes-fixture.ts");
const { gbFixture } = await import("./tests/library/handheld-fixtures.ts");
await writeFile("study.nes", nesFixture(), { flag: "wx" });
await writeFile("pocket.gb", gbFixture(), { flag: "wx" });
```

Use fresh fictional data for replacements. Inspect every visible pixel, including
account names, filenames and any game or browser overlays. Capture just the page.
Do not attach an entire browser recording or session export. Generated game files,
save files and build output stay outside Git.

## Verify a copy

Download the three PNGs from the [documentation image release](https://github.com/peixuan/Rebito/releases/tag/docs-images-2026-11-30).
The README and player guide use the same files. Publish a new dated image set
and update the links when replacing a capture so earlier documentation still
shows the version it describes.

The reviewed PNGs contain no text or location metadata. From the image directory,
compare `sha256sum *.png` or PowerShell's `Get-FileHash *.png` with these values.
Font rendering and the date displayed in the library can vary on another machine.

```text
a07f3fda6960b939d7c06be99ba96ef13316c4d0c806ace0bfbf3d8497d527d1  library.png
a2d351f186d6c6c2e1802f81b42f7f5a64b9d906c432a32bd38b0f127ee13ffd  player.png
b94277e196abec6d90466fed847a59cce0ebb3c0a8c11289199fc2d2ab6c41f2  touch-keyboard.png
```
