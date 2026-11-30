import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { loadConfig } from "../../src/server/config.ts";
import { createPlatform } from "../../src/server/platform.ts";
import { testDatabase } from "../database.ts";

const origin = "http://localhost:3000";
const cores = [
  "runtimes/jsdos/emulators/worker.wasm",
  "runtimes/emulatorjs/data/cores/core-wasm.data",
  "runtimes/future/loader.js",
];
let directory: string;
let fixture: Awaited<ReturnType<typeof testDatabase>>;
let app: Awaited<ReturnType<typeof createPlatform>>;

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "rebito-web-"));
  const root = join(directory, "client");
  for (const name of [
    "index.html",
    "runtime.html",
    ".env",
    "assets/.env",
    "assets/app.js",
    "THIRD_PARTY_NOTICES.txt",
    "BROWSER_DEPENDENCIES.json",
    "runtimes/inventory.json",
    "runtimes/legal/license.txt",
    "runtimes/notices/core/LICENSE",
    ...cores,
  ]) {
    const file = join(root, name);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, name);
  }
  fixture = await testDatabase();
  app = await createPlatform(
    loadConfig({
      APP_ORIGIN: origin,
      AUTH_SECRET: randomBytes(32).toString("hex"),
      DATABASE_URL: "postgresql://unused/unused",
      ALLOW_REGISTRATION: "true",
      DATA_DIR: join(directory, "data"),
    }),
    fixture.database,
    root,
  );
});

afterAll(async () => {
  await app?.close();
  await fixture?.close();
  if (directory) await rm(directory, { recursive: true, force: true });
});

it("keeps the sign-in page, application assets and license materials public", async () => {
  const home = await app.inject("/");
  expect(home.body).toBe("index.html");
  expect(home.headers["content-security-policy"]).not.toContain("'unsafe-eval'");
  for (const name of [
    "assets/app.js",
    "THIRD_PARTY_NOTICES.txt",
    "BROWSER_DEPENDENCIES.json",
    "runtimes/inventory.json",
    "runtimes/legal/license.txt",
    "runtimes/notices/core/LICENSE",
  ]) {
    expect((await app.inject(`/${name}`)).body).toBe(name);
  }
  expect((await app.inject("/.env")).statusCode).toBe(404);
  expect((await app.inject("/assets/.env")).statusCode).toBe(403);
  expect((await app.inject("/api/unknown")).statusCode).toBe(404);
});

it("checks the player session before full, partial and conditional runtime downloads", async () => {
  const signup = await app.inject({
    method: "POST",
    url: "/api/auth/sign-up/email",
    headers: { origin },
    payload: { name: "Player", email: "player@example.test", password: "runtime-test-password" },
  });
  expect(signup.statusCode).toBe(200);
  const cookie = signup.cookies.map(({ name, value }) => `${name}=${value}`).join("; ");
  const paths = ["runtime.html", ...cores];
  for (const name of paths) {
    const url = `/${name}`;
    const allowed = await app.inject({ url, headers: { cookie } });
    expect(allowed.body).toBe(name);
    expect(allowed.headers["cache-control"]).toBe("no-store");
    if (name === "runtime.html") {
      expect(allowed.headers["content-security-policy"]).toContain("'unsafe-eval'");
      expect(allowed.headers["cross-origin-embedder-policy"]).toBe("require-corp");
    }
    const etag = String(allowed.headers.etag);
    expect(etag).not.toBe("undefined");
    expect((await app.inject({ url, headers: { cookie, "if-none-match": etag } })).statusCode).toBe(
      304,
    );
    const range = await app.inject({ url, headers: { cookie, range: "bytes=0-2" } });
    expect(range.statusCode).toBe(206);
    expect(range.body).toBe(name.slice(0, 3));
    for (const method of ["GET", "HEAD"] as const) {
      for (const headers of [{}, { range: "bytes=0-2" }, { "if-none-match": etag }]) {
        const denied = await app.inject({ method, url, headers });
        expect(denied.statusCode).toBe(401);
        expect(denied.headers["cache-control"]).toBe("no-store");
        expect(denied.headers.etag).toBeUndefined();
        expect(denied.headers["content-range"]).toBeUndefined();
        if (method === "GET") expect(denied.json()).toEqual({ error: "unauthenticated" });
        else expect(denied.body).toBe("");
      }
    }
  }
  expect(
    (await app.inject({ method: "POST", url: "/api/auth/sign-out", headers: { cookie, origin } }))
      .statusCode,
  ).toBe(200);
  for (const name of paths)
    expect((await app.inject({ url: `/${name}`, headers: { cookie } })).statusCode).toBe(401);
});
