import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { unzipSync } from "fflate";
import { expect, it } from "vitest";

it("packages reproducible DOS text without embedding progress or overwriting a file", async () => {
  const directory = await mkdtemp(join(tmpdir(), "rebito-ferry-"));
  const build = (file) => promisify(execFile)(process.execPath, ["examples/ferry/build.mjs", file]);
  const first = join(directory, "first.zip");
  const second = join(directory, "second.zip");
  try {
    await Promise.all([build(first), build(second)]);
    const archive = await readFile(first);
    expect(await readFile(second)).toEqual(archive);
    const files = unzipSync(archive);
    expect(Object.keys(files).sort()).toEqual(["EAST.BAT", "FERRY.BAT", "RIVER.TXT", "WEST.BAT"]);
    for (const contents of Object.values(files)) {
      expect(Buffer.from(contents).toString("ascii").split("\r\n").join("")).not.toMatch(/[\r\n]/);
    }
    await expect(build(first)).rejects.toMatchObject({ code: 1 });
    expect(await readFile(first)).toEqual(archive);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
