import { test, expect } from "@playwright/test";

test("Google host signup, account confirmation, and deletion UI", async ({
  page,
}) => {
  let signedIn = false;
  let signIns = 0;
  let deleted = false;
  await page.route("https://accounts.google.com/gsi/client", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `window.google = { accounts: { id: { initialize(options) { this.options = options; }, renderButton(container, options) { container.replaceChildren(); const button = document.createElement('button'); button.textContent = 'Continue with Google'; button.style.width = options.width + 'px'; button.style.height = '40px'; button.onclick = () => this.options.callback({ credential: 'verified-test-credential' }); container.appendChild(button); } } } };`,
    }),
  );
  await page.route("**/api/auth/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/status"))
      return route.fulfill({
        json: {
          setup: false,
          authenticated: signedIn,
          googleClientId: "test-client",
          user: signedIn
            ? {
                id: 12,
                email: "host@gmail.com",
                name: "Avery",
                role: "host",
                googleLinked: true,
                hasPassword: false,
              }
            : null,
        },
      });
    if (path.endsWith("/challenge"))
      return route.fulfill({ json: { nonce: "test-nonce" } });
    if (path.endsWith("/google")) {
      expect(route.request().postDataJSON()).toEqual({
        credential: "verified-test-credential",
      });
      signedIn = true;
      signIns++;
      return route.fulfill({ json: { ok: true } });
    }
    return route.fulfill({
      status: 404,
      json: { error: "Unexpected auth route" },
    });
  });
  await page.route("**/api/admin/**", (route) =>
    route.fulfill({
      json: route.request().url().endsWith("/limits")
        ? { maxActiveEvents: 3, maxEvents: 20, retentionDays: 90 }
        : [],
    }),
  );
  await page.route("**/api/account", (route) => {
    expect(route.request().method()).toBe("DELETE");
    expect(route.request().postDataJSON()).toEqual({ confirmation: "DELETE" });
    deleted = true;
    signedIn = false;
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/manage\/events$/);
  for (const width of [1280, 390, 320, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const googleButton = page.getByRole("button", {
      name: "Continue with Google",
    });
    await expect(googleButton).toBeVisible();
    await expect
      .poll(async () => {
        const button = await googleButton.boundingBox();
        const input = await page.getByLabel("Email address").boundingBox();
        // ResizeObserver can replace Google's button between measurements.
        if (!button || !input) return Infinity;
        return (
          Math.abs(button.width - input.width) + Math.abs(button.x - input.x)
        );
      })
      .toBeLessThan(2);
    expect(
      await page.evaluate(() => document.body.scrollWidth <= innerWidth),
    ).toBe(true);
  }
  await page.getByRole("button", { name: "Continue with Google" }).click();
  await expect(
    page.getByRole("heading", { name: "Your events" }),
  ).toBeVisible();
  await expect(page.locator(".event-card")).toHaveCount(0);
  await expect(page.locator(".overview-stats .live-dot")).toHaveCSS(
    "background-color",
    "rgb(162, 167, 163)",
  );
  await expect(
    page.getByRole("button", { name: "Operator", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Your account", exact: true }).click();
  await expect(page).toHaveURL(/\/manage\/account$/);
  await expect(
    page.getByText("Google account connected", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Continue with Google" }).click();
  await expect(
    page.getByText("Google sign-in confirmed.", { exact: true }),
  ).toBeVisible();
  expect(signIns).toBe(2);
  await page.screenshot({
    path: "test-results/account-desktop.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: "test-results/account-mobile.png",
    fullPage: true,
  });
  expect(
    await page.evaluate(() => document.body.scrollWidth <= innerWidth),
  ).toBe(true);
  await expect(
    page.getByRole("button", { name: "Delete my account" }),
  ).toBeDisabled();
  await page.getByLabel("Type DELETE to confirm").fill("DELETE");
  await page.getByRole("button", { name: "Delete my account" }).click();
  await expect(page).toHaveURL("/");
  expect(deleted).toBe(true);
});

test("operator can review reports and suspend accounts on mobile", async ({
  page,
}) => {
  let status = "active";
  let reviewed = false;
  await page.route("**/api/auth/status", (route) =>
    route.fulfill({
      json: {
        authenticated: true,
        setup: false,
        googleClientId: "",
        user: {
          id: 1,
          email: "operator@example.com",
          role: "operator",
          hasPassword: true,
          googleLinked: false,
        },
      },
    }),
  );
  await page.route("**/api/operator/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/users/2")) {
      status = route.request().postDataJSON().status;
      return route.fulfill({ json: { ok: true } });
    }
    if (path.endsWith("/users"))
      return route.fulfill({
        json: [
          {
            id: 2,
            email: "host@example.com",
            name: "Host",
            role: "host",
            status,
            events: 1,
          },
        ],
      });
    if (path.endsWith("/reports/report-1")) {
      reviewed = true;
      return route.fulfill({ json: { ok: true } });
    }
    return route.fulfill({
      json: [
        {
          id: "report-1",
          status: reviewed ? "reviewed" : "open",
          owner_id: 2,
          event_name: "A reported event",
          reason: "An inappropriate question",
          slug: "reported-event",
          created: "2026-10-01",
        },
      ],
    });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin/operator");
  await expect(page).toHaveURL(/\/operator$/);
  await expect(
    page.getByText("An inappropriate question", { exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: "test-results/operator-mobile.png",
    fullPage: true,
  });
  expect(
    await page.evaluate(() => document.body.scrollWidth <= innerWidth),
  ).toBe(true);
  await page.getByRole("button", { name: "Mark reviewed" }).click();
  await expect(
    page.getByText("No open reports.", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Suspend account" }).click();
  await expect(
    page.getByRole("button", { name: "Restore account" }),
  ).toBeVisible();
  expect(status).toBe("suspended");
});
