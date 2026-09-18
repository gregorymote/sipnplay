import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { testStore } from "./helpers/database.js";
import { createApp } from "../server/app.js";
import { migrate } from "../server/migrate.js";

test("migrations are concurrent-safe and failed transactions roll back", async (t) => {
  const db = await testStore({ seedLegacy: false });
  const sibling = db.connectSibling();
  t.after(async () => {
    await sibling.close();
    await db.close();
  });
  await Promise.all([migrate(db), migrate(sibling)]);
  assert.equal(
    (await db.prepare("SELECT COUNT(*) AS n FROM schema_migrations").get()).n,
    2,
  );
  await assert.rejects(
    db.transaction(async () => {
      await db
        .prepare("INSERT INTO users (email) VALUES ($1)")
        .run("rollback@example.com");
      throw new Error("rollback test");
    }),
    /rollback test/,
  );
  assert.equal(
    await sibling
      .prepare("SELECT id FROM users WHERE email = $1")
      .get("rollback@example.com"),
    undefined,
  );
});

test("independent instances serialize quotas, joins, edits, scoring, nonce use and rate limits", async (t) => {
  const db = await testStore({ seedLegacy: false });
  const sibling = db.connectSibling();
  let googleProfile;
  const options = {
    maxActiveEvents: 2,
    googleClientId: "test",
    bootstrapToken: "bootstrap",
    cronSecret: "cron-test",
    verifyGoogle: async () => googleProfile,
  };
  const servers = [db, sibling].map((store) =>
    createApp(store, options).listen(0, "127.0.0.1"),
  );
  await Promise.all(
    servers.map(
      (server) => new Promise((resolve) => server.once("listening", resolve)),
    ),
  );
  t.after(async () => {
    await Promise.all(
      servers.map((server) => new Promise((resolve) => server.close(resolve))),
    );
    await sibling.close();
    await db.close();
  });
  let cookie = "";
  let requestNumber = 0;
  async function call(path, method = "GET", body, headers = {}) {
    const server = servers[requestNumber++ % servers.length];
    const response = await fetch(
      `http://127.0.0.1:${server.address().port}/api${path}`,
      {
        method,
        headers: { "Content-Type": "application/json", cookie, ...headers },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
    );
    return {
      status: response.status,
      data: await response.json(),
      headers: response.headers,
    };
  }
  const setup = await call("/auth/setup", "POST", {
    email: "operator@example.com",
    password: "a-long-test-password",
    bootstrapToken: "bootstrap",
  });
  assert.equal(setup.status, 200);
  cookie = setup.headers.getSetCookie()[0].split(";")[0];
  const created = await Promise.all(
    Array.from({ length: 5 }, (_, i) =>
      call("/admin/events", "POST", {
        name: `Wedding ${i}`,
        partnerNames: ["Alex", "Sam"],
      }),
    ),
  );
  assert.equal(created.filter((result) => result.status === 201).length, 2);
  assert.equal(created.filter((result) => result.status === 409).length, 3);
  const event = created.find((result) => result.status === 201).data;
  const config = {
    ...event.config,
    questions: event.config.questions.slice(0, 2),
  };
  assert.equal(
    (await call(`/admin/events/${event.id}`, "PUT", { status: "live", config }))
      .status,
    200,
  );
  const token = randomBytes(32).toString("hex");
  const guest = { "x-player-token": token };
  const path = `/events/${event.slug}`;
  const joins = await Promise.all(
    Array.from({ length: 6 }, () =>
      call(`${path}/join`, "POST", { name: "Same guest", token }),
    ),
  );
  assert.equal(joins.filter((result) => result.status === 201).length, 1);
  assert.ok(joins.every((result) => [200, 201].includes(result.status)));
  assert.equal(new Set(joins.map((result) => result.data.id)).size, 1);
  const changed = structuredClone(config);
  changed.questions[0].correct = (changed.questions[0].correct + 1) % 4;
  assert.equal(
    (
      await call(`/admin/events/${event.id}`, "PUT", {
        status: "live",
        config: changed,
      })
    ).status,
    409,
  );
  const q = config.questions[0];
  const answers = await Promise.all(
    Array.from({ length: 6 }, () =>
      call(
        `${path}/answer`,
        "POST",
        { questionId: q.id, answer: q.correct },
        guest,
      ),
    ),
  );
  assert.equal(answers.filter((result) => result.status === 200).length, 1);
  assert.equal(answers.filter((result) => result.status === 409).length, 5);
  const finalQuestion = config.questions[1];
  const finals = await Promise.all(
    Array.from({ length: 4 }, () =>
      call(
        `${path}/answer`,
        "POST",
        { questionId: finalQuestion.id, answer: finalQuestion.correct },
        guest,
      ),
    ),
  );
  assert.ok(
    finals.every((result) => result.status === 200 && result.data.score === 2),
  );
  assert.equal((await call(`${path}/leaderboard`)).data.rows.length, 1);

  cookie = "";
  const challenge = await call("/auth/google/challenge", "POST", {});
  const nonceCookie = challenge.headers.getSetCookie()[0].split(";")[0];
  googleProfile = {
    sub: randomUUID(),
    email: "guest@gmail.com",
    email_verified: true,
    nonce: challenge.data.nonce,
  };
  const logins = await Promise.all(
    Array.from({ length: 4 }, () =>
      call(
        "/auth/google",
        "POST",
        { credential: "valid" },
        { cookie: nonceCookie },
      ),
    ),
  );
  assert.equal(logins.filter((result) => result.status === 200).length, 1);
  assert.equal(logins.filter((result) => result.status === 401).length, 3);
  const challenges = await Promise.all(
    Array.from({ length: 30 }, () =>
      call("/auth/google/challenge", "POST", {}),
    ),
  );
  assert.equal(challenges.filter((result) => result.status === 200).length, 29);
  assert.equal(challenges.filter((result) => result.status === 429).length, 1);
  assert.equal((await call("/cron/cleanup")).status, 401);
  assert.equal(
    (
      await call("/cron/cleanup", "GET", undefined, {
        authorization: "Bearer wrong",
      })
    ).status,
    401,
  );
  assert.equal(
    (
      await call("/cron/cleanup", "GET", undefined, {
        authorization: "Bearer cron-test",
      })
    ).status,
    200,
  );
  const missingSecret = createApp(db, { cronSecret: "" }).listen(
    0,
    "127.0.0.1",
  );
  await new Promise((resolve) => missingSecret.once("listening", resolve));
  const denied = await fetch(
    `http://127.0.0.1:${missingSecret.address().port}/api/cron/cleanup`,
  );
  assert.equal(denied.status, 401);
  await new Promise((resolve) => missingSecret.close(resolve));
});
