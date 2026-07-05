import { test, expect } from "@playwright/test";

// Model-independent smoke tests for the Phase 2 tool pages.

test.describe("phase 2 tools", () => {
  test("prompt library lists seeded templates", async ({ page }) => {
    await page.goto("/tools/prompt-library");
    await expect(page.getByRole("heading", { name: /prompt library/i })).toBeVisible();
    await page.getByRole("tab", { name: /templates/i }).click();
    await expect(page.getByText(/summarize to bullets/i)).toBeVisible();
  });

  test("create a custom template", async ({ page }) => {
    await page.goto("/tools/prompt-library");
    await page.getByRole("tab", { name: /templates/i }).click();
    await page.getByRole("button", { name: /new template/i }).click();

    const dialog = page.getByRole("dialog");
    const name = `E2E tmpl ${Date.now()}`;
    await dialog.getByLabel("Name").fill(name);
    // getByRole("textbox", ...), not getByLabel: the Body field now has an
    // "Edit hint" pencil button beside its label, and getByLabel matches on
    // any aria-label substring — including the button's ("Edit hint: Body").
    await dialog.getByRole("textbox", { name: "Body" }).fill("Summarize {{text}} in {{count}} bullets.");
    await dialog.getByRole("button", { name: /^save$/i }).click();

    await expect(page.getByText(name)).toBeVisible();
  });

  test("deep-linked new template saves into the visible library", async ({ page }) => {
    let templateId: string | null = null;
    const name = `Deep link tmpl ${Date.now()}`;

    try {
      await page.goto("/tools/prompt-library?new=template");

      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      await expect(page).toHaveURL(/\/tools\/prompt-library$/);
      await dialog.getByLabel("Name").fill(name);
      await dialog.getByRole("textbox", { name: "Body" }).fill("Summarize {{text}} for the visible library.");

      const [res] = await Promise.all([
        page.waitForResponse((r) => r.url().includes("/api/templates") && r.request().method() === "POST"),
        dialog.getByRole("button", { name: /^save$/i }).click(),
      ]);
      const data = await res.json().catch(() => ({}));
      templateId = data.template?.id ?? null;

      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(page.getByText(name, { exact: true })).toBeVisible();
    } finally {
      if (templateId) {
        await page.request.delete(`/api/templates/${templateId}`);
      }
    }
  });

  test("duplicate a built-in template prefills the dialog", async ({ page }) => {
    await page.goto("/tools/prompt-library");
    await page.getByRole("tab", { name: /templates/i }).click();
    // Built-ins (seeded) expose a duplicate button, not edit/delete.
    await page.getByRole("button", { name: /duplicate template/i }).first().click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText(/new template/i)).toBeVisible();
    await expect(dialog.getByLabel("Name")).toHaveValue(/copy of/i);
  });

  test("create then delete a custom template", async ({ page }) => {
    await page.goto("/tools/prompt-library");
    await page.getByRole("tab", { name: /templates/i }).click();
    await page.getByRole("button", { name: /new template/i }).click();

    const dialog = page.getByRole("dialog");
    const name = `Del tmpl ${Date.now()}`;
    await dialog.getByLabel("Name").fill(name);
    // See the note in "create a custom template" — getByRole("textbox") avoids
    // the collision with the Body field's "Edit hint" pencil button.
    await dialog.getByRole("textbox", { name: "Body" }).fill("Body {{x}}.");
    await dialog.getByRole("button", { name: /^save$/i }).click();
    await expect(page.getByText(name)).toBeVisible();

    const card = page
      .locator("div")
      .filter({ hasText: name })
      .filter({ has: page.getByRole("button", { name: "Delete template" }) })
      .last();
    await card.getByRole("button", { name: "Delete template" }).click();

    await expect(page.getByText(name)).toHaveCount(0);
  });

  test("email writer shows its controls", async ({ page }) => {
    await page.goto("/tools/email-writer");
    await expect(page.getByRole("heading", { name: /email writer/i })).toBeVisible();
    // getByRole("textbox", ...), not getByLabel: the Brief field now has an
    // "Edit hint" pencil button beside its label, and getByLabel matches on
    // any aria-label substring — including the button's ("Edit hint: Brief").
    await expect(page.getByRole("textbox", { name: /brief/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /^write$/i })).toBeVisible();
  });

  test("brainstorm shows the technique picker", async ({ page }) => {
    await page.goto("/tools/brainstorm");
    await expect(page.getByRole("heading", { name: /brainstorming/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /premortem/i })).toBeVisible();
  });

  test("dashboard links to all tools", async ({ page }) => {
    await page.goto("/");
    // Scope to the main content so we match the cards, not the sidebar nav links.
    const main = page.getByRole("main");
    await expect(main.getByRole("link", { name: /prompt library/i })).toBeVisible();
    await expect(main.getByRole("link", { name: /email writer/i })).toBeVisible();
    await expect(main.getByRole("link", { name: /brainstorming/i })).toBeVisible();
  });

  test("quick action detail back button keeps a mobile touch target", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/tools/quick-actions?action=reply-to-message");
    await expect(page.getByRole("heading", { name: "Reply to a message" })).toBeVisible();

    const back = page.getByRole("button", { name: "All actions" });
    const box = await back.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThanOrEqual(32);
    expect(box!.height).toBeGreaterThanOrEqual(32);

    await back.click();
    await expect(page.getByRole("heading", { name: "Quick actions" })).toBeVisible();
  });
});
