import { test, expect } from "@playwright/test";

test("production policy blocks injected inline scripts and permits the app", async ({
  page,
}) => {
  const response = await page.goto("/");
  const headers = response.headers();
  expect(headers["content-security-policy"]).toContain(
    "https://accounts.google.com/gsi/client",
  );
  expect(headers["content-security-policy"]).not.toContain(
    "script-src 'self' 'unsafe-inline'",
  );
  expect(headers["permissions-policy"]).toContain("camera=()");
  expect(headers["cross-origin-opener-policy"]).toBe(
    "same-origin-allow-popups",
  );
  await expect(
    page.getByRole("link", { name: "Create your event", exact: true }),
  ).toBeVisible();
  const blocked = await page.evaluate(async () => {
    const violation = new Promise((resolve) =>
      document.addEventListener(
        "securitypolicyviolation",
        (event) => resolve(event.violatedDirective),
        { once: true },
      ),
    );
    const script = document.createElement("script");
    script.textContent = "window.untrustedScriptExecuted = true";
    document.head.appendChild(script);
    const directive = await violation;
    return { directive, executed: Boolean(window.untrustedScriptExecuted) };
  });
  expect(blocked.executed).toBe(false);
  expect(blocked.directive).toMatch(/^script-src/);
});
