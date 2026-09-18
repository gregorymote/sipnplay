import { test, expect } from "@playwright/test";

test("long questions fit responsively without shrinking answers or clipping text", async ({
  page,
}) => {
  const longQuestion =
    "When the couple missed their train on their first trip together and spent the afternoon exploring a small town instead, what unexpected discovery turned a stressful travel day into one of their favorite memories to share with friends today?";
  const prompts = [
    "Who made the first move?",
    longQuestion,
    "W".repeat(240),
    "Where did they meet?",
  ];
  let index = 0;
  const progress = () => ({
    id: "test-player",
    name: "Test guest",
    index,
    total: prompts.length,
    completed: false,
    question: {
      id: `q${index}`,
      prompt: prompts[index],
      options: ["Avery", "Riley", "Both", "Neither"],
    },
  });
  await page.route("**/api/events/sizing-test**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/answer")) index++;
    const data = path.endsWith("/sizing-test")
      ? {
          id: "sizing-test",
          slug: "sizing-test",
          status: "live",
          name: "Avery & Riley",
          date: "",
          venue: "",
          image: "",
          theme: "garden",
          accent: "#214d42",
          welcome: "Welcome",
          closing: "Thank you",
          count: prompts.length,
          isDemo: false,
        }
      : progress();
    return route.fulfill({ json: data });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/e/sizing-test");
  await page.getByLabel("Your name").fill("Test guest");
  await page.getByRole("button", { name: "Let's play" }).click();
  await page.evaluate(() => document.fonts.ready);
  const heading = page.locator(".question-content h1");
  await expect(heading).toHaveCSS("font-size", "35px");
  await page.locator(".answer-option").first().click();
  await page.getByRole("button", { name: "Next question" }).click();
  await expect(heading).toHaveText(longQuestion);
  for (const width of [320, 390, 430, 768, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(heading).toHaveCSS(
      "font-size",
      width <= 700 ? "22px" : "30px",
    );
    const geometry = await page.evaluate(() => {
      const heading = document.querySelector(".question-content h1");
      const answer = document.querySelector(".answer-option");
      return {
        overflow: document.body.scrollWidth > innerWidth,
        clipped: heading.scrollHeight > heading.clientHeight + 1,
        overlap:
          heading.getBoundingClientRect().bottom >
          answer.getBoundingClientRect().top,
        answerHeight: answer.getBoundingClientRect().height,
        answerFont: getComputedStyle(answer).fontSize,
      };
    });
    expect(geometry.overflow).toBe(false);
    expect(geometry.clipped).toBe(false);
    expect(geometry.overlap).toBe(false);
    expect(geometry.answerHeight).toBeGreaterThanOrEqual(66);
    expect(geometry.answerFont).toBe(width <= 700 ? "13px" : "14px");
    if (width === 390 || width === 1440)
      await page.screenshot({
        path: `test-results/long-question-${width}.png`,
        fullPage: true,
      });
  }
  await page.setViewportSize({ width: 320, height: 844 });
  await page.locator(".answer-option").first().click();
  await page.getByRole("button", { name: "Next question" }).click();
  await expect(heading).toHaveText(prompts[2]);
  await expect(heading).toHaveCSS("font-size", "22px");
  expect(
    await page.evaluate(() => document.body.scrollWidth <= innerWidth),
  ).toBe(true);
  await page.locator(".answer-option").first().click();
  await page.getByRole("button", { name: "Next question" }).click();
  await expect(heading).toHaveText(prompts[3]);
  await expect(heading).toHaveCSS("font-size", "35px");
});
