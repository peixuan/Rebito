import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import {
  type ConsoleSlot,
  type CustomSlotEdit,
  customSlots,
  isConsoleRelease,
  numberedSlots,
  type SlotTarget,
} from "../domain/console-slots.ts";
import { retireRevision } from "./dos-retention.ts";
import { ProgressError } from "./revisions.ts";

type Reader = Pick<Pool, "query">;
async function consoleProfile(db: Reader, owner: string, profileId: string) {
  const {
    rows: [profile],
  } = await db.query("SELECT release_id, head_id FROM profiles WHERE id=$1 AND owner_id=$2", [
    profileId,
    owner,
  ]);
  if (!profile) throw new ProgressError("not_found");
  if (!isConsoleRelease(profile.release_id)) throw new ProgressError("release_mismatch");
  return profile;
}

export async function readSlots(
  db: Reader,
  owner: string,
  profileId: string,
): Promise<ConsoleSlot[]> {
  await consoleProfile(db, owner, profileId);
  const { rows } = await db.query<ConsoleSlot>(
    `SELECT s.number,s.name,s.token,s.revision_id AS "revisionId",r.created_at AS "savedAt"
     FROM console_slots s JOIN revisions r ON s.revision_id=r.id
     WHERE s.profile_id=$1 ORDER BY s.number`,
    [profileId],
  );
  return rows;
}

/** Called under the owner's write lock. A new token distinguishes a reused slot. */
export async function checkSlot(db: PoolClient, profileId: string, target: SlotTarget) {
  if (
    !Number.isInteger(target.number) ||
    target.number < 1 ||
    target.number > numberedSlots + customSlots
  )
    throw new ProgressError("release_mismatch");
  const {
    rows: [slot],
  } = await db.query(
    "SELECT revision_id, token FROM console_slots WHERE profile_id=$1 AND number=$2",
    [profileId, target.number],
  );
  if ((slot?.token ?? null) !== target.expectedToken) throw new ProgressError("slot_changed");
  return slot?.revision_id as string | undefined;
}

export async function writeSlot(
  db: PoolClient,
  profileId: string,
  number: number,
  revisionId: string,
  name: string | null,
) {
  await db.query(
    `INSERT INTO console_slots(profile_id,number,revision_id,name,token)
    VALUES ($1,$2,$3,COALESCE($4,(SELECT name FROM console_slots WHERE profile_id=$1 AND number=$2)),$5)
    ON CONFLICT (profile_id,number) DO UPDATE SET revision_id=excluded.revision_id,token=excluded.token,name=excluded.name`,
    [profileId, number, revisionId, name, randomUUID()],
  );
}

/** Only work created under the slot policy is eligible for replacement. */
export async function disposable(
  db: PoolClient,
  profileId: string,
  ids: (string | undefined | null)[],
  replacing?: number,
) {
  const { rows } = await db.query<{ id: string; bytes: string }>(
    `SELECT r.id,revision_bytes(r.manifest) AS bytes FROM revisions r
     WHERE r.profile_id=$1 AND r.id=ANY($2::uuid[]) AND r.slot_managed AND NOT r.protected
     AND NOT EXISTS (SELECT 1 FROM console_slots s WHERE s.revision_id=r.id AND s.number IS DISTINCT FROM $3::smallint)`,
    [profileId, ids.filter(Boolean), replacing ?? null],
  );
  return rows;
}

export async function editCustomSlot(
  db: PoolClient,
  owner: string,
  profileId: string,
  target: SlotTarget,
  edit: CustomSlotEdit,
) {
  const profile = await consoleProfile(db, owner, profileId);
  const old = await checkSlot(db, profileId, target);
  if (target.number <= numberedSlots || (edit.action !== "copy" && !old))
    throw new ProgressError("release_mismatch");
  if (edit.action === "delete") {
    await db.query("DELETE FROM console_slots WHERE profile_id=$1 AND number=$2", [
      profileId,
      target.number,
    ]);
  } else {
    const name = edit.name.trim();
    if (!name || name.length > 60) throw new ProgressError("release_mismatch");
    const revision = edit.action === "copy" ? edit.revisionId : old;
    if (
      !revision ||
      !(
        await db.query("SELECT id FROM revisions WHERE profile_id=$1 AND id=$2", [
          profileId,
          revision,
        ])
      ).rowCount
    )
      throw new ProgressError("not_found");
    await writeSlot(db, profileId, target.number, revision, name);
  }
  if (old && old !== profile.head_id && (await disposable(db, profileId, [old])).length)
    await retireRevision(db, owner, old);
}
