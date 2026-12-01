import { createHash, randomUUID } from "node:crypto";
import { link, mkdir, open, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { type ArtifactRef, progressLimits } from "../domain/artifacts.ts";
import { DiskCapacity } from "./capacity.ts";
import { syncDirectory } from "./files.ts";

export type BlobRef = Pick<ArtifactRef, "sha256" | "size">;

/** Private content-addressed storage. Authorization belongs to the revision service. */
export class LocalBlobStore {
  private readonly root: string;
  private readonly capacity: DiskCapacity;
  constructor(root: string, minimumFreeBytes?: number) {
    this.root = root;
    this.capacity = new DiskCapacity(minimumFreeBytes);
  }

  async put(bytes: Uint8Array): Promise<BlobRef> {
    if (bytes.byteLength > progressLimits.bytes) throw new Error("Blob exceeds storage limit");
    // Copy the input so a caller cannot change it between hashing and writing.
    const content = Buffer.from(bytes);
    const sha256 = createHash("sha256").update(content).digest("hex");
    const reference = { sha256, size: content.byteLength };
    let stored = false;
    try {
      await this.read(reference);
      stored = true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      await mkdir(this.root, { recursive: true, mode: 0o700 });
    }
    return this.capacity.write(this.root, stored ? 0 : content.byteLength, async () => {
      if (!stored) await this.persist(content, sha256);
      // A concurrent writer may have just linked the verified object.
      await syncDirectory(this.root);
      return reference;
    });
  }

  private async persist(content: Buffer, sha256: string): Promise<void> {
    const temporary = join(this.root, `${randomUUID()}.tmp`);
    try {
      const handle = await open(temporary, "wx", 0o600);
      try {
        await handle.writeFile(content);
        await handle.sync();
      } finally {
        await handle.close();
      }
      // Publish without replacing an existing object, including concurrent writers.
      try {
        await link(temporary, this.path(sha256));
      } catch (error) {
        if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error;
        await this.read({ sha256, size: content.byteLength });
      }
    } finally {
      await rm(temporary, { force: true });
    }
  }

  async read(reference: BlobRef): Promise<Uint8Array> {
    const bytes = await readFile(this.path(reference.sha256));
    if (
      bytes.byteLength !== reference.size ||
      createHash("sha256").update(bytes).digest("hex") !== reference.sha256
    ) {
      throw new Error("Stored blob failed integrity verification");
    }
    return bytes;
  }

  private path(sha256: string): string {
    if (!/^[a-f0-9]{64}$/.test(sha256)) throw new Error("Invalid blob digest");
    return join(this.root, sha256);
  }
}
