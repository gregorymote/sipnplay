import { test, expect } from "@playwright/test";
import { template } from "../../server/template.js";

test("private preview includes unsaved edits and plays without persisting attempts", async ({
  page,
}) => {
  const event = {
    id: "preview-test",
    slug: "private-draft",
    status: "draft",
    players: 0,
    finished: 0,
    locked: 0,
    config: template(["Avery", "Riley"]),
  };
  event.config.questions = event.config.questions.slice(0, 2);
  let guestRequests = 0;
  let writes = 0;
  await page.route("**/api/auth/status", (route) =>
    route.fulfill({
      json: {
        authenticated: true,
        user: { id: 1, email: "host@example.com", role: "host" },
      },
    }),
  );
  await page.route("**/api/admin/events/preview-test", (route) => {
    if (route.request().method() !== "GET") writes++;
    return route.fulfill({ json: event });
  });
  await page.route("**/api/admin/events/preview-test/guestbook", (route) =>
    route.fulfill({ json: { entries: [] } }),
  );
  await page.route("**/api/events/**", (route) => {
    guestRequests++;
    return route.fulfill({ status: 404, json: { error: "Private draft" } });
  });
  await page.goto("/admin/events/preview-test/details");
  await expect(page).toHaveURL(/\/manage\/events\/preview-test\/details$/);
  await page.getByLabel("Event name").fill("An unsaved celebration");
  await page.getByText("Advanced page text", { exact: true }).click();
  await expect(page.locator(".advanced-copy-fields textarea")).toHaveCount(8);
  await page
    .getByLabel("Introduction heading", { exact: true })
    .fill("A little preview.");
  await page.getByRole("button", { name: "Guest book", exact: true }).click();
  await page.getByRole("checkbox", { name: /Guest book/ }).check();
  await page.getByRole("button", { name: "Branding", exact: true }).click();
  await page.getByRole("button", { name: "Color", exact: true }).click();
  await page.getByRole("radio", { name: "Botanical", exact: true }).check();
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  const preview = page.getByRole("dialog", { name: "Private event preview" });
  await expect(preview).toBeVisible();
  await expect(
    preview.getByRole("heading", { name: "An unsaved celebration" }),
  ).toBeVisible();
  await expect(
    preview.getByRole("heading", { name: "A little preview." }),
  ).toBeVisible();
  await expect(preview.locator(".art-flowers")).toBeVisible();
  await expect(
    preview.getByRole("button", { name: "Share event", exact: true }),
  ).toHaveCount(0);
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.screenshot({ path: `test-results/draft-preview-${width}.png` });
    expect(
      await preview.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
  }
  await preview.getByLabel("Your name", { exact: true }).fill("Test guest");
  await preview.getByRole("button", { name: "Let's play" }).click();
  await preview.locator(".answer-option").first().click();
  await preview.getByRole("button", { name: "Next question" }).click();
  await preview.locator(".answer-option").first().click();
  await preview.getByRole("button", { name: "See my score" }).click();
  await expect(preview.locator(".big-score")).toHaveText("2/2");
  await expect(preview.locator(".score-list")).toContainText("Test guest");
  await preview.getByRole("button", { name: "Leave a note" }).click();
  await preview
    .getByLabel("Your note", { exact: true })
    .fill("Cheers to you both!");
  await preview.getByRole("button", { name: "Send note" }).click();
  await expect(preview.getByText("Preview note saved")).toBeVisible();
  await preview.getByRole("button", { name: "Review your answers" }).click();
  await expect(preview.locator(".review-item")).toHaveCount(2);
  await page.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Preview", exact: true }),
  ).toBeFocused();
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toBeEnabled();
  await page.getByRole("button", { name: /Questions\s*2/ }).click();
  await expect(
    page.getByRole("textbox", { name: "Question 1", exact: true }),
  ).toBeEnabled();
  expect(guestRequests).toBe(0);
  expect(writes).toBe(0);
  expect(
    await page.evaluate(() =>
      Object.keys(localStorage).filter((key) => key.startsWith("sip-player:")),
    ),
  ).toEqual([]);
});
