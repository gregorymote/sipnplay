import { test, expect } from "@playwright/test";

test("guest tagline is centered independently of actions and mobile stays compact", async ({
  page,
}) => {
  await page.route("**/api/events/sip-and-play-demo", async (route) => {
    const response = await route.fetch();
    const event = await response.json();
    await route.fulfill({ json: { ...event, isDemo: false } });
  });
  await page.goto("/");
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute(
    "href",
    "/favicon.svg",
  );
  expect(
    await page.evaluate(async () => {
      const image = new Image();
      image.src = "/favicon.svg";
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 32;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(image, 0, 0, 32, 32);
      const { data } = ctx.getImageData(0, 0, 32, 32);
      let ink = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] < 80 && data[i + 1] < 110 && data[i + 3] > 200) ink++;
      }
      return ink;
    }),
  ).toBeGreaterThan(30);
  await expect(page.locator(".tiny-index")).toHaveText("JOIN THE CELEBRATION");
  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    const tagline = page.locator(".nav-note");
    if (width > 700) {
      await expect(
        page.getByRole("navigation", {
          name: "Quick start",
          includeHidden: true,
        }),
      ).toBeHidden();
      await expect(tagline).toHaveText("GOOD COMPANY. GREAT MEMORIES.");
      const box = await tagline.boundingBox();
      expect(Math.abs(box.x + box.width / 2 - width / 2)).toBeLessThan(1);
    } else {
      await expect(
        page.getByRole("navigation", { name: "Quick start" }),
      ).toBeVisible();
      await expect(tagline).toBeHidden();
    }
    expect(
      await page.evaluate(() => document.body.scrollWidth <= innerWidth),
    ).toBe(true);
    await page.screenshot({ path: `test-results/guest-header-${width}.png` });
  }
  await page.getByRole("button", { name: "Leaderboard", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Back to event" }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => document.body.scrollWidth <= innerWidth),
  ).toBe(true);
});
