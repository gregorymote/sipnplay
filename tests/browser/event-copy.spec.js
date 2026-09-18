import { test, expect } from "@playwright/test";
import { eventCopyFields } from "../../shared/event-copy.js";
import { covers } from "../../shared/covers.js";

test("simple guest covers use their own colors without changing the accent", async ({
  page,
}) => {
  let cover = covers[1];
  await page.route("**/api/events/sip-and-play-demo", async (route) => {
    const event = await (await route.fetch()).json();
    await route.fulfill({
      json: { ...event, coverId: cover.id, image: cover.image },
    });
  });
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    for (cover of covers.filter((item) => !item.image)) {
      await page.goto("/");
      await expect(page.locator(".event-hero.no-photo")).toBeVisible();
      await expect(page.locator(".event-hero img")).toHaveCount(0);
      const expected = cover.background || "#214d42";
      expect(
        await page.locator(".event-hero").evaluate((el, color) => {
          const reference = document.createElement("span");
          reference.style.backgroundColor = color;
          document.body.append(reference);
          const matches =
            getComputedStyle(el).backgroundColor ===
            getComputedStyle(reference).backgroundColor;
          reference.remove();
          return matches;
        }, expected),
      ).toBe(true);
      expect(
        await page.evaluate(() => document.body.scrollWidth <= innerWidth),
      ).toBe(true);
      await page.screenshot({
        path: `test-results/cover-${cover.id}-${width}.png`,
        fullPage: true,
      });
    }
  }
});

test("long custom page text wraps on mobile and demo links to About instead of sharing", async ({
  page,
}) => {
  await page.route("**/api/events/sip-and-play-demo", async (route) => {
    const response = await route.fetch();
    const event = await response.json();
    event.pageText = Object.fromEntries(
      eventCopyFields.map(({ key, maxLength }) => [
        key,
        "Celebration ".repeat(maxLength).slice(0, maxLength),
      ]),
    );
    event.pageText.introTitle = "A".repeat(160);
    event.isDemo = false;
    await route.fulfill({ json: event });
  });
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "A".repeat(160) }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => document.body.scrollWidth <= innerWidth),
  ).toBe(true);
  await page.screenshot({
    path: "test-results/custom-copy-mobile.png",
    fullPage: true,
  });
  await expect(
    page.getByRole("button", { name: "Share event", exact: true }),
  ).toBeVisible();
  await page.unroute("**/api/events/sip-and-play-demo");
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "sip & play",
  );
  await expect(
    page.getByRole("button", { name: "Share event", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "About", exact: true }),
  ).toHaveAttribute("href", "/about");
});
