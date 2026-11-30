import { randomBytes } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { LocalLibrary } from "../../src/library/catalog.ts";
import { loadConfig } from "../../src/server/config.ts";
import { createPlatform } from "../../src/server/platform.ts";
import { testDatabase } from "../database.ts";
import { seedLibrary } from "../library/fixture.ts";

it("verifies the library once at startup and refuses corrupt bytes on the next start", async () => {
  const fixture = await testDatabase();
  const directory = await mkdtemp(join(tmpdir(), "rebito-library-start-"));
  const config = loadConfig({
    APP_ORIGIN: "http://localhost:3000",
    AUTH_SECRET: randomBytes(32).toString("hex"),
    DATABASE_URL: "postgresql://unused/unused",
    DATA_DIR: directory,
  });
  const scans = vi.spyOn(LocalLibrary, "load");
  try {
    const { bytes } = await seedLibrary(directory);
    const app = await createPlatform(config, fixture.database);
    try {
      expect((await app.inject("/health/ready")).statusCode).toBe(200);
      expect(scans).toHaveBeenCalledTimes(1);
    } finally {
      await app.close();
    }
    await writeFile(join(directory, "library", "game.fixture"), Buffer.alloc(bytes.length));
    await expect(createPlatform(config, fixture.database)).rejects.toThrow("checksum mismatch");
  } finally {
    scans.mockRestore();
    await fixture.close();
    await rm(directory, { recursive: true, force: true });
  }
});
