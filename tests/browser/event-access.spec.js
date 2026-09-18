import { test, expect } from "@playwright/test";

test("locked event deep links show a compact passcode gate without personal details", async ({
  page,
}) => {
  await page.route("**/api/events/private-wedding", (route) =>
    route.fulfill({
      status: 401,
      json: {
        error: "Enter the guest passcode from your hosts.",
        code: "EVENT_PASSCODE_REQUIRED",
      },
    }),
  );
  await page.route("**/api/events/private-wedding/unlock", (route) =>
    route.fulfill({
      status: 401,
      json: { error: "That passcode did not match. Check with your hosts." },
    }),
  );
  await page.goto("/e/private-wedding/leaderboard");
  await expect(
    page.getByRole("heading", { name: "You're invited." }),
  ).toBeVisible();
  await page.getByLabel("Guest passcode").fill("wrong-passcode");
  await page.getByRole("button", { name: "Open event" }).click();
  await expect(page.getByRole("alert")).toContainText("did not match");
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({ path: `test-results/guest-access-${width}.png` });
  }
});
