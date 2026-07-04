import { test, expect } from "@playwright/test";

test.describe("notes", () => {
  test("recent item actions keep mobile touch targets", async ({ page, request }) => {
    const title = `E2E note touch target ${Date.now()}`;
    const created = await request.post("/api/ideas", {
      data: {
        title,
        content: "A short saved note used to verify mobile action hit targets.",
      },
    });
    expect(created.ok()).toBe(true);
    const json = (await created.json()) as { idea: { id: string } };

    try {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`/tools/notes?ideaId=${json.idea.id}`);
      await expect(page.getByText(title)).toBeVisible();

      for (const name of ["Copy", "Edit", "Delete"]) {
        const box = await page.getByRole("button", { name }).first().boundingBox();
        expect(box).not.toBeNull();
        expect(box!.width).toBeGreaterThanOrEqual(32);
        expect(box!.height).toBeGreaterThanOrEqual(32);
      }
    } finally {
      await request.delete(`/api/ideas/${json.idea.id}`);
    }
  });
});
