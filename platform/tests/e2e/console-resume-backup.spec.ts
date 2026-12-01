import { randomUUID } from "node:crypto";
import { type APIResponse, expect, test } from "@playwright/test";
import type { Game } from "../../src/library/catalog.ts";
import { selectLibraryGame } from "./library-selection.ts";
import { useSession } from "./session.ts";

test("can keep the stopped resume point when all ten numbered slots are occupied", async ({
  page,
}) => {
  await useSession(page.context(), "console");
  const games: Game[] = await (await page.request.get("/api/games")).json();
  const game = games.find((g) => g.title === "NES runtime test");
  if (!game) throw new Error("Missing NES fixture");
  const headers = { origin: "http://localhost:4317" };
  const name = `Full slots ${randomUUID()}`;
  const created = await page.request.post("/api/profiles", {
    headers,
    data: { name, releaseId: game.id },
  });
  expect(created.status()).toBe(201);
  const path = `/api/profiles/${(await created.json()).id}`;
  let baseRevision: string | null = null;
  let historical = "";
  for (let index = 0; index <= 11; index++) {
    const saved: APIResponse = await page.request.post(`${path}/revisions`, {
      headers,
      multipart: {
        metadata: JSON.stringify({
          kind: "game-save",
          releaseId: game.id,
          baseRevision,
          slot:
            index === 0 ? undefined : index <= 10 ? { number: index, expectedToken: null } : null,
        }),
        file: { name: "save.srm", mimeType: "application/octet-stream", buffer: Buffer.of(index) },
      },
    });
    expect(saved.status()).toBe(201);
    baseRevision = (await saved.json()).id;
    if (index === 0) historical = String(baseRevision);
  }
  const list = async () => (await page.request.get(`${path}/slots`)).json();
  const original = await list();
  await page.goto("/");
  await selectLibraryGame(page, game.title);
  await page.getByRole("button", { name: `Open profile “${name}”`, exact: true }).click();
  const restore = page
    .locator(`[data-revision-id="${historical}"]`)
    .getByRole("button", { name: "Restore this revision" });
  const confirmation = page.waitForEvent("dialog");
  await Promise.all([confirmation.then((d) => d.dismiss()), restore.click()]);
  expect((await confirmation).message()).toContain("Replace your resume point");
  await page.getByRole("button", { name: "Save as…" }).click();
  await page
    .getByRole("combobox", { name: "Save from" })
    .selectOption({ label: "Last resume point" });
  await page.getByRole("textbox", { name: "Save name" }).fill("Before import");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByRole("combobox", { name: "Save slot" })).toHaveValue("11");
  const occupied = await list();
  expect(occupied.slice(0, 10)).toEqual(original);
  expect(occupied[10]).toMatchObject({ name: "Before import", revisionId: baseRevision });
  page.once("dialog", (d) => d.accept());
  await restore.click();
  await expect(page.getByRole("status")).toContainText("Restored as the current revision");
  expect(await list()).toEqual(occupied);
});
