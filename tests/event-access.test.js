import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";
import { createApp } from "../server/app.js";
import { testStore } from "./helpers/database.js";

test("guest passcodes protect APIs, hide hashes and revoke access on rotation", async (t) => {
  const db = await testStore({ seedLegacy: false });
  const server = createApp(db, { production: true }).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await db.close();
  });
  const { id } = await db
    .prepare("INSERT INTO users (email) VALUES ($1) RETURNING id")
    .get("passcode@example.com");
  const token = randomBytes(32).toString("hex");
  await db
    .prepare(
      "INSERT INTO sessions (token, user_id, expires, authenticated_at) VALUES ($1,$2,$3,$4)",
    )
    .run(
      createHash("sha256").update(token).digest("hex"),
      id,
      Date.now() + 600000,
      Date.now(),
    );
  const owner = `sip_session=${token}`;
  async function call(path, method = "GET", body, cookie) {
    const response = await fetch(
      `http://127.0.0.1:${server.address().port}/api${path}`,
      {
        method,
        headers: {
          "Content-Type": "application/json",
          ...(cookie ? { cookie } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
    );
    return {
      status: response.status,
      data: await response.json(),
      cookie: response.headers.get("set-cookie"),
    };
  }
  const event = (
    await call(
      "/admin/events",
      "POST",
      { name: "Private celebration", partnerNames: ["Avery", "Riley"] },
      owner,
    )
  ).data;
  assert.match(event.slug, /-[a-f0-9]{32}$/);
  const admin = `/admin/events/${event.id}`;
  const path = `/events/${event.slug}`;
  const configure = (guestPasscode) =>
    call(
      admin,
      "PUT",
      { config: event.config, status: "live", guestPasscode },
      owner,
    );
  assert.equal((await configure("short")).status, 400);
  const saved = await configure("secret-for-guests-123");
  assert.equal(saved.status, 200);
  assert.equal(saved.data.passcodeEnabled, true);
  for (const data of [
    saved.data,
    (await call(admin, "GET", undefined, owner)).data,
    (await call("/admin/events", "GET", undefined, owner)).data,
  ]) {
    assert.ok(!JSON.stringify(data).includes("passcode_hash"));
    assert.ok(!JSON.stringify(data).includes("secret-for-guests-123"));
  }
  for (const [suffix, method] of [
    ["", "GET"],
    ["/leaderboard", "GET"],
    ["/attempt", "GET"],
    ["/join", "POST"],
    ["/answer", "POST"],
    ["/guestbook", "GET"],
    ["/guestbook", "PUT"],
    ["/guestbook", "DELETE"],
    ["/report", "POST"],
  ]) {
    const result = await call(
      path + suffix,
      method,
      method === "GET" ? undefined : {},
    );
    assert.equal(result.status, 401, suffix);
    assert.equal(result.data.code, "EVENT_PASSCODE_REQUIRED", suffix);
    assert.ok(!JSON.stringify(result.data).includes("Private celebration"));
  }
  assert.equal(
    (await call(path + "/unlock", "POST", { passcode: "wrong" })).status,
    401,
  );
  const access = await call(path + "/unlock", "POST", {
    passcode: "secret-for-guests-123",
  });
  assert.equal(access.status, 200);
  assert.match(access.cookie, /HttpOnly; SameSite=Strict;/);
  assert.match(access.cookie, /; Secure/);
  const cookie = access.cookie.split(";")[0];
  assert.equal((await call(path, "GET", undefined, cookie)).status, 200);
  assert.equal((await configure("replacement-passcode")).status, 200);
  assert.equal((await call(path, "GET", undefined, cookie)).status, 401);
  assert.equal(
    (
      await call(path + "/unlock", "POST", {
        passcode: "secret-for-guests-123",
      })
    ).status,
    401,
  );
  const duplicate = (await call(admin + "/duplicate", "POST", {}, owner)).data;
  const copy = (
    await call(`/admin/events/${duplicate.id}`, "GET", undefined, owner)
  ).data;
  assert.equal(copy.passcodeEnabled, true);
  assert.equal(
    (
      await call(`/events/${copy.slug}/unlock`, "POST", {
        passcode: "replacement-passcode",
      })
    ).status,
    404,
  );
  await call(
    `/admin/events/${copy.id}`,
    "PUT",
    { config: copy.config, status: "live" },
    owner,
  );
  const fresh = await call(path + "/unlock", "POST", {
    passcode: "replacement-passcode",
  });
  const freshCookie = fresh.cookie.split(";")[0];
  assert.equal(
    (await call(`/events/${copy.slug}`, "GET", undefined, freshCookie)).status,
    401,
  );
  await db
    .prepare(
      "UPDATE event_access_sessions SET expires = $1 WHERE event_id = $2",
    )
    .run(Date.now() - 1, event.id);
  assert.equal((await call(path, "GET", undefined, freshCookie)).status, 401);
  assert.equal((await configure(null)).status, 200);
  assert.equal((await call(path)).status, 200);
});
