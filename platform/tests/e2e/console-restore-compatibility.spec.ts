import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Game } from "../../src/library/catalog.ts";
import { selectLibraryGame } from "./library-selection.ts";
import { useSession } from "./session.ts";

test("preserves a playable CD resume point after a bad import or an incompatible slot load", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await useSession(page.context(), "console");
  const games: Game[] = await (await page.request.get("/api/games")).json();
  const game = games.find((g) => g.title === "SEGACD runtime test");
  if (!game) throw new Error("Missing CD fixture");
  const headers = { origin: "http://localhost:4317" };
  const name = `CD restore ${randomUUID()}`;
  const created = await page.request.post("/api/profiles", {
    headers,
    data: { releaseId: game.id, name },
  });
  expect(created.status()).toBe(201);
  const path = `/api/profiles/${(await created.json()).id}/revisions`;
  // An old build's snapshot must be rejected on identity, before its state bytes are used.
  const old = await page.request.post(path, {
    headers,
    multipart: {
      metadata: JSON.stringify({
        releaseId: game.id,
        kind: "snapshot",
        baseRevision: null,
        runtime: { adapter: "emulatorjs", core: "picodrive", version: "previous" },
        slot: { number: 1, expectedToken: null },
      }),
      file: {
        name: "__runtime/state.bin",
        mimeType: "application/octet-stream",
        buffer: Buffer.of(1),
      },
    },
  });
  expect(old.status()).toBe(201);
  const card = Buffer.alloc(72 * 1024);
  const current = await page.request.post(path, {
    headers,
    multipart: {
      metadata: JSON.stringify({
        releaseId: game.id,
        kind: "game-save",
        baseRevision: (await old.json()).id,
        slot: null,
      }),
      file: { name: "disc.srm", mimeType: "application/octet-stream", buffer: card },
    },
  });
  expect(current.status()).toBe(201);
  const head = (await current.json()).id;
  await page.goto("/");
  await selectLibraryGame(page, game.title);
  await page.getByRole("button", { name: `Open profile “${name}”`, exact: true }).click();
  await page.getByLabel("Save files").setInputFiles({
    name: "disc.srm",
    mimeType: "application/octet-stream",
    buffer: Buffer.of(3),
  });
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Upload save" }).click();
  await expect(page.getByRole("alert")).toContainText("72 KiB");
  await page.getByRole("button", { name: "Start game" }).click();
  await expect(page.getByRole("button", { name: "Pause game", exact: true })).toBeEnabled({
    timeout: 30_000,
  });
  const window = page.getByRole("region", { name: "Game window" });
  page.once("dialog", (d) => d.accept());
  await window.getByRole("button", { name: "Load slot" }).click();
  await expect(window.getByRole("alert")).toContainText("incompatible with this emulator");
  await expect(window.getByRole("button", { name: "Resume game" })).toBeEnabled();
  expect((await (await page.request.get(path)).json())[0].id).toBe(head);
  expect(
    await (await page.request.get(`/api/revisions/${head}/file?name=disc.srm`)).body(),
  ).toEqual(card);
});
