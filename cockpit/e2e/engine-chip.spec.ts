import { test, expect, type Page } from "@playwright/test";

// The Engine Weather chip: always-present plain-language status. Route-mocked
// health so the specs are deterministic with or without a live engine.

const OK_HEALTH = {
  ok: true,
  model: "gemma4:e4b",
  baseUrl: "http://localhost:11434/v1",
  loaded: true,
};

async function mockHealth(page: Page, body: unknown) {
  await page.route("**/api/health", (r) =>
    r.fulfill({ contentType: "application/json", body: JSON.stringify(body) })
  );
}

// Desktop: the chip lives in the persistent sidebar's footer.
function desktopChip(page: Page) {
  return page
    .getByRole("complementary", { name: "Sidebar" })
    .getByRole("button", { name: "Engine status" });
}

test.describe("engine chip", () => {
  test("collapsed chip reads Fast · Ready with zero jargon; Advanced reveals the raw tag", async ({
    page,
  }) => {
    await mockHealth(page, OK_HEALTH);
    await page.goto("/");

    const chip = desktopChip(page);
    await expect(chip).toHaveText(/Fast · Ready/);
    // Success measure 7: no model tags or RAM numbers in the default view.
    await expect(chip).not.toContainText(/gemma/i);
    await expect(chip).not.toContainText(/GB/);

    await chip.click();
    await expect(page.getByText("Quick answers for everyday tasks.")).toBeVisible();
    await expect(page.getByText("runs privately on this machine", { exact: false })).toBeVisible();
    // The raw tag appears only after the SECOND interaction (Advanced —
    // a real menuitem so keyboard users can reach it inside the Radix menu).
    await expect(page.getByText("gemma4:e4b")).toBeHidden();
    await page.getByRole("menuitem", { name: "Advanced" }).click();
    await expect(page.getByText("gemma4:e4b")).toBeVisible();
    await expect(page.getByText("~4 GB")).toBeVisible();
  });

  test("engine down reads Not running; the fix guidance sits behind a tap", async ({ page }) => {
    await mockHealth(page, {
      ok: false,
      reason: "ollama_down",
      model: "gemma4:e4b",
      baseUrl: "http://localhost:11434/v1",
    });
    await page.goto("/tools/notes");

    const chip = desktopChip(page);
    await expect(chip).toHaveText(/Not running/);
    await expect(chip).not.toContainText(/ollama/i);

    await chip.click();
    await expect(page.getByText(/open -a Ollama/)).toBeVisible();
  });

  test("missing model reads Needs setup with the exact pull command in the panel", async ({
    page,
  }) => {
    await mockHealth(page, {
      ok: false,
      reason: "model_missing",
      model: "gemma4:e4b",
      baseUrl: "http://localhost:11434/v1",
    });
    await page.goto("/tools/notes");

    const chip = desktopChip(page);
    await expect(chip).toHaveText(/Needs setup/);

    await chip.click();
    await expect(page.getByText("ollama pull gemma4:e4b")).toBeVisible();
  });

  test("chip narrates a streamed run: Ready → Thinking… → Ready", async ({ page }) => {
    await mockHealth(page, OK_HEALTH);
    await page.route("**/api/optimize", async (r) => {
      await new Promise((res) => setTimeout(res, 1500));
      await r.fulfill({ contentType: "text/plain", body: "OPTIMIZED" });
    });
    await page.goto("/tools/prompt-optimizer");

    const chip = desktopChip(page);
    await expect(chip).toHaveText(/Fast · Ready/);

    await page.getByPlaceholder(/paste a rough prompt/i).fill("rough idea");
    await page.getByRole("button", { name: /^optimize$/i }).click();

    // Mid-run (the mocked route holds the response 1.5s): the chip is busy.
    await expect(chip).toHaveText(/Thinking/, { timeout: 1200 });
    // Run completes: output lands and the chip settles back to Ready.
    await expect(page.getByText("OPTIMIZED")).toBeVisible();
    await expect(chip).toHaveText(/Fast · Ready/);
  });

  test("mobile: the chip is visible in the top bar without opening the drawer", async ({
    page,
  }) => {
    await mockHealth(page, OK_HEALTH);
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto("/");

    // Scope to the mobile top bar (the desktop aside also holds a chip, hidden below md).
    const topBarChip = page
      .locator("div.md\\:hidden")
      .getByRole("button", { name: "Engine status" });
    await expect(topBarChip).toBeVisible();
    await expect(topBarChip).toHaveText(/Fast · Ready/);

    // Tapping opens the panel — no drawer needed, no nested-dialog fight.
    await topBarChip.click();
    await expect(page.getByText("Quick answers for everyday tasks.")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByText("Quick answers for everyday tasks.")).toBeHidden();
  });
});
