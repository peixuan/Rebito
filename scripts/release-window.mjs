import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const revision = /^[0-9a-f]{40}$/;

/** Read only the public revision. Never forward GitHub credentials or follow redirects. */
async function readJson(request, address, headers = {}) {
  const response = await request(address, {
    headers,
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok || !response.body) throw new Error("Unavailable release evidence");
  const chunks = [];
  let bytes = 0;
  for await (const chunk of response.body) {
    bytes += chunk.length;
    if (bytes > 128 * 1024) throw new Error("Oversized release evidence");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function sessionUrl(origin) {
  const url = new URL(origin);
  if (url.protocol !== "https:" || url.origin !== origin) throw new Error("Invalid site origin");
  return new URL("/api/session", url).href;
}

/** Regulate updates to main. Only the host deployer can authorize a cutover. */
export async function waitForWindow(env, request = fetch, sleep = delay, attempts = 300) {
  const { GITHUB_REPOSITORY: repo, GITHUB_SHA: candidate, GH_TOKEN: token } = env;
  if (!token || !/^[\w.-]+\/[\w.-]+$/.test(repo) || !revision.test(candidate)) {
    throw new Error("Missing release context");
  }
  const session = sessionUrl(env.REBITO_RELEASE_ORIGIN);
  async function main() {
    const branch = await readJson(request, `https://api.github.com/repos/${repo}/branches/main`, {
      Authorization: `Bearer ${token}`,
    });
    const sha = branch.commit?.sha;
    if (branch.name !== "main" || branch.protected !== true || !revision.test(sha)) {
      throw new Error("Expected a protected main revision");
    }
    return sha;
  }

  for (let attempt = 0; attempt < attempts; attempt++) {
    if (attempt > 0) await sleep(60_000);
    try {
      const base = await main();
      const repair = env.REBITO_RELEASE_REPAIR === `${base}:${candidate}`;
      const deployed = repair ? null : await readJson(request, session);
      if (
        (repair ||
          (deployed.user === null &&
            deployed.sourceUrl === `https://github.com/${repo}/tree/${base}`)) &&
        (await main()) === base
      ) {
        return repair ? "Waiting waived for this repair pair" : "Protected main is live";
      }
    } catch {
      // Errors can include the private origin. A failed probe grants no permission.
    }
    if (attempt % 10 === 0) console.log("Waiting for publication of protected main");
  }
  throw new Error("Release window unavailable");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    console.log(await waitForWindow(process.env));
  } catch {
    console.error("Release window closed. Check the deployment and repository configuration.");
    process.exitCode = 1;
  }
}
