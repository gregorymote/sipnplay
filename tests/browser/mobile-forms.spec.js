import { test, expect } from "@playwright/test";
import { template } from "../../server/template.js";

test("mobile editor inputs stay readable and date fields fit their column", async ({
  page,
}) => {
  const event = {
    id: "mobile-form-test",
    slug: "mobile-form-test",
    status: "draft",
    players: 0,
    finished: 0,
    locked: 0,
    config: template(["Avery", "Riley"]),
  };
  await page.route("**/api/auth/status", (route) =>
    route.fulfill({
      json: {
        authenticated: true,
        user: { id: 1, email: "host@example.com", role: "host" },
      },
    }),
  );
  await page.route("**/api/admin/events/mobile-form-test", (route) =>
    route.fulfill({ json: event }),
  );
  await page.goto("/manage/events/mobile-form-test/details");
  for (const width of [320, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    const name = page.getByLabel("Event name", { exact: true });
    const date = page.getByLabel("Date", { exact: true });
    await expect(
      page.getByRole("button", { name: "Save", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Save changes", exact: true }),
    ).toHaveCount(0);
    await name.fill("Avery & Riley's wedding");
    await expect(name).toHaveCSS("font-size", "16px");
    await date.fill("");
    await expect(date).toHaveCSS("font-size", "16px");
    for (const value of ["", "2027-12-31"]) {
      await date.fill(value);
      const dateBox = await date.boundingBox();
      const nameBox = await name.boundingBox();
      expect(Math.abs(dateBox.width - nameBox.width)).toBeLessThan(2);
      expect(dateBox.x + dateBox.width).toBeLessThanOrEqual(width);
    }
    expect(
      await page.evaluate(() => document.body.scrollWidth <= innerWidth),
    ).toBe(true);
    const editableFonts = await page
      .locator('input:not([type="checkbox"]):not([type="radio"]), textarea')
      .evaluateAll((inputs) =>
        inputs
          .filter((input) => input.getBoundingClientRect().width > 0)
          .map((input) => parseFloat(getComputedStyle(input).fontSize)),
      );
    expect(editableFonts.every((size) => size >= 16)).toBe(true);
    await page.screenshot({
      path: `test-results/mobile-editor-${width}.png`,
      fullPage: true,
    });
  }
  await page.getByRole("button", { name: /Questions\s*10/ }).click();
  await expect(
    page.getByRole("textbox", { name: "Question 1", exact: true }),
  ).toHaveCSS("font-size", "16px");
  await expect(
    page.locator('.answer-edit input:not([type="radio"])').first(),
  ).toHaveCSS("font-size", "16px");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toBeDisabled();
});
