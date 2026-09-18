import assert from "node:assert/strict";

const base = process.env.APP_URL;
assert.ok(
  base?.startsWith("https://"),
  "Set APP_URL to the public HTTPS production URL",
);
for (const path of [
  "/api/health",
  "/api/auth/status",
  "/api/events/sip-and-play-demo",
]) {
  const response = await fetch(new URL(path, base), {
    signal: AbortSignal.timeout(30000),
  });
  assert.equal(response.status, 200, path);
  assert.match(
    response.headers.get("content-security-policy") || "",
    /object-src 'none'/,
  );
  assert.match(response.headers.get("cache-control") || "", /no-store/);
  const body = await response.json();
  if (path.endsWith("health")) assert.equal(body.ok, true);
  if (path.endsWith("status")) {
    assert.equal(body.setup, false);
    assert.ok(body.googleClientId, "Google sign-in must be configured");
  }
  if (path.endsWith("demo")) {
    assert.equal(body.isDemo, true);
    assert.equal(body.questions, undefined);
  }
}
for (const path of ["/", "/manage/events", "/leaderboard"]) {
  const response = await fetch(new URL(path, base), {
    signal: AbortSignal.timeout(30000),
  });
  assert.equal(response.status, 200, path);
  assert.match(await response.text(), /<div id="root">/);
}
const favicon = await fetch(new URL("/favicon.svg", base));
const about = await fetch(new URL("/about", base));
assert.equal(about.status, 200);
const aboutHtml = await about.text();
assert.match(aboutHtml, /<h1>About sip &amp; play<\/h1>/);
assert.match(aboutHtml, /application\/ld\+json/);
assert.match(aboutHtml, /rel="canonical"/);
for (const [path, title] of [
  ["/privacy", "Privacy Policy"],
  ["/terms", "Terms of Use"],
]) {
  const response = await fetch(new URL(path, base));
  assert.equal(response.status, 200, path);
  assert.ok((await response.text()).includes(`<h1>${title}</h1>`), path);
}
assert.match(favicon.headers.get("content-type"), /image\/svg\+xml/);
assert.match(await favicon.text(), /<svg/);
const unauthorized = await fetch(new URL("/api/admin/events", base));
assert.equal(unauthorized.status, 401);
console.log("Production smoke checks passed.");
