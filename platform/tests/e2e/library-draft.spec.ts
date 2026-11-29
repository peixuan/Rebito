import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { deferred } from "../deferred.ts";
import { selectLibraryGame } from "./library-selection.ts";
import { useSession } from "./session.ts";

for (const nextGame of ["Test game", "NES runtime test"]) {
  test(`keeps a newer draft for ${nextGame} while a profile is being created`, async ({ page }) => {
    await useSession(page.context(), "library-draft");
    await page.goto("/");
    const name = page.getByLabel("Profile name");
    await selectLibraryGame(page, "Test game");
    const submitted = `First voyage ${randomUUID()}`;
    await name.fill(submitted);
    const count = page.getByRole("meter", { name: "Personal profiles" });
    const before = Number(await count.getAttribute("value"));

    const published = deferred();
    const deliver = deferred();
    await page.route("**/api/profiles", async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      const response = await route.fetch();
      published.resolve();
      await deliver.promise;
      await route.fulfill({ response });
    });

    await page.getByRole("button", { name: "Create profile" }).click();
    try {
      await published.promise;
      await selectLibraryGame(page, nextGame);
      await name.fill("Second voyage");
    } finally {
      deliver.resolve();
    }
    await expect(count).toHaveAttribute("value", String(before + 1));
    await expect(name).toHaveValue("Second voyage");
    await selectLibraryGame(page, "Test game");
    await expect(page.getByText(submitted, { exact: true })).toBeVisible();
  });
}
