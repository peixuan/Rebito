import { expect, test } from "@playwright/test";
import { dosEditorSave } from "../library/dos-editor-fixture.ts";
import { useSession } from "./session.ts";

test("keeps DOS paused when an edit commits but its response is lost", async ({ page }) => {
  await useSession(page.context(), "player");
  await page.goto("/");
  await page.getByRole("button", { name: /DOS live edit test/ }).click();
  const name = `Lost edit receipt ${crypto.randomUUID().slice(0, 8)}`;
  await page.getByLabel("Profile name").fill(name);
  await page.getByRole("button", { name: "Create profile", exact: true }).click();
  await page.getByRole("button", { name: `Open profile “${name}”` }).click();
  await page.getByLabel("Save files").setInputFiles({
    name: "KOUKAI2.DAT",
    mimeType: "application/octet-stream",
    buffer: Buffer.from(dosEditorSave(123)),
  });
  await page.getByRole("button", { name: "Upload save" }).click();
  const editor = page.getByRole("region", { name: "Save editor", exact: true });
  const game = page.getByRole("region", { name: "Game window", exact: true });
  const money = editor.getByLabel("Money", { exact: true });
  await expect(money).toHaveValue("123");
  await game.getByRole("button", { name: "Start game" }).click();
  await expect(game.getByRole("button", { name: "Pause game" })).toBeEnabled({ timeout: 30_000 });

  await money.fill("456");
  await money.press("Tab");
  const save = editor.getByRole("button", { name: "Save edits" });
  const endpoint = "**/api/revisions/*/editor";
  await page.route(
    endpoint,
    (route) => route.fulfill({ status: 507, json: { error: "quota_exceeded" } }),
    { times: 1 },
  );
  await save.click();
  await expect(editor.getByRole("alert")).toBeVisible();
  await expect(game.getByRole("button", { name: "Pause game" })).toBeEnabled();

  let publications = 0;
  await page.route(endpoint, async (route) => {
    publications++;
    const receipt = await route.fetch();
    expect(receipt.status()).toBe(201);
    await route.abort("failed");
  });
  await save.click();
  await expect(game.getByRole("alert")).toContainText("could not confirm");
  await expect(game.getByRole("button", { name: "Resume game" })).toBeDisabled();
  await expect(game.getByRole("button", { name: "Save to account" })).toBeDisabled();

  page.once("dialog", (dialog) => dialog.accept());
  await game.getByRole("button", { name: "Discard local progress" }).click();
  await editor.getByRole("button", { name: "Discard draft and reload" }).click();
  await expect(money).toHaveValue("456");
  expect(publications).toBe(1);
});
