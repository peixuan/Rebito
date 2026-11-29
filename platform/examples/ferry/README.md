# Rebito Ferry

A small text-mode river crossing for trying the DOS player and verifying a saved
round trip. All four source files here are original Rebito material under the
[project license](../../../LICENSE). The boat and scenery are drawn with ASCII
characters. The demo uses the DOS commands supplied by the emulator.

From `platform/`, install dependencies with `npm ci --ignore-scripts`, then run:

```sh
node examples/ferry/build.mjs ferry.zip
```

The output path must be new. The ZIP contains just the four text files at its
root; the script converts line endings for DOS. Keep generated ZIPs outside Git.

1. Sign in as an administrator, open **Game management**, and enter **Rebito Ferry**.
2. Select **DOS**, choose the ZIP, and set **Launch executable** to `FERRY.BAT`.
   Enter `BANK.TXT` under **Save files to synchronize**. Leave the save editor
   unassigned and publish.
3. In the library, select the game, create a profile, open it and start the game.
   The first screen shows **West landing**. Click the game display, type
   `EAST` and press Enter. The recorded landing changes to **East landing**.
4. Choose **Stop game**, wait for the save to finish, then reload the page.
   Open the same profile and start again. **East landing** should still be
   visible. Type `WEST` and press Enter to sail back.
