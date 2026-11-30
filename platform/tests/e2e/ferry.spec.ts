import { execFile } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { promisify } from "node:util";
import { expect, test } from "@playwright/test";
import { observeDosRuntime, readDosFile } from "./dos-workspace.ts";
import { useSession } from "./session.ts";

test("plays the documented ferry crossing and restores its landing in a new session", async ({
  page,
}, info) => {
  test.setTimeout(85_000);
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  const archive = info.outputPath("ferry.zip");
  await mkdir(info.outputDir, { recursive: true });
  await promisify(execFile)(process.execPath, ["examples/ferry/build.mjs", archive]);
  await useSession(page.context(), "admin-ferry");
  await observeDosRuntime(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Game management", exact: true }).click();
  const title = `Rebito Ferry ${info.retry}`;
  await page.getByLabel("Game title", { exact: true }).fill(title);
  await page.getByLabel("Game file", { exact: true }).setInputFiles(archive);
  await page.getByLabel("Launch executable", { exact: true }).fill("FERRY.BAT");
  await page.getByLabel("Save files to synchronize").fill("BANK.TXT");
  await page.getByRole("button", { name: "Publish to library", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Published" })).toContainText(title);
  await page.getByRole("button", { name: "Back to library", exact: true }).click();
  const selectGame = page
    .getByRole("button")
    .filter({ has: page.getByText(title, { exact: true }) });
  await selectGame.click();
  await page.getByLabel("Profile name").fill("Ferry crossing");
  await page.getByRole("button", { name: "Create profile", exact: true }).click();
  const open = page.getByRole("button", { name: "Open profile “Ferry crossing”", exact: true });
  const start = page.getByRole("button", { name: "Start game", exact: true });
  await open.click();
  await start.click();
  await expect
    .poll(() => readDosFile(page, "BANK.TXT"), { timeout: 30_000 })
    .toBe("West landing\r\n");
  await page.frameLocator("iframe").locator("canvas").click();
  await page.keyboard.type("east", { delay: 60 });
  await page.keyboard.press("Enter", { delay: 100 });
  await expect.poll(() => readDosFile(page, "BANK.TXT")).toBe("East landing\r\n");

  await page.getByRole("button", { name: "Stop game", exact: true }).click();
  await expect(start).toBeEnabled();
  const saved = await page
    .getByRole("link", { name: "BANK.TXT", exact: true })
    .first()
    .getAttribute("href");
  const response = await page.request.get(saved ?? "");
  expect(response.ok()).toBe(true);
  expect(await response.text()).toBe("East landing\r\n");
  await page.reload();
  await selectGame.click();
  await open.click();
  await start.click();
  await expect
    .poll(() => readDosFile(page, "BANK.TXT"), { timeout: 30_000 })
    .toBe("East landing\r\n");
  expect(pageErrors).toEqual([]);
});
