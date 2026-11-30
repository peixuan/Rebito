import { expect, test } from "@playwright/test";
import { useSession } from "./session.ts";

test("validates features without disabling the Chromium sandbox", async ({ page }) => {
  await page.goto("chrome://version");
  const commandLine = await page.locator("#command_line").textContent();
  expect(commandLine).toBeTruthy();
  const args = (commandLine ?? "").split(/\s+/);
  for (const flag of ["--no-sandbox", "--disable-setuid-sandbox", "--disable-gpu-sandbox"])
    expect(args, `Browser must not launch with ${flag}`).not.toContain(flag);
});

test("downloads real emulator bytes only while a player session is present", async ({
  page,
  context,
}) => {
  await page.goto("/");
  const readCore = () =>
    page.evaluate(async () => {
      const response = await fetch("/runtimes/jsdos-8.5.3/emulators/wdosbox.wasm", {
        headers: { Range: "bytes=0-3" },
      });
      return {
        status: response.status,
        cache: response.headers.get("cache-control"),
        bytes: Array.from(new Uint8Array(await response.arrayBuffer())),
      };
    });
  expect((await readCore()).status).toBe(401);
  await useSession(context, "dos");
  expect(await readCore()).toEqual({ status: 206, cache: "no-store", bytes: [0, 97, 115, 109] });
  await context.clearCookies();
  expect((await readCore()).status).toBe(401);
});
