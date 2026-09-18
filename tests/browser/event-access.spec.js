import { test, expect } from "@playwright/test";

test("hosts can protect an existing published event and the setting survives reload", async ({
  page,
  browser,
}) => {
  const status = await (await page.request.get("/api/auth/status")).json();
  const login = await page.request.post(
    `/api/auth/${status.setup ? "setup" : "login"}`,
    {
      data: { email: "test@example.com", password: "wedding-test-password" },
    },
  );
  expect(login.ok()).toBe(true);
  const created = await page.request.post("/api/admin/events", {
    data: { name: "Existing celebration", partnerNames: ["Avery", "Riley"] },
  });
  expect(created.status()).toBe(201);
  const event = await created.json();
  const path = `/api/admin/events/${event.id}`;
  const guests = await browser.newContext();
  try {
    expect(
      (
        await page.request.put(path, {
          data: { config: event.config, status: "live" },
        })
      ).ok(),
    ).toBe(true);
    await page.goto(`/manage/events/${event.id}/details`);
    const toggle = page.getByRole("checkbox", {
      name: /Require a guest passcode/,
    });
    await toggle.check();
    await page
      .getByLabel("Guest passcode", { exact: true })
      .fill("celebration-secret");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(
      page.getByText("Changes saved.", { exact: true }),
    ).toBeVisible();
    await expect(toggle).toBeChecked();
    await page.reload();
    await expect(toggle).toBeChecked();
    // The hash is never returned to the editor; an empty field keeps it unchanged.
    await expect(
      page.getByLabel("New guest passcode", { exact: true }),
    ).toHaveValue("");
    await page
      .getByLabel("Event name", { exact: true })
      .fill("Still protected");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(
      page.getByText("Changes saved.", { exact: true }),
    ).toBeVisible();
    await expect(toggle).toBeChecked();
    const guest = await guests.newPage();
    await guest.goto(`/e/${event.slug}`);
    await expect(
      guest.getByRole("heading", { name: "You're invited." }),
    ).toBeVisible();
    await guest.getByLabel("Guest passcode").fill("celebration-secret");
    await guest.getByRole("button", { name: "Open event" }).click();
    await expect(guest.getByLabel("Your name", { exact: true })).toBeVisible();
  } finally {
    await guests.close();
    await page.request.delete(path, { data: {} });
  }
});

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
