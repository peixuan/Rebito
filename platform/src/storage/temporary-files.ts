import { lstat, readdir, realpath } from "node:fs/promises";
import { join } from "node:path";
import { readCatalog } from "../library/transaction.ts";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function temporary(name: string, suffix = ".tmp") {
  return name.endsWith(suffix) && uuid.test(name.slice(0, -suffix.length));
}

async function names(directory: string) {
  try {
    if (!(await lstat(directory)).isDirectory()) throw new Error("Unexpected cleanup directory");
    return await readdir(directory);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return [];
  }
}

/** Hold the offline lease through discovery and deletion. Catalog paths may use legacy names. */
export async function abandonedFiles(directory: string, references: ReadonlyMap<string, number>) {
  const blobs = join(directory, "blobs");
  const candidates = (await names(blobs))
    .filter((name) => temporary(name) || (/^[a-f0-9]{64}$/.test(name) && !references.has(name)))
    .map((name) => join(blobs, name));

  const library = join(directory, "library");
  const staging = join(library, ".uploads");
  const writes = [
    ...(await names(staging)).filter((name) => temporary(name)).map((name) => join(staging, name)),
    ...(await names(library))
      .filter((name) => temporary(name) || temporary(name, ".json.tmp"))
      .map((name) => join(library, name)),
  ];
  if (!writes.length) return candidates;
  const { games } = await readCatalog(library);
  const published = new Set<string>();
  // A legacy catalog may spell a path differently on a case-insensitive volume.
  const pathKey = (path: string) => path.normalize("NFC").toLowerCase();
  for (const entry of games) published.add(pathKey(await realpath(join(library, entry.file))));
  for (const path of writes) {
    if (!published.has(pathKey(await realpath(path)))) candidates.push(path);
  }
  return candidates;
}
