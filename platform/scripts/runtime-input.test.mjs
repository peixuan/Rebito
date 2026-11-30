import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { installEmbeddedDosInput } from "./runtime-input.mjs";

it("rejects an unrecognized keyboard source before changing the bundle", async () => {
  const directory = await mkdtemp(join(tmpdir(), "rebito-input-"));
  const path = join(directory, "js-dos.js");
  const call = 'null==(n=navigator.keyboard)||n.lock(["KeyW","Escape"])';
  try {
    await writeFile(path, call);
    await writeFile(
      `${path}.map`,
      JSON.stringify({
        sources: ["../src/main.tsx"],
        sourcesContent: ["new upstream implementation"],
      }),
    );
    await expect(installEmbeddedDosInput(directory)).rejects.toThrow("keyboard lock changed");
    expect(await readFile(path, "utf8")).toBe(call);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
