import { test, expect, type Page } from "@playwright/test";

// The sidebar collapses to a hamburger + drawer below md (768px).

async function expectMainChildCentered(page: Page) {
  const main = page.locator("main");
  const shell = page.getByTestId("page-shell");

  await expect(main).toBeVisible();
  await expect(shell).toBeVisible();

  const mainBox = await main.boundingBox();
  const shellBox = await shell.boundingBox();

  expect(mainBox).not.toBeNull();
  expect(shellBox).not.toBeNull();

  const mainCenter = mainBox!.x + mainBox!.width / 2;
  const shellCenter = shellBox!.x + shellBox!.width / 2;

  expect(Math.abs(shellCenter - mainCenter)).toBeLessThanOrEqual(1);
}

test.describe("responsive sidebar", () => {
  test("mobile shows a hamburger; the drawer opens and navigates", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto("/");

    const openMenu = page.getByRole("button", { name: /open menu/i });
    await expect(openMenu).toBeVisible();
    // The persistent sidebar is hidden below md (its links are not visible).
    await expect(page.getByRole("link", { name: "Prompt Optimizer", exact: true })).toBeHidden();

    await openMenu.click();
    const drawer = page.getByRole("dialog", { name: "Mobile navigation" });
    // Use an everyday tool: the professional QA/dev tools now sit behind a
    // collapsed "Professional" disclosure (see qa-pipeline.spec for that path).
    await expect(drawer.getByRole("link", { name: "Prompt Optimizer", exact: true })).toBeVisible();

    await drawer.getByRole("link", { name: "Prompt Optimizer", exact: true }).click();
    await expect(page.getByRole("heading", { name: /prompt optimizer/i })).toBeVisible();
    // Navigation closes the drawer.
    await expect(drawer).toBeHidden();
  });

  test("desktop keeps the persistent sidebar and no hamburger", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("button", { name: /open menu/i })).toBeHidden();
    await expect(
      page
        .getByRole("complementary", { name: "Sidebar" })
        .getByRole("link", { name: "Prompt Optimizer", exact: true })
    ).toBeVisible();
  });

  test("desktop centers dashboard and tool pages in the content column", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });

    for (const path of ["/", "/tools/meeting-notes", "/tools/tasks"]) {
      await page.goto(path);
      await expectMainChildCentered(page);
    }
  });
});
