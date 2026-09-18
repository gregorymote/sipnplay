import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";

test("optional guest notes persist privately and hosts can download and delete them", async ({
  page,
  browser,
}) => {
  test.setTimeout(120000);
  const status = await (await page.request.get("/api/auth/status")).json();
  const login = await page.request.post(
    `/api/auth/${status.setup ? "setup" : "login"}`,
    {
      data: { email: "test@example.com", password: "wedding-test-password" },
    },
  );
  expect(login.ok()).toBe(true);
  const created = await page.request.post("/api/admin/events", {
    data: { name: "Guest book celebration", partnerNames: ["Avery", "Riley"] },
  });
  expect(created.status()).toBe(201);
  const event = await created.json();
  const path = `/api/admin/events/${event.id}`;
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  try {
    expect(
      (
        await page.request.put(path, {
          data: {
            status: "live",
            config: {
              ...event.config,
              questions: event.config.questions.slice(0, 1),
            },
          },
        })
      ).ok(),
    ).toBe(true);
    await page.goto(`/manage/events/${event.id}/details`);
    const toggle = page.getByRole("checkbox", { name: /Guest book/ });
    await expect(toggle).toHaveCount(0);
    await page.getByRole("button", { name: "Guest book", exact: true }).click();
    await expect(page).toHaveURL(
      new RegExp(`/manage/events/${event.id}/guestbook$`),
    );
    await expect(toggle).not.toBeChecked();
    await toggle.check();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Save", exact: true }),
    ).toBeDisabled();
    await page.reload();
    await expect(toggle).toBeChecked();
    const guest = await context.newPage();
    await guest.goto(`/e/${event.slug}`);
    await guest.getByLabel("Your name", { exact: true }).fill("Morgan");
    await guest.getByRole("button", { name: "Let's play" }).click();
    await guest.locator(".answer-option").first().click();
    await guest.getByRole("button", { name: "See my score" }).click();
    await expect(guest.locator(".big-score")).toBeVisible();
    await expect(guest.locator(".guestbook-privacy")).toHaveText(
      "Sign their guest book with a memory, a wish, or a little love.",
    );
    await guest.getByRole("button", { name: "Leave a note" }).click();
    const message =
      'Congratulations!\nA lifetime of "happy memories". <script>not HTML</script>';
    await guest.getByLabel("Your note", { exact: true }).fill(message);
    await guest.screenshot({
      path: "test-results/guestbook-compose-mobile.png",
      fullPage: true,
    });
    await guest.getByRole("button", { name: "Send note" }).click();
    await expect(guest.getByText("Your note is saved")).toBeVisible();
    await guest.reload();
    await expect(guest.locator(".guest-note-message")).toHaveText(message);
    await guest.getByRole("button", { name: "Edit note" }).click();
    await guest
      .getByLabel("Your note", { exact: true })
      .fill(`${message}\nLove, Morgan`);
    await guest.getByRole("button", { name: "Save note" }).click();
    await expect(guest.getByText("Your note is saved")).toBeVisible();
    await guest.setViewportSize({ width: 320, height: 844 });
    expect(
      await guest.evaluate(() => document.body.scrollWidth <= innerWidth),
    ).toBe(true);
    await guest.screenshot({
      path: "test-results/guestbook-saved-mobile.png",
      fullPage: true,
    });
    await page.goto(`/manage/events/${event.id}/guestbook`);
    await expect(page.locator(".guestbook-entries > li")).toHaveCount(1);
    await expect(page.locator(".guest-note-message")).toContainText(
      "Love, Morgan",
    );
    for (const [label, extension] of [
      ["Download text", "txt"],
      ["Export CSV", "csv"],
    ]) {
      const downloading = page.waitForEvent("download");
      await page.getByRole("button", { name: label }).click();
      const download = await downloading;
      expect(download.suggestedFilename()).toBe(
        `guestbook-${event.id}.${extension}`,
      );
      expect(await readFile(await download.path(), "utf8")).toContain(
        "Love, Morgan",
      );
    }
    for (const width of [1280, 320]) {
      await page.setViewportSize({ width, height: 900 });
      expect(
        await page.evaluate(() => document.body.scrollWidth <= innerWidth),
      ).toBe(true);
      await page.screenshot({
        path: `test-results/guestbook-manager-${width}.png`,
        fullPage: true,
      });
    }
    await guest
      .getByRole("navigation", { name: "Score views" })
      .getByRole("link", { name: "Leaderboard", exact: true })
      .click();
    await expect(guest.getByText("Love, Morgan", { exact: false })).toHaveCount(
      0,
    );
    await page.getByRole("button", { name: "Delete note from Morgan" }).click();
    await page
      .getByRole("button", { name: "Delete note", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "No notes yet." }),
    ).toBeVisible();
  } finally {
    await context.close();
    await page.request.delete(path, { data: {} });
  }
});
