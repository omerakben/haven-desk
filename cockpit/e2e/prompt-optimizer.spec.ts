import { test, expect } from "@playwright/test";

// These tests are model-independent: anything that would hit the live model is
// mocked, so they pass with or without Ollama running.

test.describe("cockpit foundation", () => {
  test("dashboard renders with navigation", async ({ page }) => {
    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: /good (morning|afternoon|evening)|working late/i })
    ).toBeVisible();
    // Sidebar nav links (exact, to avoid matching the dashboard card link).
    await expect(page.getByRole("link", { name: "Prompt Optimizer", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Settings", exact: true })).toBeVisible();
  });

  test("prompt optimizer tool loads", async ({ page }) => {
    await page.goto("/tools/prompt-optimizer");
    await expect(page.getByRole("heading", { name: /prompt optimizer/i })).toBeVisible();
    await expect(page.getByPlaceholder(/paste a rough prompt/i)).toBeVisible();
    await expect(page.getByRole("button", { name: /^optimize$/i })).toBeVisible();
  });

  test("dark mode toggles the html class", async ({ page }) => {
    await page.goto("/");
    const html = page.locator("html");
    const toggle = page.getByRole("button", { name: /toggle theme/i });

    // Retry opening the menu to absorb the hydration window on the toggle.
    await expect(async () => {
      await toggle.click();
      await expect(page.getByRole("menuitem", { name: /^dark$/i })).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 10_000 });

    await page.getByRole("menuitem", { name: /^dark$/i }).click();
    await expect(html).toHaveClass(/dark/);
  });

  test("dashboard shows the engine-offline banner when Ollama is down", async ({ page }) => {
    await page.route("**/api/health", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: false,
          reason: "ollama_down",
          model: "gemma4:12b-mlx",
          baseUrl: "http://localhost:11434/v1",
        }),
      })
    );
    await page.goto("/");
    await expect(page.getByText(/engine offline/i)).toBeVisible();
  });
});

test.describe("prompt optimizer (mocked engine)", () => {
  test("surfaces a clear error when the engine is down", async ({ page }) => {
    await page.route("**/api/optimize", (route) =>
      route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({
          error: "Ollama isn't running. Start the Ollama app (open -a Ollama) and try again.",
          reason: "ollama_down",
        }),
      })
    );
    await page.goto("/tools/prompt-optimizer");
    await page.getByPlaceholder(/paste a rough prompt/i).fill("make this better");
    await page.getByRole("button", { name: /^optimize$/i }).click();
    await expect(page.getByText(/ollama isn't running/i)).toBeVisible();
  });

  test("streams a mocked optimized prompt into the output", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.route("**/api/optimize", (route) =>
      route.fulfill({
        status: 200,
        contentType: "text/plain; charset=utf-8",
        body: "Improved: do X with constraints Y and a clear output format Z.",
      })
    );
    await page.goto("/tools/prompt-optimizer");
    await page.getByPlaceholder(/paste a rough prompt/i).fill("do x");
    await page.getByRole("button", { name: /^optimize$/i }).click();
    await expect(page.getByText(/optimized prompt/i)).toBeVisible();
    await expect(page.getByText(/improved: do x/i)).toBeVisible();
    await page.getByRole("button", { name: /^copy$/i }).click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(
      "Improved: do X with constraints Y and a clear output format Z."
    );
  });


  test("shows selected raw text when clipboard copy is denied", async ({ page }) => {
    const optimized = "Improved: fallback copy text with constraints and output format.";
    await page.route("**/api/optimize", (route) =>
      route.fulfill({
        status: 200,
        contentType: "text/plain; charset=utf-8",
        body: optimized,
      })
    );

    await page.goto("/tools/prompt-optimizer");
    await page.getByPlaceholder(/paste a rough prompt/i).fill("do x");
    await page.getByRole("button", { name: /^optimize$/i }).click();
    await expect(page.getByText(/fallback copy text/i)).toBeVisible();

    await page.evaluate(() => {
      document.execCommand = () => false;
      Object.defineProperty(window.navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: () => Promise.reject(new Error("clipboard denied")),
        },
      });
    });

    await page.getByRole("button", { name: /^copy$/i }).click();
    await expect(page.getByText("Manual copy")).toBeVisible();
    const rawText = page.getByRole("textbox", { name: /optimized prompt raw text/i });
    await expect(rawText).toHaveValue(optimized);
    await expect
      .poll(() =>
        rawText.evaluate((el) => {
          const textarea = el as HTMLTextAreaElement;
          return textarea.value.slice(textarea.selectionStart, textarea.selectionEnd);
        })
      )
      .toBe(optimized);
  });

  test("saves the visible result AFTER the run (no pre-commit save)", async ({ page }) => {
    await page.route("**/api/optimize", (route) =>
      route.fulfill({
        status: 200,
        contentType: "text/plain; charset=utf-8",
        body: "Improved: a sharp reviewed prompt.",
      })
    );
    let savedBody: unknown = null;
    await page.route("**/api/prompts", (route) => {
      savedBody = route.request().postDataJSON();
      return route.fulfill({ contentType: "application/json", body: JSON.stringify({ prompt: { id: "p1" } }) });
    });
    await page.goto("/tools/prompt-optimizer");
    await page.getByPlaceholder(/paste a rough prompt/i).fill("rough prompt");
    // No save button before a result exists.
    await expect(page.getByRole("button", { name: /save to library/i })).toHaveCount(0);
    await page.getByRole("button", { name: /^optimize$/i }).click();
    await expect(page.getByText(/sharp reviewed prompt/i)).toBeVisible();
    await page.getByRole("button", { name: /save to library/i }).click();
    await expect(page.getByRole("button", { name: /saved/i })).toBeVisible();
    // What was saved is exactly what was on screen.
    expect(savedBody).toMatchObject({
      original: "rough prompt",
      optimized: "Improved: a sharp reviewed prompt.",
    });
  });

  test("compiles a prompt for a selected target model", async ({ page }) => {
    let compileBody: unknown = null;
    await page.route("**/api/optimize/compile", (route) => {
      compileBody = route.request().postDataJSON();
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          compiled: "## Instructions\nUse Gemini bottom-task structure.\n\nMain task:\nDraft the reply.",
          envelope: {
            goal: "Help support",
            request: "Draft the reply.",
            context: "",
            expectedFormat: "",
            limitations: "",
          },
          target: {
            id: "gemini-3-5-flash",
            label: "Gemini 3.5 Flash",
            provider: "google",
            effortLabel: "High",
            presetLabel: null,
          },
          chars: 76,
        }),
      });
    });

    await page.goto("/tools/prompt-optimizer");
    await page.getByPlaceholder(/paste a rough prompt/i).fill("reply to refund customer");
    await page.getByRole("button", { name: /optimize for a specific model/i }).click();
    await page.getByRole("button", { name: "Google", exact: true }).click();
    await page.getByRole("combobox", { name: "Target model" }).click();
    await page.getByRole("option", { name: "Gemini 3.5 Flash" }).click();

    await expect(page.getByRole("button", { name: /bottom task/i })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: /xml sections/i })).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByRole("button", { name: /writing suggested/i })).toBeVisible();
    await page.getByRole("button", { name: "Coding", exact: true }).click();
    await expect(page.getByRole("button", { name: "Reasoning cue", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: "Progress checks", exact: true })).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "Coding", exact: true }).click();
    await expect(page.getByRole("button", { name: "Reasoning cue", exact: true })).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByRole("button", { name: "Progress checks", exact: true })).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByRole("button", { name: /bottom task/i })).toHaveAttribute("aria-pressed", "true");

    await page.getByRole("button", { name: /compile target prompt/i }).click();
    await expect(page.getByText(/compiled prompt/i)).toBeVisible();
    await expect(page.getByText(/use gemini bottom-task structure/i)).toBeVisible();
    expect(compileBody).toMatchObject({
      prompt: "reply to refund customer",
      targetId: "gemini-3-5-flash",
      effortId: "high",
      toggles: expect.objectContaining({ bottomConstraints: true }),
    });
  });

  test("target model controls keep mobile touch targets when expanded", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/tools/prompt-optimizer");

    await page.getByRole("button", { name: /optimize for a specific model/i }).click();
    await page.getByRole("combobox", { name: "Target model" }).click();
    await page.getByRole("option", { name: "Claude Fable 5" }).click();

    const controls = [
      page.getByRole("button", { name: "Coding", exact: true }),
      page.getByRole("button", { name: "Agentic", exact: true }),
      page.getByRole("button", { name: /writing/i }),
      page.getByRole("button", { name: "Reasoning cue", exact: true }),
      page.getByRole("button", { name: "XML sections", exact: true }),
      page.getByRole("button", { name: "Bottom task", exact: true }),
      page.getByRole("button", { name: "Markdown hierarchy", exact: true }),
      page.getByRole("button", { name: "Progress checks", exact: true }),
      page.getByRole("button", { name: "Clear", exact: true }),
    ];

    for (const control of controls) {
      const box = await control.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.height).toBeGreaterThanOrEqual(32);
    }
  });

  test("saves the compiled target output verbatim", async ({ page }) => {
    await page.route("**/api/optimize/compile", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          compiled: "# Role\nTargeted prompt",
          envelope: { goal: "", request: "Targeted prompt", context: "", expectedFormat: "", limitations: "" },
          target: {
            id: "gpt-5-5",
            label: "GPT-5.5",
            provider: "openai",
            effortLabel: "Medium",
            presetLabel: null,
          },
          chars: 22,
        }),
      })
    );
    let savedBody: unknown = null;
    await page.route("**/api/prompts", (route) => {
      savedBody = route.request().postDataJSON();
      return route.fulfill({ contentType: "application/json", body: JSON.stringify({ prompt: { id: "p2" } }) });
    });

    await page.goto("/tools/prompt-optimizer");
    await page.getByPlaceholder(/paste a rough prompt/i).fill("rough target prompt");
    await page.getByRole("button", { name: /optimize for a specific model/i }).click();
    await page.getByRole("button", { name: "OpenAI", exact: true }).click();
    await page.getByRole("combobox", { name: "Target model" }).click();
    await page.getByRole("option", { name: "GPT-5.5" }).click();
    await page.getByRole("button", { name: /compile target prompt/i }).click();
    await expect(page.getByText(/targeted prompt/i)).toBeVisible();
    await page.getByRole("button", { name: /save to library/i }).click();
    await expect(page.getByRole("button", { name: /saved/i })).toBeVisible();

    expect(savedBody).toMatchObject({
      original: "rough target prompt",
      optimized: "# Role\nTargeted prompt",
      source: "target-aware-optimizer",
    });
  });

  test("save pairs each mode's output with the input that produced it", async ({ page }) => {
    await page.route("**/api/optimize", (route) =>
      route.fulfill({ status: 200, contentType: "text/plain; charset=utf-8", body: "Optimized A." })
    );
    await page.route("**/api/optimize/compile", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          compiled: "# Role\nCompiled B",
          envelope: { goal: "", request: "Compiled B", context: "", expectedFormat: "", limitations: "" },
          target: { id: "gpt-5-5", label: "GPT-5.5", provider: "openai", effortLabel: "Medium", presetLabel: null },
          chars: 18,
        }),
      })
    );
    let savedBody: unknown = null;
    await page.route("**/api/prompts", (route) => {
      savedBody = route.request().postDataJSON();
      return route.fulfill({ contentType: "application/json", body: JSON.stringify({ prompt: { id: "p3" } }) });
    });

    const promptBox = page.getByPlaceholder(/paste a rough prompt/i);
    await page.goto("/tools/prompt-optimizer");

    // Default optimize with input A…
    await promptBox.fill("input A");
    await page.getByRole("button", { name: /^optimize$/i }).click();
    await expect(page.getByText("Optimized A.")).toBeVisible();

    // …then compile input B for a target…
    await page.getByRole("button", { name: /optimize for a specific model/i }).click();
    await page.getByRole("button", { name: "OpenAI", exact: true }).click();
    await page.getByRole("combobox", { name: "Target model" }).click();
    await page.getByRole("option", { name: "GPT-5.5" }).click();
    await promptBox.fill("input B");
    await page.getByRole("button", { name: /compile target prompt/i }).click();
    await expect(page.getByText("Compiled B")).toBeVisible();

    // …then clear the target: the stale optimize result resurfaces. Saving it
    // must pair it with input A (which produced it), never input B.
    await page.getByRole("button", { name: "Clear", exact: true }).click();
    await expect(page.getByText("Optimized A.")).toBeVisible();
    await page.getByRole("button", { name: /save to library/i }).click();
    await expect(page.getByRole("button", { name: /saved/i })).toBeVisible();

    expect(savedBody).toMatchObject({
      original: "input A",
      optimized: "Optimized A.",
      source: "optimizer",
    });
  });

  test("surfaces a compile failure as a run error", async ({ page }) => {
    await page.route("**/api/optimize/compile", (route) =>
      route.fulfill({
        status: 502,
        contentType: "application/json",
        body: JSON.stringify({ error: "Couldn't process that prompt. Try again." }),
      })
    );

    await page.goto("/tools/prompt-optimizer");
    await page.getByPlaceholder(/paste a rough prompt/i).fill("rough");
    await page.getByRole("button", { name: /optimize for a specific model/i }).click();
    await page.getByRole("button", { name: "OpenAI", exact: true }).click();
    await page.getByRole("combobox", { name: "Target model" }).click();
    await page.getByRole("option", { name: "GPT-5.5" }).click();
    await page.getByRole("button", { name: /compile target prompt/i }).click();

    await expect(page.getByText(/run failed/i)).toBeVisible();
    await expect(page.getByText(/couldn't process that prompt/i)).toBeVisible();
  });
});
