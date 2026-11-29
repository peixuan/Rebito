import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { strToU8, zipSync } from "fflate";

const [, , destination, ...extra] = process.argv;
if (!destination || extra.length)
  throw new Error("Usage: node examples/ferry/build.mjs OUTPUT.zip");

const files = {};
for (const name of ["EAST.BAT", "FERRY.BAT", "RIVER.TXT", "WEST.BAT"]) {
  const source = await readFile(new URL(name, import.meta.url), "ascii");
  files[name] = strToU8(source.replace(/\r?\n/g, "\r\n"));
}
const archive = zipSync(files, { level: 6, mtime: new Date(2000, 0, 1) });
await writeFile(destination, archive, { flag: "wx" });
console.log(resolve(destination));
