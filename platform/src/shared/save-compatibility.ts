import type { ProgressKind, RuntimeIdentity } from "../domain/artifacts.ts";
import { MessageError, message } from "./messages.ts";

export class SaveCompatibilityError extends MessageError {}

/** Reject a snapshot from a different build before replacing the resume point. */
export function assertSnapshotRuntime(saved: RuntimeIdentity | undefined, player: RuntimeIdentity) {
  if (
    !saved ||
    saved.adapter !== player.adapter ||
    saved.core !== player.core ||
    saved.version !== player.version
  )
    throw new SaveCompatibilityError(message("runtime.snapshotMismatch"));
}

/** Storage and playback must agree about which files the console adapter will consume. */
export function consoleSaveFiles<T extends { name: string }>(
  kind: ProgressKind,
  files: readonly T[],
  megaCd: boolean,
  size: (file: T) => number,
) {
  if (kind === "filesystem") throw new SaveCompatibilityError(message("runtime.consoleSaveType"));
  const native = kind === "game-save" ? files[0] : files.find((file) => file.name === "save.srm");
  if (kind === "game-save" && (files.length !== 1 || !native || !size(native)))
    throw new SaveCompatibilityError(message("runtime.nativeSaveRequired"));
  if (megaCd && native && size(native) !== 72 * 1024)
    throw new SaveCompatibilityError(message("runtime.megaCdSave"));
  const state =
    kind === "snapshot" ? files.find((file) => file.name === "__runtime/state.bin") : undefined;
  if (kind === "snapshot" && (!state || !size(state)))
    throw new SaveCompatibilityError(message("runtime.snapshotMissing"));
  return { native, state };
}
