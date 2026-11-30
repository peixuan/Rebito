# Windows 95/98/ME in a browser

Rebito currently cannot launch a Win9x game through its library. The DOS player
uses ordinary DOSBox. The project retains the DOSBox-X worker and WASM, but has
no Windows guest configuration, hard-disk upload, private disk revisions or
supported game list. Uploading a Windows executable as a DOS game does not
install Windows.

## What works in the pinned build

A local Chromium run used the shipped js-dos 8.5.3 / emulators 8.5.2 DOSBox-X
worker with its browser sandbox enabled. An original batch wrote a marker into
a DOS file. A separate original boot sector ran from a 1.44 MiB floppy, wrote a
marker to its second sector, read it back through the emulated BIOS and displayed
green. A fresh worker booted the original image with that one 512-byte sector
replaced. It recognized the saved marker before writing and displayed blue.

The test transferred this sector explicitly. It did not measure hard-disk
streaming, Windows performance, or prove that the current DOS autosave captures
mounted disk writes. No Windows media, drivers or commercial game were used.

## Recommended first target

Start with **one Windows 98 SE, 2D, keyboard/mouse game** on desktop Chromium.
Use installation media and a game the operator has permission to use for that
deployment. Validate the installed game's actual audio, input, frame pacing and
save/load. Upstream documents Win9x in the DOSBox-X backend and installation on
a virtual hard disk. Desktop DOSBox-X options and host graphics acceleration
need separate verification in the pinned browser build. Consider v86 if the
first target requires hardware or disk access that DOSBox-X cannot provide.
[Browser backend](https://js-dos.com/dosbox-x.html) ·
[Windows 98 installation](https://dosbox-x.com/wiki/Guide:Installing-Windows-98) ·
[v86 hardware and supported guests](https://github.com/copy/v86)

Browser execution keeps emulation on the player's device. On a small host, the
first disk download, concurrent transfers and private disk writes are the main
server costs to measure. Test actual startup time on a cold and warm cache and
actual memory and audio performance on a modest laptop. Evaluate touch devices
and games requiring 3D acceleration separately. A successful desktop boot gives
no mobile, Direct3D, NT or XP compatibility guarantee.

## Private disks and acceptance

1. Give Windows releases their own runtime identity. Install the guest and game
   once into an immutable, digest-identified base disk. Serve authorized base
   blocks on demand if the chosen adapter can do so. Keep OS, drivers, keys and
   game media outside the repository and release attachments.
2. Record changed disk blocks for each private profile. Verify a quiescent
   flush or a confirmed guest shutdown before publishing. A checkpoint identifies
   the base disk, layout and parent revision. Keep an unsynchronized local copy
   on interruption and offer the existing conflict-recovery choices.
3. Charge changed blocks and backups to quota; reuse unchanged blocks. Verify
   that two players can write the same guest sector independently, lose a
   connection during publication and restore their exact data after a fresh boot.
   Measure changed blocks during idle play as well as explicit in-game saves:
   a guest may update filesystem metadata or its swap file in the background.
4. Accept a title only after saving **inside the Windows game**, shutting down,
   restarting in another browser session and reading that save. Repeat with two
   accounts and a stale revision. Measure disk use over several sessions before
   enabling the platform for additional games.
