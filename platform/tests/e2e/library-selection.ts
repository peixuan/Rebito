import type { Page } from "@playwright/test";

/** Recent uploads can move a fixture off the first page of the shelf. */
export async function selectLibraryGame(page: Page, title: string) {
  await page.getByLabel("Search games").fill(title);
  await page
    .getByRole("button")
    .filter({ has: page.getByText(title, { exact: true }) })
    .click();
}
