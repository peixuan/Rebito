import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

export const embeddedDosVariant = "rebito-audio100-embedded-input-v2";

const bundleCall = 'null==(n=navigator.keyboard)||n.lock(["KeyW","Escape"])';
const sourceCall = '(navigator as any).keyboard?.lock(["KeyW", "Escape"]);';
const sourcePath = "../src/main.tsx";

function replaceLock(text, call, replacement) {
  if (typeof text !== "string" || text.split(call).length !== 2)
    throw new Error("Pinned DOS keyboard lock changed");
  // Keep the source map's original line and column offsets.
  return text.replace(call, replacement.padEnd(call.length));
}

/** Rebito embeds js-dos in a frame, where the browser rejects OS keyboard locks. */
export async function installEmbeddedDosInput(directory) {
  const path = join(directory, "js-dos.js");
  const [script, sourceMap] = await Promise.all([
    readFile(path, "utf8"),
    readFile(`${path}.map`, "utf8"),
  ]);
  const map = JSON.parse(sourceMap);
  const index = map.sources.indexOf(sourcePath);
  if (index < 0 || map.sources.lastIndexOf(sourcePath) !== index)
    throw new Error("Pinned DOS keyboard source map changed");
  const embedded = replaceLock(script, bundleCall, "void 0");
  map.sourcesContent[index] = replaceLock(
    map.sourcesContent[index],
    sourceCall,
    "/* Embedded player uses focused canvas input. */",
  );
  await writeFile(path, embedded);
  await writeFile(`${path}.map`, JSON.stringify(map));
  await writeFile(
    join(directory, "KEYBOARD-MODIFICATION.txt"),
    [
      "Rebito modification, 2026-11-30: omit js-dos 8.5.3's OS keyboard-lock request in the embedded player.",
      "Focused canvas input still uses the original upstream event handlers.",
      "Modified preferred source: js-dos.js.map, ../src/main.tsx. Upstream notices still apply.",
      "Reproduce: platform/scripts/runtime-input.mjs via npm run runtimes.",
      `Runtime variant: ${embeddedDosVariant}.`,
      "",
    ].join("\n"),
  );
}
