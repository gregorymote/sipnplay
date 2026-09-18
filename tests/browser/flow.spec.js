import { test, expect } from "@playwright/test";

test("sample leaderboard combines fictional players with only this visitor and supports completed navigation", async ({
  page,
  browser,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Try demo", exact: true }).click();
  await expect(page.getByLabel("Your name", { exact: true })).toBeFocused();
  let leaderboardRequests = 0;
  page.on("request", (request) => {
    if (request.url().includes("/api/events/sip-and-play-demo/leaderboard"))
      leaderboardRequests++;
  });
  await expect(
    page
      .locator(".guest-nav")
      .getByRole("button", { name: "Leaderboard", exact: true }),
  ).toHaveCount(0);
  await page.goto("/leaderboard");
  await expect(page).toHaveURL(/\/leaderboard$/);
  await page.reload();
  await expect(page.locator(".score-list > li")).toHaveCount(6);
  await expect(
    page.getByText("Sample leaderboard", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Back to event", exact: true })
    .click();
  await expect(page.getByText(/One point for every right answer/)).toHaveCount(
    0,
  );
  await expect(page).toHaveURL("/");
  await page.goBack();
  await expect(page).toHaveURL(/\/leaderboard$/);
  await expect(page.locator(".score-list > li")).toHaveCount(6);
  await page.goForward();
  await expect(page).toHaveURL("/");
  await page.getByLabel("Your name").fill("Private sample player");
  await page.getByRole("button", { name: "Start demo", exact: true }).click();
  for (let i = 0; i < 10; i++) {
    await expect(page.locator(".play-top")).toContainText(
      `QUESTION ${String(i + 1).padStart(2, "0")}`,
    );
    await page.locator(".answer-option").first().click();
    await page
      .getByRole("button", { name: i === 9 ? "See my score" : "Next question" })
      .click();
  }
  await expect(page.locator(".big-score")).toBeVisible();
  await expect(page).toHaveURL(/\/results$/);
  const scoreNav = page.getByRole("navigation", { name: "Score views" });
  await expect(
    scoreNav.getByRole("link", { name: "Your results" }),
  ).toHaveAttribute("aria-current", "page");
  await scoreNav
    .getByRole("link", { name: "Leaderboard", exact: true })
    .click();
  await expect(page).toHaveURL(/\/leaderboard$/);
  await expect(
    scoreNav.getByRole("link", { name: "Leaderboard", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await scoreNav.getByRole("link", { name: "Your results" }).click();
  await expect(page).toHaveURL(/\/results$/);
  await expect(page.locator(".score-list > li")).toHaveCount(7);
  await expect(page.locator(".own-score")).toContainText(
    "Private sample player",
  );
  await page.getByRole("button", { name: "Review your answers" }).click();
  await expect(page.locator(".review-item")).toHaveCount(10);
  await page.reload();
  await expect(page.locator(".big-score")).toBeVisible();
  await page.screenshot({
    path: "test-results/demo-results-mobile.png",
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Back to event", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "A little trivia. A lot of love." }),
  ).toBeVisible();
  await expect(page.getByLabel("Your name", { exact: true })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Start demo", exact: true }),
  ).toHaveCount(0);
  await page
    .locator(".home-actions")
    .getByRole("button", { name: "Try demo", exact: true })
    .click();
  await expect(page).toHaveURL("/");
  await page
    .locator(".join-section")
    .getByRole("button", { name: "View leaderboard", exact: true })
    .click();
  await page.reload();
  await expect(page.locator(".own-score")).toContainText(
    "Private sample player",
  );
  await page.setViewportSize({ width: 320, height: 844 });
  expect(
    await page.evaluate(() => document.body.scrollWidth <= innerWidth),
  ).toBe(true);
  await page.screenshot({
    path: "test-results/demo-leaderboard-mobile.png",
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Back to event", exact: true })
    .click();
  await page
    .getByRole("button", { name: "View your results", exact: true })
    .click();
  await expect(page.locator(".big-score")).toBeVisible();
  expect(leaderboardRequests).toBe(0);
  const other = await browser.newContext();
  const visitor = await other.newPage();
  await visitor.goto("/");
  await expect(visitor.getByLabel("Your name")).toBeVisible();
  await expect(
    visitor.getByText("Private sample player", { exact: false }),
  ).toHaveCount(0);
  await visitor.goto("/leaderboard");
  await expect(visitor.locator(".score-list > li")).toHaveCount(6);
  await expect(visitor.locator(".score-list")).not.toContainText(
    "Private sample player",
  );
  await expect(visitor.locator(".own-score")).toHaveCount(0);
  await expect(
    visitor
      .getByRole("navigation", { name: "Score views" })
      .getByRole("link", { name: "Your results" }),
  ).toHaveCount(0);
  await other.close();
});

test("host configures a wedding and guests complete trivia across devices", async ({
  page,
  browser,
}) => {
  test.setTimeout(120000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "sip & play",
  );
  await expect(
    page.getByRole("heading", { name: "A little trivia. A lot of love." }),
  ).toBeVisible();
  await expect(page.locator(".event-hero img")).toHaveJSProperty(
    "complete",
    true,
  );
  await expect(page.locator(".event-hero img")).not.toHaveJSProperty(
    "naturalWidth",
    0,
  );
  await page.screenshot({
    path: "test-results/guest-desktop.png",
    fullPage: true,
  });
  await page.goto("/admin");
  const authStatus = await (await page.request.get("/api/auth/status")).json();
  await page.getByLabel("Email address").fill("test@example.com");
  await page
    .getByLabel("Password", { exact: false })
    .fill("wedding-test-password");
  await page
    .getByRole("button", {
      name: authStatus.setup ? "Create operator account" : "Sign in",
      exact: true,
    })
    .click();
  await expect(
    page.getByRole("heading", { name: "Your events" }),
  ).toBeVisible();
  await page.screenshot({
    path: "test-results/admin-desktop.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "Create event", exact: true }).click();
  await page.getByLabel("Event name").fill("Avery & Riley");
  await page.getByLabel("Partner 1 name").fill("Avery");
  await page.getByLabel("Partner 2 name").fill("Riley");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Create event" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Avery & Riley" }),
  ).toBeVisible();
  await page.getByLabel("Date", { exact: true }).fill("2026-11-21");
  await page.getByLabel("Venue").fill("The Conservatory");
  await page.getByText("Advanced page text", { exact: true }).click();
  await expect(
    page.getByLabel("Cover caption", { exact: true }),
  ).toHaveAttribute("placeholder", "LET'S CELEBRATE");
  await page
    .getByLabel("Cover caption", { exact: true })
    .fill("A DAY TO REMEMBER");
  await page
    .getByRole("button", { name: "Reset cover caption to default" })
    .click();
  await expect(page.getByLabel("Cover caption", { exact: true })).toHaveValue(
    "",
  );
  await page
    .getByLabel("Introduction heading", { exact: true })
    .fill("Our story.\nYour best guesses.");
  await page.getByRole("button", { name: /Questions\s*10/ }).click();
  await expect(page).toHaveURL(/\/manage\/events\/[^/]+\/questions$/);
  await expect(
    page.getByRole("textbox", { name: "Question 1", exact: true }),
  ).toHaveValue("Where did Avery and Riley first meet?");
  await expect(
    page.getByRole("textbox", { name: "Question 2 answer A", exact: true }),
  ).toHaveValue("Avery");
  for (let n = 10; n > 2; n--)
    await page
      .getByRole("button", { name: `Delete question ${n}`, exact: true })
      .click();
  await page
    .getByRole("textbox", { name: "Question 1", exact: true })
    .fill("Where did we meet?");
  await page.getByRole("button", { name: "Branding", exact: true }).click();
  await expect(page).toHaveURL(/\/branding$/);
  await page.goBack();
  await expect(
    page.getByRole("textbox", { name: "Question 1", exact: true }),
  ).toHaveValue("Where did we meet?");
  await page.goForward();
  await expect(page).toHaveURL(/\/branding$/);
  await page.getByRole("button", { name: "Aa Romantic", exact: true }).click();
  await page.getByRole("button", { name: "Use #743f50", exact: true }).click();
  await expect(page.getByLabel("Cover photo URL")).toHaveCount(0);
  await page.getByRole("button", { name: "Color", exact: true }).click();
  await page.getByLabel("Background color", { exact: true }).fill("#263c32");
  await page.getByRole("radio", { name: "Wedding rings", exact: true }).check();
  await expect(page.locator(".preview-hero .art-rings svg")).toHaveCount(1);
  await expect(page.locator(".preview-hero .art-rings ellipse")).toHaveCount(2);
  await page.screenshot({
    path: "test-results/composed-cover-desktop.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: "test-results/composed-cover-mobile.png",
    fullPage: true,
  });
  await expect(page.locator("body")).toHaveJSProperty("scrollWidth", 390);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole("button", { name: "Photo", exact: true }).click();
  for (const name of [
    "Table for everyone",
    "Garden ceremony",
    "The reception",
  ]) {
    await page.getByRole("radio", { name, exact: true }).check();
    await expect(page.getByRole("radio", { name, exact: true })).toBeChecked();
  }
  for (const img of await page.locator(".cover-swatch img").all()) {
    await expect(img).toHaveJSProperty("complete", true);
    await expect(img).not.toHaveJSProperty("naturalWidth", 0);
  }
  await page.screenshot({
    path: "test-results/cover-library-desktop.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: "test-results/cover-library-mobile.png",
    fullPage: true,
  });
  await expect(page.locator("body")).toHaveJSProperty("scrollWidth", 390);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole("button", { name: "Color", exact: true }).click();
  await expect(
    page.getByLabel("Background color", { exact: true }),
  ).toHaveValue("#263c32");
  await expect(
    page.getByRole("radio", { name: "Wedding rings", exact: true }),
  ).toBeChecked();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Changes saved.", { exact: true })).toBeVisible();
  const brandingUrl = page.url();
  await page.reload();
  await expect(
    page.getByLabel("Background color", { exact: true }),
  ).toHaveValue("#263c32");
  await expect(
    page.getByRole("radio", { name: "Wedding rings", exact: true }),
  ).toBeChecked();
  await expect(
    page.getByRole("heading", { name: "Set the mood" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Event details" }).click();
  await page.getByRole("button", { name: "Publish event" }).click();
  await expect(
    page.getByText("Your event is live and ready for guests."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Share", exact: true }).click();
  await expect(page.getByAltText("QR code for Avery & Riley")).toBeVisible();
  await expect
    .poll(() =>
      page.getByAltText("QR code for Avery & Riley").evaluate((img) => {
        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0);
        const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
        let black = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i] !== data[i + 1] || data[i] !== data[i + 2]) return false;
          if (data[i] === 0) black++;
        }
        return black > 0;
      }),
    )
    .toBe(true);
  const url = await page.getByLabel("Guest link", { exact: true }).inputValue();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.screenshot({
    path: "test-results/editor-desktop.png",
    fullPage: true,
  });
  const guest = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  const phone = await guest.newPage();
  phone.on("pageerror", (error) => errors.push(error.message));
  await phone.goto(url);
  await expect(
    phone.getByRole("heading", { name: "Our story. Your best guesses." }),
  ).toBeVisible();
  for (const width of [320, 390]) {
    await phone.setViewportSize({ width, height: 844 });
    await expect(phone.locator("body")).toHaveJSProperty("scrollWidth", width);
  }
  await guest.grantPermissions(["clipboard-read", "clipboard-write"]);
  await phone.getByRole("button", { name: "Share event", exact: true }).click();
  await expect(phone.getByLabel("Guest link", { exact: true })).toHaveValue(
    url,
  );
  await expect(phone.getByAltText("QR code for Avery & Riley")).toBeVisible();
  await phone.getByRole("button", { name: "Copy guest link" }).click();
  await expect(phone.getByRole("status")).toHaveText("Link copied.");
  expect(await phone.evaluate(() => navigator.clipboard.readText())).toBe(url);
  await phone.screenshot({
    path: "test-results/guest-share-mobile.png",
    fullPage: true,
  });
  await phone.getByRole("button", { name: "Close", exact: true }).click();
  await expect(
    phone.getByRole("heading", { name: "Avery & Riley" }),
  ).toBeVisible();
  await phone.screenshot({
    path: "test-results/guest-mobile.png",
    fullPage: true,
  });
  await expect(phone.locator("body")).toHaveJSProperty("scrollWidth", 390);
  await phone.getByLabel("Your name").fill("Olivia");
  await phone.getByRole("button", { name: "Let's play" }).click();
  await expect(
    phone.getByRole("heading", { name: "Where did we meet?" }),
  ).toBeVisible();
  await phone
    .getByRole("button", { name: /At a mutual friend's party/ })
    .click();
  await phone.getByRole("button", { name: "Next question" }).click();
  await expect(
    phone.getByRole("heading", { name: "Who made the first move?" }),
  ).toBeVisible();
  await phone.reload();
  await expect(phone).toHaveURL(`${url}/play`);
  await phone
    .getByRole("button", { name: "Back to event", exact: true })
    .click();
  await phone
    .getByRole("navigation", { name: "Quick start" })
    .getByRole("button", { name: "Continue playing" })
    .click();
  await expect(phone).toHaveURL(`${url}/play`);
  await expect(
    phone.getByRole("heading", { name: "Who made the first move?" }),
  ).toBeVisible();
  await phone.screenshot({
    path: "test-results/question-mobile.png",
    fullPage: true,
  });
  await phone.getByRole("button", { name: "A Avery", exact: true }).click();
  await phone.getByRole("button", { name: "See my score" }).click();
  await expect(phone).toHaveURL(`${url}/results`);
  await phone.goto(`${url}/play`);
  await expect(phone).toHaveURL(`${url}/results`);
  await expect(phone.locator(".big-score")).toHaveText("2/2");
  await expect(phone.locator(".score-list")).toContainText("Olivia");
  await phone
    .getByRole("button", { name: "Back to event", exact: true })
    .click();
  await expect(phone.getByLabel("Your name", { exact: true })).toHaveCount(0);
  await phone
    .getByRole("navigation", { name: "Quick start" })
    .getByRole("button", { name: "View leaderboard", exact: true })
    .click();
  await expect(phone).toHaveURL(`${url}/leaderboard`);
  await phone.reload();
  await phone.goBack();
  await expect(phone).toHaveURL(url);
  await phone.goForward();
  await expect(phone).toHaveURL(`${url}/leaderboard`);
  await expect(phone.locator(".own-score")).toContainText("Olivia");
  await phone
    .getByRole("button", { name: "Back to event", exact: true })
    .click();
  await phone
    .getByRole("button", { name: "View your results", exact: true })
    .click();
  await phone.screenshot({
    path: "test-results/results-mobile.png",
    fullPage: true,
  });
  await phone.reload();
  await expect(phone.locator(".big-score")).toHaveText("2/2");
  const other = await browser.newContext();
  const otherPage = await other.newPage();
  await otherPage.goto(`${url}/results`);
  await expect(otherPage).toHaveURL(url);
  await otherPage.goto(`${url}/play`);
  await expect(otherPage).toHaveURL(url);
  await otherPage.goto(`${url}/leaderboard`);
  await expect(otherPage.locator(".score-list")).toContainText("Olivia");
  await page.getByRole("button", { name: "Results", exact: true }).click();
  await expect(page.locator(".score-list")).toContainText("Olivia");
  await page
    .getByRole("button", { name: "Hide Olivia from leaderboard" })
    .click();
  await expect(page.locator(".score-list")).toContainText("Hidden");
  await expect(otherPage.locator(".score-list")).toHaveCount(0, {
    timeout: 20000,
  });
  await page
    .getByRole("button", { name: "Show Olivia on leaderboard" })
    .click();
  await expect(otherPage.locator(".score-list")).toContainText("Olivia", {
    timeout: 20000,
  });
  await page.getByRole("button", { name: /Questions\s*2/ }).click();
  // Reload event details to reflect guests who joined since this editor opened.
  await page.getByRole("button", { name: "All events", exact: true }).click();
  await page
    .getByRole("button", { name: "Avery & Riley", exact: true })
    .click();
  await page.getByRole("button", { name: /Questions\s*2/ }).click();
  await expect(
    page.getByRole("textbox", { name: "Question 1", exact: true }),
  ).toBeDisabled();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: "test-results/editor-mobile.png",
    fullPage: true,
  });
  await expect(page.locator("body")).toHaveJSProperty("scrollWidth", 390);
  await page.getByRole("button", { name: "All events", exact: true }).click();
  await page.screenshot({
    path: "test-results/admin-mobile.png",
    fullPage: true,
  });
  await expect(page.locator("body")).toHaveJSProperty("scrollWidth", 390);
  await otherPage.goto(brandingUrl);
  await expect(
    otherPage.getByRole("heading", { name: "Welcome back." }),
  ).toBeVisible();
  await otherPage.getByLabel("Email address").fill("test@example.com");
  await otherPage
    .getByLabel("Password", { exact: true })
    .fill("wedding-test-password");
  await otherPage.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(otherPage).toHaveURL(brandingUrl);
  await expect(
    otherPage.getByRole("heading", { name: "Set the mood" }),
  ).toBeVisible();
  await otherPage.getByRole("button", { name: "Event details" }).click();
  await otherPage.getByLabel("Venue").fill("An unsaved change");
  const dismissed = new Promise((resolve) =>
    otherPage.once("dialog", async (dialog) => {
      await dialog.dismiss();
      resolve();
    }),
  );
  await otherPage
    .getByRole("button", { name: "All events", exact: true })
    .click();
  await dismissed;
  await expect(otherPage.getByLabel("Venue")).toHaveValue("An unsaved change");
  const accepted = new Promise((resolve) =>
    otherPage.once("dialog", async (dialog) => {
      await dialog.accept();
      resolve();
    }),
  );
  await otherPage
    .getByRole("button", { name: "All events", exact: true })
    .click();
  await accepted;
  await expect(otherPage).toHaveURL(/\/manage\/events$/);
  for (const path of [
    "/not-a-page",
    "/administrator",
    "/admin/events/some-event/unknown",
    "/e/too/many/parts",
  ]) {
    await otherPage.goto(path);
    await expect(
      otherPage.getByRole("heading", {
        name: "This page isn't on the guest list.",
      }),
    ).toBeVisible();
    await expect(
      otherPage.getByRole("heading", { name: "Emma & James" }),
    ).toHaveCount(0);
  }
  expect(errors).toEqual([]);
  await guest.close();
  await other.close();
});
