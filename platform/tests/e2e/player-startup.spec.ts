import { expect, test } from "@playwright/test";
import { deferred } from "../deferred.ts";
import { useSession } from "./session.ts";

test("cancels a pending launch download and can start the same profile again", async ({ page }) => {
  await useSession(page.context(), "dos");
  await page.goto("/");
  await page.getByRole("button", { name: /DOS live edit test/ }).click();
  const name = `Cancelled launch ${crypto.randomUUID().slice(0, 8)}`;
  await page.getByLabel("Profile name").fill(name);
  await page.getByRole("button", { name: "Create profile", exact: true }).click();
  await page.getByRole("button", { name: `Open profile “${name}”` }).click();
  const game = page.getByRole("region", { name: "Game window", exact: true });
  const start = game.getByRole("button", { name: "Start game" });
  const asset = "**/api/games/*/asset";
  const held = deferred();
  const requested = deferred();
  let cancelled = false;
  page.on("requestfailed", (request) => {
    if (request.url().endsWith("/asset")) cancelled = true;
  });
  await page.route(
    asset,
    async (route) => {
      requested.resolve();
      await held.promise;
      await route.continue();
    },
    { times: 1 },
  );
  try {
    await start.click();
    await requested.promise;
    await game.getByRole("button", { name: "Stop game" }).click();
    await expect(start).toBeEnabled();
    await expect(page.locator("iframe")).toHaveCount(0);
  } finally {
    held.resolve();
  }
  await expect.poll(() => cancelled).toBe(true);
  await start.click();
  await expect(game.getByRole("button", { name: "Pause game" })).toBeEnabled({ timeout: 30_000 });
  await expect(game.getByRole("alert")).toHaveCount(0);
});

test("removes a timed-out runtime and retries from the same profile", async ({ page }) => {
  await useSession(page.context(), "dos");
  await page.goto("/");
  await page.getByRole("button", { name: /DOS live edit test/ }).click();
  const name = `Slow core ${crypto.randomUUID().slice(0, 8)}`;
  await page.getByLabel("Profile name").fill(name);
  await page.getByRole("button", { name: "Create profile", exact: true }).click();
  await page.getByRole("button", { name: `Open profile “${name}”` }).click();
  const game = page.getByRole("region", { name: "Game window", exact: true });
  const start = game.getByRole("button", { name: "Start game" });
  const held = deferred();
  const requested = deferred();
  // Hold the core download so the launch deadline expires before a handle exists.
  await page.clock.install();
  await page.route(
    "**/js-dos.js",
    async (route) => {
      requested.resolve();
      await held.promise;
      await route.continue();
    },
    { times: 1 },
  );
  try {
    await start.click();
    await requested.promise;
    await page.clock.fastForward(60_001);
    await expect(game.getByRole("alert")).toBeVisible();
    await expect(page.locator("iframe")).toHaveCount(0);
    await expect(start).toBeEnabled();
  } finally {
    held.resolve();
  }
  await start.click();
  await expect(game.getByRole("button", { name: "Pause game" })).toBeEnabled({ timeout: 30_000 });
});
