import { createHash, randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Profile, Revision } from "../../src/storage/revisions.ts";
import { centerPixel } from "./console-pixel.ts";
import { useSession } from "./session.ts";

test("publishes a console snapshot and resumes it through the same-page workspace", async ({
  page,
}) => {
  test.setTimeout(100_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await useSession(page.context(), "console");
  await page.goto("/");
  await page
    .getByRole("button")
    .filter({ has: page.getByText("NES runtime test", { exact: true }) })
    .click();
  const profileName = `Console cloud save ${randomUUID()}`;
  await page.getByLabel("Profile name").fill(profileName);
  await page.getByRole("button", { name: "Create profile" }).click();
  await page
    .locator(".profile-row")
    .filter({ has: page.getByText(profileName, { exact: true }) })
    .getByRole("button", { name: "Open profile" })
    .click();
  const start = page.getByRole("button", { name: "Start game" });
  const save = page.getByRole("button", { name: "Save to account" });
  async function startGame() {
    await start.click();
    await expect(save).toBeEnabled({ timeout: 30_000 });
  }
  await startGame();
  const frame = page.frameLocator("iframe");
  const canvas = frame.locator("canvas");
  const select = page.getByRole("combobox", { name: "Save slot" });
  await expect(select.locator("option")).toHaveCount(10);
  await select.selectOption("7");
  await expect.poll(async () => (await centerPixel(canvas))[1]).toBeGreaterThan(150);
  await save.click();
  await expect(page.getByRole("status")).toContainText("saved to your account");
  const profiles: Profile[] = await (await page.request.get("/api/profiles")).json();
  const profile = profiles.find((value) => value.name === profileName);
  if (!profile) throw new Error("Missing player profile");
  const revisions: Revision[] = await (
    await page.request.get(`/api/profiles/${profile.id}/revisions`)
  ).json();
  expect(revisions[0]?.manifest.kind).toBe("snapshot");
  expect(revisions[0]?.manifest.runtime?.core).toBe("fceumm");
  expect(revisions[0]?.manifest.artifacts.map((file) => file.name)).toEqual([
    "save.srm",
    "__runtime/state.bin",
  ]);
  await page.getByRole("button", { name: "Save as…" }).click();
  await page.getByRole("textbox", { name: "Save name" }).fill("Green screen");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(select).toHaveValue("11");
  await page.getByRole("button", { name: "Rename", exact: true }).click();
  await page.getByRole("textbox", { name: "Save name" }).fill("Before input");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(select.locator("option:checked")).toHaveText("Before input");
  await select.selectOption("7");
  await canvas.click();
  await page.keyboard.press("z", { delay: 100 });
  await expect.poll(async () => (await centerPixel(canvas))[2]).toBeGreaterThan(150);
  await page.getByRole("button", { name: "Stop game" }).click();
  await expect(start).toBeVisible();
  const stopped: Revision[] = await (
    await page.request.get(`/api/profiles/${profile.id}/revisions`)
  ).json();
  expect(stopped.length).toBe(revisions.length + 1);
  const checkpoint = stopped[0];
  if (!checkpoint) throw new Error("Missing stopped revision");
  expect(checkpoint.parentId).toBe(revisions[0]?.id);
  const restored = checkpoint.manifest.artifacts.map(async ({ name, sha256 }) => {
    const response = await page.waitForResponse((entry) => {
      const url = new URL(entry.url());
      return (
        url.pathname === `/api/revisions/${checkpoint.id}/file` &&
        url.searchParams.get("name") === name
      );
    });
    expect(response.status()).toBe(200);
    expect(
      createHash("sha256")
        .update(await response.body())
        .digest("hex"),
    ).toBe(sha256);
  });
  await Promise.all([...restored, startGame()]);
  await expect(frame.locator("canvas")).toBeVisible();
  await save.click();
  await expect(page.getByRole("status")).toContainText("saved to your account");
  const resumed: Revision[] = await (
    await page.request.get(`/api/profiles/${profile.id}/revisions`)
  ).json();
  // Slot 7 now owns the blue snapshot. Its green predecessor is bookmarked;
  // the unbookmarked stop checkpoint has been compacted out of the chain.
  expect(resumed.map((r) => r.id)).toEqual([resumed[0]?.id, revisions[0]?.id]);
  expect(resumed[0]?.parentId).toBe(revisions[0]?.id);
  await select.selectOption("11");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Load slot" }).click();
  await expect.poll(async () => (await centerPixel(canvas))[1]).toBeGreaterThan(150);
  await select.selectOption("7");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Load slot" }).click();
  await expect.poll(async () => (await centerPixel(canvas))[2]).toBeGreaterThan(150);
  await select.selectOption("11");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Delete custom save" }).click();
  await expect(select.locator("option")).toHaveCount(10);
  const native = await page.request.get(`/api/revisions/${resumed[0]?.id}/file?name=save.srm`);
  expect((await native.body())[0]).toBe(0x42);
  await page.getByRole("button", { name: "Save as…" }).click();
  await page.getByRole("textbox", { name: "Save name" }).fill("Live blue");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(select.locator("option:checked")).toHaveText("Live blue");
  const url = `/api/profiles/${profile.id}/slots`;
  const named = (await (await page.request.get(url)).json()).find(
    (s: { number: number }) => s.number === 11,
  );
  expect(named.revisionId).not.toBe(resumed[0]?.id);
  const renamed = await page.request.post(url, {
    headers: { origin: "http://localhost:4317" },
    data: {
      target: { number: 11, expectedToken: named.token },
      edit: { action: "rename", name: "From another tab" },
    },
  });
  expect(renamed.status()).toBe(200);
  await save.click();
  await expect(page.getByRole("alert")).toContainText("slot changed");
  await expect(select.locator("option:checked")).toHaveText("From another tab");
  await expect(page.getByRole("button", { name: "Resume game" })).toBeEnabled();
  const unchanged = (await (await page.request.get(url)).json()).find(
    (s: { number: number }) => s.number === 11,
  );
  expect(unchanged.revisionId).toBe(named.revisionId);
  // A deleted selection must never silently retarget a repeated save to slot 1.
  const deleted = await page.request.post(url, {
    headers: { origin: "http://localhost:4317" },
    data: { target: { number: 11, expectedToken: unchanged.token }, edit: { action: "delete" } },
  });
  expect(deleted.status()).toBe(200);
  await save.click();
  await expect(select.locator("option:checked")).toHaveText("Choose a save slot");
  await expect(save).toBeDisabled();
  await select.selectOption("7");
  await expect(save).toBeEnabled();
  await page.getByRole("button", { name: "Stop game" }).click();
  expect(errors).toEqual([]);
});
