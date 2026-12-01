import { systemIds } from "./systems.ts";

export const numberedSlots = 10;
export const customSlots = 5;
export interface SlotTarget {
  number: number;
  expectedToken: string | null;
}
export type CustomSlotEdit =
  | { action: "copy"; revisionId: string; name: string }
  | { action: "rename"; name: string }
  | { action: "delete" };

export interface SlotWrite extends SlotTarget {
  name?: string;
}
export interface SlotPublication {
  write?: SlotWrite;
  restore?: SlotTarget & { revisionId: string };
}
export interface ConsoleSlot {
  number: number;
  name: string | null;
  token: string;
  revisionId: string;
  savedAt: Date;
}

export function isConsoleRelease(release: string) {
  return systemIds.some(
    (system) =>
      system !== "dos" &&
      release.startsWith(`${system}-`) &&
      /^[a-f0-9]{64}$/.test(release.slice(system.length + 1)),
  );
}
