import type { LibraryEntry } from "./catalog.ts";
import { type GameUploadSettings, gameUploadSchema } from "./upload-settings.ts";

/** Only recognize our simple launch sequence; do not guess complex legacy scripts. */
export function parseDosLaunch(
  configuration: string,
  entry: Pick<LibraryEntry, "title" | "system" | "saveFiles">,
): GameUploadSettings | null {
  const lines = configuration
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"));
  const start = lines.findIndex((line) => line.toLowerCase() === "[autoexec]");
  if (start < 0) return null;
  // Only offer the form when it can represent every active directive.
  const prefix = lines.slice(0, start);
  if (prefix.length && prefix.shift()?.toLowerCase() !== "[cpu]") return null;
  const cycles = prefix[0]?.match(/^cycles\s*=\s*(\S+)$/i)?.[1];
  if (prefix.length && (prefix.length !== 1 || !cycles)) return null;
  const commands = lines.slice(start + 1);
  if (
    commands.length < 3 ||
    !/^mount c \.$/i.test(commands.shift() ?? "") ||
    !/^c:$/i.test(commands.shift() ?? "")
  )
    return null;
  let directory = "";
  if (/^cd /i.test(commands[0] ?? ""))
    directory = `${commands.shift()?.slice(3).replaceAll("\\", "/")}/`;
  if (commands.length !== 1) return null;
  const [executable, ...args] = (commands[0] ?? "").split(/\s+/);
  const parsed = gameUploadSchema.safeParse({
    title: entry.title,
    system: entry.system,
    saveFiles: entry.saveFiles,
    executable: directory + executable,
    arguments: args.join(" "),
    cycles: cycles?.toLowerCase() ?? "auto",
  });
  return parsed.success ? parsed.data : null;
}
