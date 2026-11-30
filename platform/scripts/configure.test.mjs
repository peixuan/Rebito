import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { expect, it } from "vitest";

it("configures direct and Compose connections with the same private application credential", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "rebito-config-"));
  try {
    const run = () =>
      spawnSync(process.execPath, [fileURLToPath(new URL("./configure.mjs", import.meta.url))], {
        cwd,
        encoding: "utf8",
      });
    const first = run();
    expect(first.status).toBe(0);
    const path = join(cwd, ".env");
    const text = await readFile(path, "utf8");
    const settings = parseEnv(text);
    const url = new URL(settings.DATABASE_URL);
    expect([url.username, url.hostname, url.port, url.pathname]).toEqual([
      "retro",
      "127.0.0.1",
      "5432",
      "/retro",
    ]);
    expect(url.password).toMatch(/^[a-f0-9]{64}$/);
    expect(url.password).toBe(settings.DATABASE_PASSWORD);
    expect(new Set([url.password, settings.AUTH_SECRET, settings.POSTGRES_PASSWORD]).size).toBe(3);
    expect(first.stdout + first.stderr).not.toContain(url.password);
    expect(run().status).toBe(1);
    expect(await readFile(path, "utf8")).toBe(text);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});
