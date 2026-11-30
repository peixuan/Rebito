import { randomBytes, randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { useSession } from "./session.ts";

test("creates a player, grants access and revokes it while the player stays signed in", async ({
  page,
  browser,
}) => {
  await useSession(page.context(), "admin");
  await page.goto("/");
  await page.getByRole("button", { name: "Game management" }).click();
  await page.getByRole("button", { name: "Accounts", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "Accounts" });
  const email = `reader-${randomUUID()}@example.test`;
  const password = randomBytes(20).toString("hex");
  await panel.getByRole("button", { name: "Create player" }).click();
  await panel.getByLabel("Email").fill(email);
  await panel.getByLabel("Name", { exact: true }).fill("New reader");
  await panel.getByLabel("Password").fill(password);
  await panel.getByRole("button", { name: "Create player" }).click();
  await expect(panel.getByRole("status")).toHaveText("Player account created.");
  const user = await browser.newContext({ baseURL: "http://localhost:4317" });
  try {
    const player = await user.newPage();
    await player.goto("/");
    await player.getByLabel("Email").fill(email);
    await player.getByLabel("Password").fill(password);
    await player.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(player.locator(".user-menu summary")).toHaveAccessibleName("Signed in New reader");
    const management = player.getByRole("button", { name: "Game management" });
    await expect(management).toHaveCount(0);
    await panel.getByRole("button", { name: "Find account" }).click();
    page.once("dialog", (dialog) => dialog.accept());
    await panel.getByRole("button", { name: "Grant administrator access" }).click();
    await expect(panel.getByRole("status")).toHaveText("Role updated.");
    await player.reload();
    await expect(management).toBeVisible();
    page.once("dialog", (dialog) => dialog.accept());
    await panel.getByRole("button", { name: "Remove administrator access" }).click();
    await expect(panel.getByRole("button", { name: "Grant administrator access" })).toBeVisible();
    expect((await player.request.get("/api/admin/save-quotas")).status()).toBe(403);
    await player.reload();
    await expect(player.locator(".user-menu summary")).toHaveAccessibleName("Signed in New reader");
    await expect(management).toHaveCount(0);
  } finally {
    await user.close();
  }
});
