import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import {
  type ArtifactRef,
  assertProgressManifest,
  type ProgressManifest,
} from "../domain/artifacts.ts";
import {
  type CustomSlotEdit,
  isConsoleRelease,
  numberedSlots,
  type SlotPublication,
  type SlotTarget,
} from "../domain/console-slots.ts";
import { consoleSaveFiles } from "../shared/save-compatibility.ts";
import { checkSlot, disposable, editCustomSlot, readSlots, writeSlot } from "./console-slots.ts";
import { dosReleasePattern, retireRevision } from "./dos-retention.ts";
import { type StorageLimits, storageLimitSchema, storageUsage } from "./limits.ts";
import { quotaSettings } from "./quota-settings.ts";
import { defaultSiteLimits, type SiteSaveLimits, siteUsage } from "./site-quota.ts";

export interface Profile {
  readonly id: string;
  readonly releaseId: string;
  readonly name: string;
  readonly headId: string | null;
}

export type RevisionSource = "game" | "editor" | "import" | "restore";
export interface Revision {
  readonly id: string;
  readonly profileId: string;
  readonly parentId: string | null;
  readonly source: RevisionSource;
  readonly manifest: ProgressManifest;
  readonly createdAt: Date;
  readonly protected: boolean;
  readonly slotManaged?: boolean;
}

export class ProgressError extends Error {
  readonly code:
    | "not_found"
    | "conflict"
    | "slot_changed"
    | "release_mismatch"
    | "quota_exceeded"
    | "site_quota_exceeded";
  constructor(code: ProgressError["code"]) {
    super(code);
    this.code = code;
  }
}

const profileColumns = 'id, release_id AS "releaseId", name, head_id AS "headId"';
const revisionColumns = `r.id, r.profile_id AS "profileId", r.parent_id AS "parentId",
  r.source, r.manifest, r.created_at AS "createdAt", r.protected, r.slot_managed AS "slotManaged"`;

/** The caller supplies a server-authenticated owner, never a submitted user identifier. */
export class RevisionRepository {
  private readonly database: Pool;
  readonly limits: StorageLimits;
  private readonly siteLimits: SiteSaveLimits;
  constructor(
    database: Pool,
    limits: StorageLimits = storageLimitSchema.parse({}),
    siteLimits = defaultSiteLimits,
  ) {
    this.siteLimits = siteLimits;
    this.database = database;
    this.limits = storageLimitSchema.parse(limits);
  }

  async create(
    owner: string,
    releaseId: string,
    name: string,
    creationKey?: string,
  ): Promise<Profile> {
    if (!/^[a-z0-9][a-z0-9._-]{0,95}$/.test(releaseId) || !name.trim() || name.length > 80) {
      throw new Error("Invalid profile");
    }
    return this.transaction(owner, async (client) => {
      if (creationKey) {
        // The owner's transaction lock serializes retries even at the profile limit.
        const existing = await client.query<Profile>(
          `SELECT ${profileColumns} FROM profiles WHERE owner_id=$1 AND creation_key=$2`,
          [owner, creationKey],
        );
        const profile = existing.rows[0];
        if (profile) {
          if (profile.releaseId !== releaseId || profile.name !== name.trim())
            throw new ProgressError("conflict");
          return profile;
        }
      }
      const { account } = await quotaSettings(client, this.limits, this.siteLimits);
      if ((await storageUsage(client, owner)).profiles >= account.profiles)
        throw new ProgressError("quota_exceeded");
      const result = await client.query<Profile>(
        `INSERT INTO profiles(id, owner_id, release_id, name, creation_key) VALUES ($1, $2, $3, $4, $5)
       RETURNING ${profileColumns}`,
        [randomUUID(), owner, releaseId, name.trim(), creationKey ?? null],
      );
      return result.rows[0] as Profile;
    });
  }

  slots(owner: string, profileId: string) {
    return readSlots(this.database, owner, profileId);
  }

  /** Resolve the selected revision and its slot in one read, even after reclamation. */
  async restoreManifest(owner: string, profileId: string, revisionId: string, slot?: SlotTarget) {
    const {
      rows: [row],
    } = await this.database.query<{
      release_id: string;
      manifest: ProgressManifest | null;
      selected_id: string | null;
      token: string | null;
    }>(
      `SELECT p.release_id, r.manifest, s.revision_id AS selected_id, s.token
       FROM profiles p LEFT JOIN revisions r ON r.profile_id=p.id AND r.id=$3
       LEFT JOIN console_slots s ON s.profile_id=p.id AND s.number=$4
       WHERE p.owner_id=$1 AND p.id=$2`,
      [owner, profileId, revisionId, slot?.number ?? null],
    );
    if (!row) throw new ProgressError("not_found");
    if (slot) {
      if (!isConsoleRelease(row.release_id)) throw new ProgressError("release_mismatch");
      if (row.token !== slot.expectedToken || row.selected_id !== revisionId)
        throw new ProgressError("slot_changed");
    }
    if (!row.manifest) throw new ProgressError("not_found");
    return row.manifest;
  }

  editSlot(owner: string, profileId: string, target: SlotTarget, edit: CustomSlotEdit) {
    return this.transaction(owner, (db) => editCustomSlot(db, owner, profileId, target, edit));
  }

  async usage(owner: string) {
    const { account } = await quotaSettings(this.database, this.limits, this.siteLimits);
    return { used: await storageUsage(this.database, owner), limits: account };
  }

  async assertCapacity(
    owner: string,
    profileId: string,
    base: string | null,
    manifest: ProgressManifest,
    slots?: SlotPublication,
  ) {
    await this.transaction(owner, async (client) => {
      const { site, bytes, count } = await this.checkPublication(
        client,
        owner,
        profileId,
        base,
        manifest,
        slots,
      );
      const used = await siteUsage(client);
      if (used.bytes + bytes > site.bytes || used.revisions + count > site.revisions)
        throw new ProgressError("site_quota_exceeded");
    });
  }

  /** Both preflight and commit check the same locked head and its net quota cost. */
  private async checkPublication(
    database: PoolClient,
    owner: string,
    profileId: string,
    base: string | null,
    manifest: ProgressManifest,
    slots?: SlotPublication,
  ) {
    const { account, site } = await quotaSettings(database, this.limits, this.siteLimits);
    const {
      rows: [profile],
    } = await database.query(
      `SELECT p.release_id, p.head_id, r.slot_managed,
        CASE WHEN p.head_id IS NOT NULL AND NOT r.protected AND p.release_id ~ $3
          THEN revision_bytes(r.manifest) END AS credit
       FROM profiles p LEFT JOIN revisions r ON r.id=p.head_id
       WHERE p.id=$1 AND p.owner_id=$2 FOR UPDATE OF p`,
      [profileId, owner, dosReleasePattern],
    );
    if (!profile) throw new ProgressError("not_found");
    if (profile.head_id !== base) throw new ProgressError("conflict");
    if (profile.release_id !== manifest.releaseId) throw new ProgressError("release_mismatch");
    const slot = slots?.write;
    const managed = slots !== undefined || Boolean(profile.slot_managed);
    if (managed && !isConsoleRelease(profile.release_id))
      throw new ProgressError("release_mismatch");
    if (
      slots?.restore &&
      (await checkSlot(database, profileId, slots.restore)) !== slots.restore.revisionId
    )
      throw new ProgressError("slot_changed");
    const previous = slot ? await checkSlot(database, profileId, slot) : undefined;
    if (managed)
      consoleSaveFiles(
        manifest.kind,
        manifest.artifacts,
        profile.release_id.startsWith("segacd-"),
        (file) => file.size,
      );
    if (slot) {
      const creatingCustom = slot.number > numberedSlots && !previous;
      if (
        creatingCustom !== (slot.name !== undefined) ||
        (slot.name !== undefined && (!slot.name.trim() || slot.name.length > 60))
      )
        throw new ProgressError("release_mismatch");
    }
    const replaced = managed
      ? await disposable(database, profileId, [base, previous], slot?.number)
      : base && profile.credit !== null
        ? [{ id: base, bytes: profile.credit }]
        : [];
    const bytes =
      manifest.artifacts.reduce((sum, file) => sum + file.size, 0) -
      replaced.reduce((sum, row) => sum + Number(row.bytes), 0);
    const count = 1 - replaced.length;
    const used = await storageUsage(database, owner);
    if (used.revisions + count > account.revisions || used.bytes + bytes > account.bytes)
      throw new ProgressError("quota_exceeded");
    return { site, bytes, count, replaced, managed };
  }

  /** Record candidates before disk I/O. Exclusive cleanup waits for live writers. */
  async trackPendingFiles(owner: string, artifacts: readonly ArtifactRef[]) {
    await this.database.query(
      `INSERT INTO history_cleanup(sha256, size, owner_id)
       SELECT DISTINCT sha256, size, $2 FROM jsonb_to_recordset($1) AS file(sha256 text, size bigint)
       ORDER BY sha256 ON CONFLICT (sha256) DO NOTHING`,
      [JSON.stringify(artifacts), owner],
    );
  }

  async list(owner: string): Promise<Profile[]> {
    const result = await this.database.query<Profile>(
      `SELECT ${profileColumns} FROM profiles WHERE owner_id = $1 ORDER BY created_at, id`,
      [owner],
    );
    return result.rows;
  }

  async history(owner: string, profileId: string, before?: string): Promise<Revision[]> {
    const profile = await this.database.query(
      "SELECT id FROM profiles WHERE owner_id=$1 AND id=$2",
      [owner, profileId],
    );
    if (!profile.rowCount) throw new ProgressError("not_found");
    if (before) {
      const cursor = await this.database.query(
        "SELECT id FROM revisions WHERE profile_id=$1 AND id=$2",
        [profileId, before],
      );
      if (!cursor.rowCount) throw new ProgressError("not_found");
    }
    // Compare in PostgreSQL: JavaScript dates lose sub-millisecond timestamp precision.
    const result = await this.database.query<Revision>(
      `SELECT ${revisionColumns} FROM revisions r WHERE r.profile_id=$1
       AND ($2::uuid IS NULL OR EXISTS (
         SELECT 1 FROM revisions cursor WHERE cursor.id=$2 AND cursor.profile_id=$1
         AND (r.created_at < cursor.created_at OR
           (r.created_at=cursor.created_at AND r.id>cursor.id))))
       ORDER BY r.created_at DESC, r.id LIMIT 100`,
      [profileId, before ?? null],
    );
    return result.rows;
  }

  async read(owner: string, revisionId: string): Promise<Revision> {
    const result = await this.database.query<Revision>(
      `SELECT ${revisionColumns} FROM revisions r JOIN profiles p ON p.id=r.profile_id
       WHERE p.owner_id=$1 AND r.id=$2`,
      [owner, revisionId],
    );
    const revision = result.rows[0];
    if (!revision) throw new ProgressError("not_found");
    return revision;
  }

  /** Protection changes neither the head nor save bytes; reject stale UI toggles. */
  async protect(owner: string, revisionId: string, expected: boolean, protectedPoint: boolean) {
    return this.transaction(owner, async (client) => {
      const result = await client.query<Revision>(
        `SELECT ${revisionColumns} FROM revisions r JOIN profiles p ON p.id=r.profile_id
         WHERE p.owner_id=$1 AND r.id=$2`,
        [owner, revisionId],
      );
      const revision = result.rows[0];
      if (!revision) throw new ProgressError("not_found");
      if (revision.slotManaged || revision.protected !== expected)
        throw new ProgressError("conflict");
      await client.query("UPDATE revisions SET protected=$1 WHERE id=$2", [
        protectedPoint,
        revisionId,
      ]);
      return { ...revision, protected: protectedPoint };
    });
  }

  /** Blobs must already be durable. Row locking serializes updates to the same profile. */
  async publish(
    owner: string,
    profileId: string,
    base: string | null,
    manifest: ProgressManifest,
    source: RevisionSource,
    backup = false,
    slots?: SlotPublication,
  ): Promise<Revision> {
    assertProgressManifest(manifest);
    return this.transaction(owner, async (client) => {
      const { site, replaced, managed } = await this.checkPublication(
        client,
        owner,
        profileId,
        base,
        manifest,
        slots,
      );
      const slot = slots?.write;
      if (managed && backup) throw new ProgressError("release_mismatch");
      const id = randomUUID();
      const result = await client.query<Revision>(
        `INSERT INTO revisions AS r(id, profile_id, parent_id, source, manifest, protected, slot_managed)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING ${revisionColumns}`,
        [id, profileId, base, source, JSON.stringify(manifest), backup, managed],
      );
      await client.query("UPDATE profiles SET head_id=$1 WHERE id=$2", [id, profileId]);
      if (slot) await writeSlot(client, profileId, slot.number, id, slot.name?.trim() ?? null);
      for (const row of replaced) await retireRevision(client, owner, row.id);
      const used = await siteUsage(client);
      if (used.bytes > site.bytes || used.revisions > site.revisions)
        throw new ProgressError("site_quota_exceeded");
      await client.query("DELETE FROM history_cleanup WHERE sha256 = ANY($1::text[])", [
        manifest.artifacts.map((artifact) => artifact.sha256),
      ]);
      // A publication receipt identifies the verified input for clients applying live edits.
      // A subsequent history read exposes the compacted chain of retained revisions.
      return { ...(result.rows[0] as Revision), parentId: base };
    });
  }

  private async transaction<T>(
    owner: string,
    action: (client: PoolClient) => Promise<T>,
  ): Promise<T> {
    const client = await this.database.connect();
    try {
      await client.query("BEGIN");
      // Serialize writes across all of this user's profiles, not just one head.
      const user = await client.query('SELECT id FROM "user" WHERE id=$1 FOR UPDATE', [owner]);
      if (!user.rowCount) throw new ProgressError("not_found");
      const result = await action(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
}
