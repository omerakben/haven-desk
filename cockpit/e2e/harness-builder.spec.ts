import { test, expect, type Page } from "@playwright/test";

// Model-independent: /api/harness-builder (Ollama) is route-mocked;
// /api/harness-review is deterministic and runs for real, so these tests
// exercise the actual coverage gate against the registry.

const GOOD_SPEC = `# Support triage agent — harness design

## System overview
A nightly agent on the local model that triages the support inbox.

## Context management
- Start each run from a 100-line AGENTS.md entry point; compact at 80% full.

## Durable state & resumability
- Progress lives in a state file; each run ends with a handoff note.

## Knowledge & memory
- Triage rules live in docs/ as the system of record.

## Tool surface & environment
- Shell plus a mail-API tool with carefully written tool descriptions.

## Sandboxing & isolation
- Runs in a container with an allow-list; no network beyond the mail API.

## Verification & feedback loops
- Every draft reply runs the test suite of tone lints before send.

## Evaluation & grading
- A rubric scores replies pass/fail with a hard threshold.

## Orchestration & role separation
- A generator drafts; a separate evaluator judges.

## Planning & decomposition
- The inbox is decomposed into one todo per thread.

## Guardrails & human gates
- Sending is behind a human approval gate; policy checks are deterministic hooks.

## Stopping conditions & budgets
- The loop stops at 50 iterations or the token budget cap; transient failures retry with backoff.

## Observability
- Structured logging and an audit trail per action.

## Model fit & prompt surface
- The system prompt is versioned; scaffolding is re-tested on each new model.
`;

const BAD_SPEC = `# Inbox bot — harness design

## System overview
An agent that answers messages.

## Context management
- We keep the context window small.

## Planning & decomposition
- Work is split into todos.
`;

async function mockHints(page: Page) {
  await page.route("**/api/tool-hints", (route) =>
    route.fulfill({ contentType: "application/json", body: '{"hints":{}}' })
  );
}

test.describe("harness builder", () => {
  test("page loads with input, both run modes, and the cited playbook", async ({ page }) => {
    await mockHints(page);
    await page.goto("/tools/harness-builder");
    await expect(page.getByRole("heading", { name: /harness builder/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /^draft harness spec$/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /^review as-is$/i })).toBeVisible();
    await expect(page.getByText(/the playbook —/i)).toBeVisible();
  });

  test("a complete draft streams in and passes the coverage gate", async ({ page }) => {
    await mockHints(page);
    await page.route("**/api/harness-builder", (route) =>
      route.fulfill({ status: 200, contentType: "text/plain; charset=utf-8", body: GOOD_SPEC })
    );
    await page.goto("/tools/harness-builder");
    await page
      .getByPlaceholder(/describe the agent system/i)
      .fill("A nightly agent that triages the support inbox and drafts replies.");
    await page.getByRole("button", { name: /^draft harness spec$/i }).click();

    await expect(page.getByText("GATE PASS")).toBeVisible();
    await expect(page.getByText(/13\/13 dimensions covered/)).toBeVisible();
    // The result actions must render on the harness surface.
    await expect(page.getByRole("button", { name: /save as note/i })).toBeVisible();
    await expect(page.getByRole("button", { name: "Shorter", exact: true })).toBeVisible();
  });

  test("a refine re-gates: the refined draft's verdict replaces the old one", async ({ page }) => {
    await mockHints(page);
    await page.route("**/api/harness-builder", (route) =>
      route.fulfill({ status: 200, contentType: "text/plain; charset=utf-8", body: GOOD_SPEC })
    );
    await page.route("**/api/refine", (route) =>
      route.fulfill({ status: 200, contentType: "text/plain; charset=utf-8", body: BAD_SPEC })
    );
    await page.goto("/tools/harness-builder");
    await page.getByPlaceholder(/describe the agent system/i).fill("a triage agent");
    await page.getByRole("button", { name: /^draft harness spec$/i }).click();
    await expect(page.getByText("GATE PASS")).toBeVisible();

    await page.getByRole("button", { name: "Shorter", exact: true }).click();
    await expect(page.getByText("GATE BLOCK")).toBeVisible();
    await expect(page.getByText("GATE PASS")).toHaveCount(0);
    await expect(page.getByText(/not covered: verification & feedback loops/i)).toBeVisible();
  });

  test("a gappy draft is blocked with the missing core dimensions named", async ({ page }) => {
    await mockHints(page);
    await page.route("**/api/harness-builder", (route) =>
      route.fulfill({ status: 200, contentType: "text/plain; charset=utf-8", body: BAD_SPEC })
    );
    await page.goto("/tools/harness-builder");
    await page.getByPlaceholder(/describe the agent system/i).fill("an inbox bot");
    await page.getByRole("button", { name: /^draft harness spec$/i }).click();

    await expect(page.getByText("GATE BLOCK")).toBeVisible();
    await expect(page.getByText(/not covered: stopping conditions & budgets/i)).toBeVisible();
    await expect(page.getByText(/not covered: verification & feedback loops/i)).toBeVisible();
  });

  test("review as-is checks pasted text deterministically — no model call", async ({ page }) => {
    await mockHints(page);
    // Deliberately NO mock for /api/harness-builder: review-as-is must not touch it.
    await page.goto("/tools/harness-builder");
    await page.getByPlaceholder(/describe the agent system/i).fill(BAD_SPEC);
    await page.getByRole("button", { name: /^review as-is$/i }).click();

    await expect(page.getByText("GATE BLOCK")).toBeVisible();
    await expect(page.getByText(/reviewed as-is/i)).toBeVisible();
    await expect(page.getByText(/not covered: guardrails & human gates/i)).toBeVisible();
  });

  test("surfaces a clear error when the engine is down", async ({ page }) => {
    await mockHints(page);
    await page.route("**/api/harness-builder", (route) =>
      route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({
          error: "Ollama isn't running. Start the Ollama app and try again.",
          reason: "ollama_down",
        }),
      })
    );
    await page.goto("/tools/harness-builder");
    await page.getByPlaceholder(/describe the agent system/i).fill("x");
    await page.getByRole("button", { name: /^draft harness spec$/i }).click();
    await expect(page.getByText(/ollama isn't running/i)).toBeVisible();
  });
});
