import { test, expect } from "@playwright/test";

test("homepage introduces the product before its playable demo", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page).toHaveTitle(
    "sip & play | Wedding trivia for cocktail hour",
  );
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "sip & play",
  );
  await expect(page.locator(".demo-banner")).toHaveCount(0);
  await expect(page.locator(".home-hero")).not.toContainText("Emma");
  await expect(
    page.getByRole("link", { name: "Create your event", exact: true }),
  ).toHaveAttribute("href", "/manage");
  await expect(page.locator("body")).not.toContainText("Emma & James");
  await expect(
    page
      .locator(".guest-nav")
      .getByRole("button", { name: "Leaderboard", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("heading", {
      name: "A little trivia. A lot of love.",
      exact: true,
    }),
  ).toBeVisible();
  for (const [width, height] of [
    [1440, 900],
    [1920, 1080],
    [390, 844],
    [320, 640],
  ]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => scrollTo(0, 0));
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    const hero = await page.locator(".home-hero").boundingBox();
    expect(hero.y + hero.height).toBeLessThan(height - 30);
    await expect(page.locator(".home-hero img")).not.toHaveJSProperty(
      "naturalWidth",
      0,
    );
    for (const button of await page.locator(".home-actions .button").all()) {
      const box = await button.boundingBox();
      expect(box.y + box.height).toBeLessThan(height);
      expect(
        await button.evaluate((el) => el.scrollWidth <= el.clientWidth),
      ).toBe(true);
    }
    await page.screenshot({ path: `test-results/homepage-${width}.png` });
    await page.getByRole("button", { name: "Try demo", exact: true }).click();
    await expect(page.getByLabel("Your name", { exact: true })).toBeFocused();
  }
  await page
    .getByRole("link", { name: "Create your event", exact: true })
    .click();
  await expect(page).toHaveURL(/\/manage(?:\/events)?$/);
});
