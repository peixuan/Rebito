import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { loadConfig } from "../../src/server/config.ts";
import { createPlatform } from "../../src/server/platform.ts";
import { testDatabase } from "../database.ts";

it("provisions players on a closed site and enforces live role changes in existing sessions", async () => {
  const fixture = await testDatabase();
  const dir = await mkdtemp(join(tmpdir(), "rebito-accounts-"));
  const origin = "http://localhost:3000";
  const root = {
    email: "owner@example.test",
    name: "Owner",
    password: randomBytes(20).toString("hex"),
  };
  const player = {
    email: "player@example.test",
    name: "Player",
    password: randomBytes(20).toString("hex"),
  };
  const config = loadConfig({
    APP_ORIGIN: origin,
    AUTH_SECRET: randomBytes(32).toString("hex"),
    DATABASE_URL: "postgresql://unused/unused",
    DATA_DIR: dir,
    INITIAL_ADMIN_EMAIL: root.email,
    INITIAL_ADMIN_PASSWORD: root.password,
  });
  let app = await createPlatform(config, fixture.database);
  const post = (url: string, payload: object, cookie = "", from = origin) =>
    app.inject({ method: "POST", url, payload, headers: { origin: from, cookie } });
  async function login(data: typeof root) {
    const result = await post("/api/auth/sign-in/email", {
      email: data.email,
      password: data.password,
    });
    expect(result.statusCode).toBe(200);
    return result.cookies.map(({ name, value }) => `${name}=${value}`).join("; ");
  }
  const access = (cookie: string) =>
    app.inject({ url: "/api/admin/save-quotas", headers: { cookie } });
  const session = async (cookie: string) =>
    (await app.inject({ url: "/api/session", headers: { cookie } })).json().user;
  const path = "/api/admin/accounts";
  const role = `${path}/role`;
  const lookup = `${path}/lookup`;
  try {
    expect((await post("/api/auth/sign-up/email", player)).statusCode).toBe(400);
    const owner = await login(root);
    expect((await post(path, player)).statusCode).toBe(401);
    expect((await post(path, player, owner, "https://outside.test")).statusCode).toBe(403);
    expect((await post(path, { ...player, administrator: true }, owner)).statusCode).toBe(400);
    const attempts = await Promise.all(Array.from({ length: 4 }, () => post(path, player, owner)));
    expect(attempts.map((r) => r.statusCode).sort()).toEqual([201, 409, 409, 409]);
    const created = attempts.find((r) => r.statusCode === 201);
    if (!created) throw new Error("Missing created account");
    expect(created.headers["set-cookie"]).toBeUndefined();
    const id = created.json().id;
    expect(
      (await post(path, { ...player, password: randomBytes(20).toString("hex") }, owner))
        .statusCode,
    ).toBe(409);
    const cookie = await login(player);
    expect((await access(cookie)).statusCode).toBe(403);
    const grant = { id, administrator: true };
    expect((await post(role, grant, cookie)).statusCode).toBe(403);
    expect((await post(lookup, { email: root.email }, cookie)).statusCode).toBe(403);
    expect((await post(lookup, { email: player.email.toUpperCase() }, owner)).json()).toEqual({
      id,
      name: player.name,
      email: player.email,
      administrator: false,
      fixed: false,
    });
    expect((await post(role, grant, owner)).statusCode).toBe(200);
    expect((await session(cookie)).admin).toBe(true);
    expect((await access(cookie)).statusCode).toBe(200);
    await app.close();
    app = await createPlatform(config, fixture.database);
    expect((await access(cookie)).statusCode).toBe(200);
    const ownerId = (await session(owner)).id;
    expect((await post(role, { id: ownerId, administrator: false }, cookie)).statusCode).toBe(403);
    expect((await post(role, { id, administrator: false }, cookie)).statusCode).toBe(403);
    expect((await post(role, { id, administrator: false }, owner)).statusCode).toBe(200);
    expect((await session(cookie)).admin).toBe(false);
    expect((await access(cookie)).statusCode).toBe(403);
    expect((await post(lookup, { email: "missing@example.test" }, owner)).statusCode).toBe(404);
    expect((await post(role, { id: "missing", administrator: true }, owner)).statusCode).toBe(404);
    expect((await post(role, { id, administrator: "yes" }, owner)).statusCode).toBe(400);
    expect((await post(lookup, { email: "invalid" }, owner)).statusCode).toBe(400);
  } finally {
    await app.close();
    await fixture.close();
    await rm(dir, { recursive: true, force: true });
  }
}, 30_000);
