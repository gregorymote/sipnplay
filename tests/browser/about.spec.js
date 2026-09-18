import { test, expect } from "@playwright/test";

test("demo is labeled clearly and About works as a crawlable page without JavaScript", async ({
  page,
  browser,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "sip & play",
  );
  await expect(page.getByRole("button", { name: "Share event" })).toHaveCount(
    0,
  );
  await page.getByRole("button", { name: "Try demo", exact: true }).click();
  await expect(page.getByLabel("Your name", { exact: true })).toBeFocused();
  await expect(
    page.getByRole("button", { name: "Start demo", exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "About", exact: true }).click();
  await expect(page).toHaveURL(/\/about$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "About sip & play",
  );
  await page.reload();
  await expect(page).toHaveTitle(/Free Wedding Trivia/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    "https://sipnplay-lake.vercel.app/about",
  );
  const markup = await (await page.request.get("/about")).text();
  expect(markup).toContain("<h1>About sip &amp; play</h1>");
  const schema = JSON.parse(
    await page.locator('script[type="application/ld+json"]').textContent(),
  );
  expect(schema["@type"]).toBe("AboutPage");
  expect(schema.about.isAccessibleForFree).toBe(true);
  const noScript = await browser.newContext({ javaScriptEnabled: false });
  try {
    const staticPage = await noScript.newPage();
    await staticPage.goto("/about");
    await expect(staticPage.getByRole("heading", { level: 1 })).toHaveText(
      "About sip & play",
    );
    await staticPage
      .getByText("Is the game on the homepage a real wedding?", { exact: true })
      .click();
    await expect(
      staticPage.getByText(/No. Emma and James are our fictional couple/),
    ).toBeVisible();
    for (const width of [1440, 390, 320]) {
      await staticPage.setViewportSize({ width, height: 900 });
      expect(
        await staticPage.evaluate(
          () => document.body.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await expect(staticPage.locator(".about-photo img")).toHaveJSProperty(
        "naturalWidth",
        1400,
      );
      const photo = await staticPage.locator(".about-photo img").boundingBox();
      for (const selector of [".about-intro", ".about-copy"]) {
        const column = await staticPage.locator(selector).boundingBox();
        expect(photo.x).toBeCloseTo(column.x, 1);
        expect(photo.width).toBeCloseTo(column.width, 1);
      }
      expect(photo.width / photo.height).toBeCloseTo(1400 / 800, 2);
      await staticPage.screenshot({
        path: `test-results/about-${width}.png`,
        fullPage: true,
      });
    }
    await staticPage
      .getByRole("link", { name: "Try the demo", exact: true })
      .click();
    await expect(staticPage).toHaveURL("/");
  } finally {
    await noScript.close();
  }
  const sitemap = await (await page.request.get("/sitemap.xml")).text();
  expect(sitemap).toContain("https://sipnplay-lake.vercel.app/about");
  expect(sitemap).not.toContain("/e/");
});
