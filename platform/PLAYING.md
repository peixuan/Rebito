# Playing and keeping progress

A library entry is shared with everyone who can sign in. A **profile** belongs to
one player and one game release. Create another profile to try a different route
or start over. In-game save slots belong to the profile.

## Start a game

1. Sign in. Choose a platform on the left, or use the platform selector on a
   narrow screen. Search by game title.
2. Select the game, enter a profile name and choose **Create profile**.
   Select the profile's name to open it.
3. Choose **Start game**. During loading, **Stop game** cancels the download and lets you start again.
   Once the picture appears, click or tap the display
   to give it keyboard focus. On a touch device, expand **DOS keyboard** to
   type commands or **Touch controller** for directional and action buttons.
4. For consoles, **Keyboard and controller buttons** shows the actual mapping
   for player one. For DOS, controls are set by the game. **Relative mouse**
   is available for games that expect captured movement; press Esc to release it.

To try these steps on an empty installation, ask the administrator to add
[Rebito Ferry](examples/ferry/README.md). Its four source files are included here.

<img src="https://github.com/peixuan/Rebito/releases/download/docs-images-2026-11-30/touch-keyboard.png" width="322" alt="The running ferry demo above an expanded DOS keyboard with letters, backspace, Enter and modifier keys on a phone-sized display">

## Save, stop and resume

| What you are playing                | What to do before leaving                                                                                                                                                                       |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DOS                                 | Use the game's own save command first. Rebito checks the configured files about every 30 seconds. **Synchronize and refresh** captures changes now. **Stop game** waits for the save to finish. |
| A console with battery-backed saves | Save in the game, then choose **Save to account** or **Stop game**. The capture can contain both the native save and the running emulator state.                                                |
| A console without a native save     | Use **Save to account** to capture the running state. Resume with the same game release and a compatible emulator version.                                                                      |

Open the same profile to continue on another device. Wait for synchronization to
finish on the first device before opening it on the second. For DOS, resuming
relaunches the game with its saved files. Use the game's own load menu when it
does not automatically load a slot.

## Keep a point you can return to

- **DOS** keeps one current save per profile, including its configured files
  and in-game slots. Choose **Back up current game** while playing, or **Back up
  this cloud save** in history, before an import or a change you may want to undo.
- **Consoles** have ten numbered slots in each profile. Select a slot and use
  **Save to account** to fill or replace it. **Load slot** restores its native
  saves and captured emulator state. Confirming a load replaces current play.
- **Save as…** keeps the selected save or captures the running game directly into
  one of five extra named slots. Choose **Last resume point** to keep the working
  save, including when all ten numbered slots are occupied.
  You can load, overwrite, rename or delete a custom save. A copy initially
  shares the original data and survives overwriting the original slot.
- Importing a console save asks before replacing an existing resume point. To keep
  that point, cancel and use **Save as…** first. Saves in slots remain available.
- Stopping or synchronizing a console updates its separate resume point.
  **Start game** continues from that point. Earlier saves created before slots
  were introduced remain in **Revision history** under their existing policy.
- In **Revision history**, choose **Restore this revision** to make it current.
  In a stopped game, individual file links download the saved bytes. A native
  save is usually more portable across emulator upgrades than a snapshot.
- The library's **×** beside a profile opens a deletion preview. Check the game,
  profile and revision count before confirming. This deletes that profile's
  progress for your account. Other players' profiles and the shared game stay available.

## When saving stops

If another device has advanced the same profile, Rebito pauses the local game.
Choose **Save local progress as a new profile** to keep both versions. **Discard
local progress** asks for confirmation and keeps the newer cloud version. Rebito
cannot automatically merge two game states.

If a network or capacity error interrupts a save, keep the tab open. Reconnect
or make space, then retry in the same workspace. An already running game may
keep executing after a disconnection, but a failed synchronization can pause it.
Starting a game requires access to its assets and profile. Closing the tab,
reloading, or losing power can lose progress since the last successful upload.

If storage is full, back up any files you want to keep, review removable history
or delete an unused profile. The library meters track your account. An administrator
can check the separate site-wide limit and the host's free disk space.

## Editing a game

An administrator can associate a supported game release with a game-specific editor.
For DOS, synchronize the game's latest native save before editing, then reload
that slot inside the game. For a supported console memory editor, use **Capture
for editing**, review the proposed changes, apply them and resume the game.
A fresh capture is needed for another editing session.

The [editor guide](EDITORS.md) lists the supported versions and affected data.
The independent [NES live editor](NES-CHEATS.md) handles cartridge presets,
memory searches and Game Genie codes during play. For the precise behavior of
conflicts, retries and paused games, see [synchronization](SYNCHRONIZATION.md).
