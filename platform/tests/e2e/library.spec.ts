import { expect, test } from "@playwright/test";
import { selectLibraryGame } from "./library-selection.ts";
import { useSession } from "./session.ts";

test("creates personal progress, imports bytes, restores history and isolates accounts", async ({
  page,
  browser,
}, info) => {
  await useSession(page.context(), "library");
  await page.goto("/");
  await expect(page.getByRole("meter", { name: "Personal profiles" })).toHaveAttribute(
    "value",
    "0",
  );
  await page.getByLabel("Search games").fill("Nonexistent game");
  await expect(page.getByText("No matching games.")).toBeVisible();
  await selectLibraryGame(page, "Test game");
  await page.getByLabel("Profile name").fill("My first playthrough");
  const create = page.getByRole("button", { name: "Create profile" });
  await page.route(
    "**/api/profiles",
    async (route) => {
      expect(route.request().method()).toBe("POST");
      expect((await route.fetch()).status()).toBe(201);
      await route.abort("failed");
    },
    { times: 1 },
  );
  await create.click();
  await expect(page.getByRole("alert")).toBeVisible();
  await create.click();
  await expect(page.getByRole("meter", { name: "Personal profiles" })).toHaveAttribute(
    "value",
    "1",
  );
  await page.getByRole("button", { name: "Open profile" }).click();
  await expect(page.getByText(/Import one native save/)).toBeVisible();
  await page.getByLabel("Save files").setInputFiles({
    name: "save.srm",
    mimeType: "application/octet-stream",
    buffer: Buffer.from([0, 255, 1]),
  });
  await page.getByRole("button", { name: "Upload save" }).click();
  await expect(page.getByRole("status")).toContainText("The save was stored");
  await expect(page.getByRole("meter", { name: "Save storage" })).toHaveAttribute("value", "3");
  await expect(page.getByRole("meter", { name: "Revision history" })).toHaveAttribute("value", "1");
  await page.getByLabel("Save files").setInputFiles({
    name: "save.srm",
    mimeType: "application/octet-stream",
    buffer: Buffer.from([4, 5, 6]),
  });
  const link = page.getByRole("link", { name: "save.srm" });
  const old = await link.getAttribute("href");
  if (!old) throw new Error("Missing first import");
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByRole("button", { name: "Upload save" }).click();
  await expect(link).toHaveAttribute("href", old);
  await page.getByRole("button", { name: "Save as…" }).click();
  await page.getByRole("textbox", { name: "Save name" }).fill("Original import");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByRole("combobox", { name: "Save slot" })).toHaveValue("11");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Upload save" }).click();
  await expect(link).not.toHaveAttribute("href", old);
  const replaced = await link.getAttribute("href");
  if (!replaced) throw new Error("Missing second import");
  expect(await (await page.request.get(replaced)).body()).toEqual(Buffer.from([4, 5, 6]));
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Load slot" }).click();
  await expect(page.getByRole("status")).toContainText("ready to play");
  expect((await page.request.get(replaced)).status()).toBe(404);
  await expect(page.getByRole("meter", { name: "Save storage" })).toHaveAttribute("value", "6");
  await expect(page.getByRole("meter", { name: "Revision history" })).toHaveAttribute("value", "2");
  const path = await page.getByRole("link", { name: "save.srm" }).first().getAttribute("href");
  if (!path) throw new Error("Expected a private revision download");
  expect(await (await page.request.get(path)).body()).toEqual(Buffer.from([0, 255, 1]));
  await page.screenshot({ path: info.outputPath("history.png") });
  await page.reload();
  await selectLibraryGame(page, "Test game");
  await page.getByRole("button", { name: "Open profile" }).click();
  await expect(page.getByRole("link", { name: "save.srm" })).toHaveCount(1);
  await expect(
    page.getByRole("combobox", { name: "Save slot" }).locator("option[value='11']"),
  ).toHaveText("Original import");

  const second = await browser.newContext({
    baseURL: new URL(page.url()).origin,
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  });
  try {
    await useSession(second, "other");
    const other = await second.newPage();
    await other.goto("/");
    await expect(other.getByRole("meter", { name: "Save storage" })).toHaveAttribute("value", "0");
    await selectLibraryGame(other, "Test game");
    await expect(other.getByText("My first playthrough")).toHaveCount(0);
    expect((await second.request.get(path)).status()).toBe(404);
    const [{ id }] = await (await page.request.get("/api/profiles")).json();
    expect((await second.request.get(`/api/profiles/${id}/deletion`)).status()).toBe(404);
    await other.getByLabel("Profile name").fill("Mistaken playthrough");
    await other.getByRole("button", { name: "Create profile" }).click();
    const remove = other.getByRole("button", { name: "Delete profile “Mistaken playthrough”" });
    await expect(remove).toHaveText("×");
    const target = await remove.boundingBox();
    expect(target?.width).toBeGreaterThanOrEqual(44);
    expect(target?.height).toBeGreaterThanOrEqual(44);
    await remove.press("Enter");
    const dialog = other.getByRole("dialog", { name: "Delete profile" });
    await expect(dialog).toContainText("0 saved revisions");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(other.getByText("Mistaken playthrough", { exact: true })).toBeVisible();
    await remove.tap();
    await dialog.getByRole("button", { name: "Delete profile" }).click();
    await expect(other.getByRole("meter", { name: "Personal profiles" })).toHaveAttribute(
      "value",
      "0",
    );
    await other.reload();
    await selectLibraryGame(other, "Test game");
    await expect(other.getByText("Mistaken playthrough")).toHaveCount(0);
    expect(await (await page.request.get(path)).body()).toEqual(Buffer.from([0, 255, 1]));
  } finally {
    await second.close();
  }
});
