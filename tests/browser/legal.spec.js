import { test, expect } from "@playwright/test";

test("legal pages are accessible without JavaScript on desktop and mobile", async ({
  browser,
  request,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    for (const [route, heading] of [
      ["privacy", "Privacy Policy"],
      ["terms", "Terms of Use"],
    ]) {
      for (const suffix of ["", "/", ".html"]) {
        const response = await request.get(`/${route}${suffix}`);
        expect(response.status()).toBe(200);
        expect(await response.text()).toContain(`<h1>${heading}</h1>`);
      }
      await page.goto(`/${route}`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(heading);
      await expect(page.locator(".legal-draft")).toHaveCount(0);
      await expect(page.locator("body")).not.toContainText("[Contact email]");
      await expect(page.locator("body")).not.toContainText("Draft:");
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
        "content",
        "noindex",
      );
      for (const width of [1440, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBe(true);
        await page.screenshot({
          path: `test-results/${route}-${width}.png`,
          fullPage: true,
        });
      }
      await page
        .getByRole("navigation", { name: "Legal", exact: true })
        .getByRole("link", {
          name: route === "privacy" ? "Terms" : "Privacy",
          exact: true,
        })
        .click();
      await expect(page).toHaveURL(route === "privacy" ? "/terms" : "/privacy");
    }
  } finally {
    await context.close();
  }
});

test("guests and hosts can find legal links before submitting information", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.locator("form .legal-notice")).toContainText("By playing");
  await expect(
    page.locator("form .legal-notice a", { hasText: "Privacy Policy" }),
  ).toHaveAttribute("href", "/privacy");
  await expect(
    page
      .getByRole("navigation", { name: "Legal", exact: true })
      .getByRole("link", { name: "Terms", exact: true }),
  ).toHaveAttribute("href", "/terms");
  await page.goto("/manage");
  await expect(page.locator(".legal-notice")).toContainText("By signing in");
  await page
    .getByRole("navigation", { name: "Legal", exact: true })
    .getByRole("link", { name: "Privacy", exact: true })
    .click();
  await expect(page).toHaveURL("/privacy");
  await page.goto("/about");
  await page
    .getByRole("navigation", { name: "Legal", exact: true })
    .getByRole("link", { name: "Terms", exact: true })
    .click();
  await expect(page).toHaveURL("/terms");
});
