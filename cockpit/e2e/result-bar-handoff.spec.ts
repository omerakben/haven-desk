import { test, expect, type Page } from "@playwright/test";

// The universal result bar's Smart Guide entry: "Ask a bigger AI" carries the
// visible result into the composer's task box via a one-time sessionStorage
// handoff. Route-mocked end to end (flag, engine, memory, bundle).

const json = (body: unknown) => ({ contentType: "application/json", body: JSON.stringify(body) });

type SmartGuideFlagMock = boolean | { get: () => boolean; set?: (next: boolean) => void };

function readSmartGuideFlag(flag: SmartGuideFlagMock) {
  return typeof flag === "boolean" ? flag : flag.get();
}

async function mockCommon(page: Page, smartGuideEnabled: SmartGuideFlagMock) {
  await page.route("**/api/tool-hints", (r) => r.fulfill(json({ hints: {} })));
  await page.route("**/api/settings**", async (r) => {
    if (r.request().method() === "PUT") {
      const body = r.request().postDataJSON() as { smartGuideEnabled?: unknown };
      if (typeof smartGuideEnabled !== "boolean" && typeof body.smartGuideEnabled === "boolean") {
        smartGuideEnabled.set?.(body.smartGuideEnabled);
      }
      return r.fulfill(json({ ok: true, config: {} }));
    }
    return r.fulfill(json({ smartGuideEnabled: readSmartGuideFlag(smartGuideEnabled), hasOwuiKey: false }));
  });
  await page.route("**/api/quick-action", (r) =>
    r.fulfill({ contentType: "text/plain", body: "RESULT TEXT FOR HANDOFF" })
  );
}

async function runReplyAction(page: Page) {
  await page.goto("/tools/quick-actions?action=reply-to-message");
  await fillAndRunReplyAction(page);
}

async function fillAndRunReplyAction(page: Page) {
  await page.getByPlaceholder("Paste it here…").fill("hello");
  await page.getByPlaceholder(/say yes/).fill("ok");
  await page.getByRole("button", { name: "Go" }).click();
  await expect(page.getByText("RESULT TEXT FOR HANDOFF")).toBeVisible();
}

test.describe("result bar → Smart Guide handoff", () => {
  test("flag on: result rides into the composer with provenance; reload does not re-prefill", async ({
    page,
  }) => {
    await mockCommon(page, true);
    // The composer's own surface, all local mocks.
    await page.route("**/api/memory", (r) => r.fulfill(json({ facts: [] })));
    await page.route("**/api/smart-guide/receipt", (r) => r.fulfill(json({ receipts: [] })));
    await page.route("**/api/smart-guide/bundle", (r) =>
      r.fulfill(json({ bundle: "SERVER PREVIEW", includedFactCount: 0, sensitiveSpans: [] }))
    );

    await runReplyAction(page);
    await page.getByRole("button", { name: "Ask a bigger AI" }).click();

    await expect(page).toHaveURL(/\/tools\/smart-guide/);
    const task = page.getByLabel("What do you need help with?");
    await expect(task).toHaveValue("RESULT TEXT FOR HANDOFF");
    // App-initiated prefill shows provenance — it must not read as user-typed.
    await expect(page.getByText(/Brought from Reply to a message/)).toBeVisible();
    await task.fill("A different task I typed myself");
    await expect(page.getByText(/Brought from/)).toHaveCount(0);

    // The handoff is consumed once: a fresh load starts blank.
    await page.reload();
    await expect(page.getByLabel("What do you need help with?")).toHaveValue("");
    await expect(page.getByText(/Brought from/)).toHaveCount(0);
  });

  test("flag off: no bigger-AI button on results", async ({ page }) => {
    await mockCommon(page, false);
    await runReplyAction(page);
    await expect(page.getByRole("button", { name: "Save as note" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Ask a bigger AI" })).toHaveCount(0);
  });

  test("settings save refreshes the cached Smart Guide flag for later result bars", async ({ page }) => {
    let enabled = false;
    await mockCommon(page, {
      get: () => enabled,
      set: (next) => {
        enabled = next;
      },
    });
    await page.route("**/api/models", (r) =>
      r.fulfill(json({ current: "gemma4:e4b", models: [] }))
    );

    await runReplyAction(page);
    await expect(page.getByRole("button", { name: "Ask a bigger AI" })).toHaveCount(0);

    await page.getByRole("link", { name: "Settings" }).click();
    await page.getByLabel("Enable Smart Guide").check();
    await page.getByRole("button", { name: "Save settings" }).click();
    await expect.poll(() => enabled).toBe(true);

    await page.getByRole("link", { name: "Quick Actions" }).click();
    await page.getByRole("button", { name: "Reply to a message" }).first().click();
    await fillAndRunReplyAction(page);
    await expect(page.getByRole("button", { name: "Ask a bigger AI" })).toBeVisible();
  });

  test("email writer keeps its native save; the bar adds only the escalation", async ({ page }) => {
    await page.route("**/api/tool-hints", (r) => r.fulfill(json({ hints: {} })));
    await page.route("**/api/settings**", (r) =>
      r.fulfill(json({ smartGuideEnabled: true, hasOwuiKey: false }))
    );
    await page.route("**/api/email", (r) =>
      r.fulfill({ contentType: "text/plain", body: "Subject: Hi\n\nDraft body." })
    );

    await page.goto("/tools/email-writer");
    await page.getByPlaceholder(/2-day extension/).fill("ask for an extension");
    await page.getByRole("button", { name: /^write$/i }).click();
    await expect(page.getByText("Draft body.")).toBeVisible();

    await expect(page.getByRole("button", { name: "Save draft" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Ask a bigger AI" })).toBeVisible();
    // No second save with a different destination beside the native one.
    await expect(page.getByRole("button", { name: "Save as note" })).toHaveCount(0);
  });
});
