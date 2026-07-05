import { test, expect, type Page } from "@playwright/test";

// Route-mocked (model- and DB-independent): the enable gate is read from
// GET /api/settings and the fact picker from GET /api/memory, both stubbed here.
const MOCK_BUNDLE = "## Role\nYou are a careful expert assistant.\n\n## Task\nRewrite this note.\n\n## Output\nOne clear answer.\n";

async function mockSettings(page: Page, enabled: boolean) {
  await page.route("**/api/settings**", (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    return route.fulfill({ json: { config: {}, health: {}, hasOwuiKey: false, smartGuideEnabled: enabled } });
  });
}

async function mockFacts(page: Page) {
  await page.route("**/api/memory", (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    return route.fulfill({
      json: {
        facts: [
          { id: "f-open", key: null, value: "Runs a small bakery", status: "active", neverShare: false },
          { id: "f-lock", key: null, value: "Home address on file", status: "active", neverShare: true },
        ],
      },
    });
  });
}

test.describe("Smart Guide composer", () => {
  test("shows the enable screen when the flag is off", async ({ page }) => {
    await mockSettings(page, false);
    await page.goto("/tools/smart-guide");
    await expect(page.getByRole("button", { name: /turn on smart guide/i })).toBeVisible();
    await expect(page.getByText(/what leaves your machine/i)).toBeVisible();
  });

  test("picker renders facts with the locked one disabled", async ({ page }) => {
    await mockSettings(page, true);
    await mockFacts(page);
    await page.goto("/tools/smart-guide");

    await expect(page.getByRole("heading", { name: "Smart Guide" })).toBeVisible();
    await expect(page.getByRole("checkbox", { name: /Runs a small bakery/i })).toBeEnabled();
    await expect(page.getByRole("checkbox", { name: /Home address on file/i })).toBeDisabled();
    await expect(page.getByText("Locked")).toBeVisible();
  });

  test("preview calls the bundle endpoint", async ({ page }) => {
    await mockSettings(page, true);
    await mockFacts(page);
    let hit = false;
    await page.route("**/api/smart-guide/bundle", (route) => {
      hit = true;
      return route.fulfill({ json: { bundle: MOCK_BUNDLE, includedFactCount: 1, sensitiveSpans: [] } });
    });
    await page.goto("/tools/smart-guide");
    await page.getByLabel("What do you need help with?").fill("Rewrite this note.");
    await expect.poll(() => hit).toBe(true);
    await expect(page.getByText(/One clear answer/)).toBeVisible();
  });

  test("Copy hands off the server-composed bundle and records a receipt", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await mockSettings(page, true);
    await mockFacts(page);
    // Preview calls (no `handoff`) get the plain preview shape; the Copy click
    // sends `handoff: { target: "clipboard" }` and gets the atomic response
    // (bundle + receipt) back — the one server call this fix consolidated.
    await page.route("**/api/smart-guide/bundle", (route) => {
      const body = route.request().postDataJSON() as { handoff?: { target?: string } };
      if (!body.handoff) {
        return route.fulfill({ json: { bundle: MOCK_BUNDLE, includedFactCount: 1, sensitiveSpans: [] } });
      }
      expect(body.handoff.target).toBe("clipboard");
      return route.fulfill({
        json: {
          bundle: MOCK_BUNDLE,
          includedFactCount: 1,
          sensitiveSpans: [],
          receipt: { id: "r1", createdAt: new Date().toISOString(), target: "clipboard", wordCount: 18, factCount: 1 },
        },
      });
    });
    await page.route("**/api/smart-guide/receipt", (route) => route.fulfill({ json: { receipts: [] } }));

    await page.goto("/tools/smart-guide");
    await page.getByLabel("What do you need help with?").fill("Rewrite this note.");
    await expect(page.getByText(/One clear answer/)).toBeVisible();
    await page.getByRole("button", { name: /^copy$/i }).click();
    await expect(page.getByText("clipboard")).toBeVisible(); // receipt appears in Recent hand-offs
  });

  test("paste-back Save as note posts frontierDerived:true", async ({ page }) => {
    await mockSettings(page, true);
    await mockFacts(page);
    let ideaBody: { frontierDerived?: boolean } | null = null;
    await page.route("**/api/ideas", (route) => {
      ideaBody = route.request().postDataJSON() as { frontierDerived?: boolean };
      return route.fulfill({ json: { idea: { id: "i1" } } });
    });

    await page.goto("/tools/smart-guide");
    await page.getByLabel("Paste the answer back").fill("Here is the rewritten note.");
    await page.getByRole("button", { name: "Save as note" }).click();
    await expect(page.getByRole("button", { name: "Saved" })).toBeVisible();
    expect(ideaBody?.frontierDerived).toBe(true);
  });
});
