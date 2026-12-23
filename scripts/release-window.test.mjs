import assert from "node:assert/strict";
import { test } from "node:test";
import { waitForWindow } from "./release-window.mjs";

const sha = (n) => n.toString(16).padStart(40, "0");
const env = {
  GITHUB_REPOSITORY: "owner/project",
  GITHUB_SHA: sha(4),
  GH_TOKEN: "test-only",
  REBITO_RELEASE_ORIGIN: "https://site.example:62001",
};
const branch = (n) => ({ name: "main", protected: true, commit: { sha: sha(n) } });
const live = (n) => ({ user: null, sourceUrl: `https://github.com/owner/project/tree/${sha(n)}` });

function timeline(...replies) {
  const calls = [];
  const sleeps = [];
  async function request(url, options) {
    calls.push({ url, ...options });
    const reply = replies.shift();
    if (reply instanceof Error) throw reply;
    return reply instanceof Response ? reply : Response.json(reply);
  }
  return {
    calls,
    sleeps,
    wait: (attempts, overrides) =>
      waitForWindow({ ...env, ...overrides }, request, (ms) => sleeps.push(ms), attempts),
  };
}

test("a moving main must be live and stable across both protected branch reads", async () => {
  const gate = timeline(
    branch(1),
    live(0),
    branch(1),
    live(1),
    branch(2),
    branch(2),
    live(1),
    branch(2),
    live(2),
    branch(2),
  );
  assert.equal(await gate.wait(4), "Protected main is live");
  assert.deepEqual(gate.sleeps, [60000, 60000, 60000]);
  assert.equal(gate.calls.length, 10);
  for (const call of gate.calls) {
    assert.equal(call.redirect, "error");
    assert.equal(call.cache, "no-store");
    if (call.url === "https://site.example:62001/api/session") {
      assert.deepEqual(call.headers, {});
    } else {
      assert.equal(call.url, "https://api.github.com/repos/owner/project/branches/main");
      assert.equal(call.headers.Authorization, `Bearer ${env.GH_TOKEN}`);
    }
  }
});

test("a failed deployment cannot admit another ordinary update", async () => {
  const gate = timeline(branch(1), live(0), branch(1), live(0));
  await assert.rejects(gate.wait(2), /window unavailable/);
  assert.equal(gate.sleeps.length, 1);
});

test("only an exact base and candidate repair pair may skip the site wait", async () => {
  const repair = { REBITO_RELEASE_REPAIR: `${sha(1)}:${sha(4)}` };
  const allowed = timeline(branch(1), branch(1));
  assert.match(await allowed.wait(1, repair), /repair pair/);
  assert.equal(allowed.calls.length, 2);
  for (const gate of [
    timeline(branch(2), live(1)),
    timeline(branch(1), branch(2)),
    timeline({ ...branch(1), protected: false }, branch(1)),
  ]) {
    await assert.rejects(gate.wait(1, repair), /window unavailable/);
  }
  await assert.rejects(
    timeline(branch(1), live(0)).wait(1, { ...repair, GITHUB_SHA: sha(3) }),
    /window unavailable/,
  );
});

test("missing, redirected, oversized or unrelated evidence never opens a window", async () => {
  for (const invalid of [
    new Error("private connection diagnostic"),
    new Response("redirect", { status: 302 }),
    new Response("invalid JSON"),
    new Response(" ".repeat(131072) + JSON.stringify(live(1))),
    { ...live(1), sourceUrl: `https://github.com/other/project/tree/${sha(1)}` },
    { ...live(1), user: {} },
  ]) {
    const gate = timeline(branch(1), invalid, branch(1));
    await assert.rejects(gate.wait(1), /window unavailable/);
  }
});

test("insecure or malformed site origins are rejected before sending any request", async () => {
  for (const origin of [
    undefined,
    "http://site.example",
    "https://user@site.example",
    "https://site.example/path",
  ]) {
    const gate = timeline();
    await assert.rejects(gate.wait(1, { REBITO_RELEASE_ORIGIN: origin }));
    assert.equal(gate.calls.length, 0);
  }
});
