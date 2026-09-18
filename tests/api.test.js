import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createApp } from "../server/app.js";
import { pruneDemoAttempts } from "../server/store.js";
import { testStore } from "./helpers/database.js";

test("event lifecycle, scoring, isolation, access, and resumed attempts", async (t) => {
  const db = await testStore();
  const server = createApp(db, {
    googleClientId: "",
    bootstrapToken: "",
    production: false,
  }).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await db.close();
  });
  const base = `http://127.0.0.1:${server.address().port}/api`;
  let cookie = "";
  async function call(
    path,
    { method = "GET", body, token, admin = false, origin } = {},
  ) {
    const response = await fetch(base + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(admin ? { cookie } : {}),
        ...(token ? { "x-player-token": token } : {}),
        ...(origin ? { origin } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return {
      status: response.status,
      data: await response.json(),
      cookie: response.headers.get("set-cookie")?.split(";")[0],
    };
  }
  assert.equal((await call("/admin/events")).status, 401);
  const setup = await call("/auth/setup", {
    method: "POST",
    body: { email: "host@example.com", password: "a-long-test-password" },
  });
  assert.equal(setup.status, 200);
  cookie = setup.cookie;
  assert.equal(
    (
      await call("/auth/setup", {
        method: "POST",
        body: { email: "other@example.com", password: "a-long-test-password" },
      })
    ).status,
    409,
  );
  assert.equal((await call("/admin/events", { admin: true })).status, 200);
  assert.equal(
    (
      await call("/admin/events", {
        admin: true,
        method: "POST",
        origin: "https://other.example",
        body: { name: "Nope" },
      })
    ).status,
    403,
  );
  const created = await call("/admin/events", {
    admin: true,
    method: "POST",
    body: { name: "The Wedding Celebration", partnerNames: ["Avery", "Riley"] },
  });
  const event = created.data;
  assert.equal(created.status, 201);
  assert.deepEqual(event.config.partnerNames, ["Avery", "Riley"]);
  assert.equal(
    event.config.questions[0].prompt,
    "Where did Avery and Riley first meet?",
  );
  assert.deepEqual(event.config.questions[1].options.slice(0, 2), [
    "Avery",
    "Riley",
  ]);
  assert.deepEqual(event.config.questions[5].options.slice(0, 2), [
    "Avery",
    "Riley",
  ]);
  assert.deepEqual(event.config.questions[8].options.slice(0, 2), [
    "Avery",
    "Riley",
  ]);
  assert.equal(
    (
      await call("/admin/events", {
        admin: true,
        method: "POST",
        body: { name: "Missing names" },
      })
    ).status,
    400,
  );
  const demo = (await call("/events/sip-and-play-demo")).data;
  assert.equal(demo.isDemo, true);
  assert.equal(demo.name, "Emma & James");
  assert.equal(
    (await call("/admin/events", { admin: true })).data.some(
      (row) => row.id === demo.id,
    ),
    false,
  );
  for (const method of ["GET", "PUT", "DELETE"]) {
    assert.equal(
      (
        await call(`/admin/events/${demo.id}`, {
          admin: true,
          method,
          ...(method !== "GET" ? { body: {} } : {}),
        })
      ).status,
      404,
    );
  }
  assert.equal(
    (
      await call(`/admin/events/${demo.id}/duplicate`, {
        admin: true,
        method: "POST",
        body: {},
      })
    ).status,
    404,
  );
  const path = `/events/${event.slug}`;
  assert.equal((await call(path)).status, 404);
  event.config.questions = event.config.questions.slice(0, 2);
  const config = event.config;
  config.name = "A different event title";
  config.questions[0].prompt = "A custom question we want to keep";
  const adminPath = `/admin/events/${event.id}`;
  const legacyConfig = {
    ...config,
    image: "https://example.com/existing-cover.jpg",
  };
  await db
    .prepare("UPDATE events SET config = $1 WHERE id = $2")
    .run(JSON.stringify(legacyConfig), event.id);
  assert.equal(
    (
      await call(adminPath, {
        admin: true,
        method: "PUT",
        body: { config: legacyConfig, status: "draft" },
      })
    ).status,
    200,
  );
  for (const change of [
    { coverId: "unknown" },
    { coverBackground: "red" },
    { coverBackground: 123 },
    { coverArt: "bad-art" },
    { image: "https://example.com/upload.jpg" },
  ]) {
    assert.equal(
      (
        await call(adminPath, {
          admin: true,
          method: "PUT",
          body: { config: { ...config, ...change }, status: "draft" },
        })
      ).status,
      400,
    );
  }
  for (const coverId of [
    "pearl",
    "rose",
    "accent",
    "reception",
    "tables",
    "garden",
    "flowers",
    "rings",
    "champagne",
    "border",
  ]) {
    const updated = await call(adminPath, {
      admin: true,
      method: "PUT",
      body: {
        config: {
          ...config,
          coverId,
          coverBackground: "#123456",
          coverArt: "rings",
        },
        status: "draft",
      },
    });
    assert.equal(updated.status, 200);
    const savedCover = (await call(adminPath, { admin: true })).data.config;
    assert.equal(savedCover.coverId, coverId);
    assert.equal(savedCover.coverBackground, "#123456");
    assert.equal(savedCover.coverArt, "rings");
    assert.ok(
      savedCover.image === "" || savedCover.image.startsWith("/images/"),
    );
  }
  for (const pageText of [
    { introTitle: "x".repeat(161) },
    { joinTitle: 42 },
    [],
  ]) {
    assert.equal(
      (
        await call(adminPath, {
          admin: true,
          method: "PUT",
          body: { config: { ...config, pageText }, status: "draft" },
        })
      ).status,
      400,
    );
  }
  config.pageText = {
    introTitle: "Our story.\nYour best guesses.",
    heroEyebrow: "  ",
    playLabel: "Join the fun",
  };
  assert.equal(
    (
      await call(adminPath, {
        admin: true,
        method: "PUT",
        body: { config: { ...config, questions: [] }, status: "live" },
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await call(adminPath, {
        admin: true,
        method: "PUT",
        body: { config, status: "live" },
      })
    ).status,
    200,
  );
  const publicData = (await call(path)).data;
  assert.equal(publicData.isDemo, false);
  const stored = (await call(adminPath, { admin: true })).data.config;
  assert.deepEqual(publicData.pageText, {
    introTitle: "Our story.\nYour best guesses.",
    playLabel: "Join the fun",
  });
  assert.deepEqual(stored.pageText, publicData.pageText);
  assert.equal(stored.questions[0].prompt, "A custom question we want to keep");
  assert.deepEqual(stored.questions[1].options.slice(0, 2), ["Avery", "Riley"]);
  assert.equal(publicData.count, 2);
  assert.equal(
    publicData.questions,
    undefined,
    "answer keys must not be public",
  );
  const token = randomBytes(32).toString("hex");
  const join = await call(`${path}/join`, {
    method: "POST",
    body: { name: "Olivia", token },
  });
  assert.equal(join.status, 201);
  assert.equal(join.data.question.correct, undefined);
  assert.equal((await call(`${path}/attempt`)).status, 401);
  assert.equal(
    (
      await call(`${path}/answer`, {
        method: "POST",
        token,
        body: { questionId: "q2", answer: 0 },
      })
    ).status,
    409,
  );
  const first = await call(`${path}/answer`, {
    method: "POST",
    token,
    body: { questionId: "q1", answer: config.questions[0].correct },
  });
  assert.equal(first.data.index, 1);
  assert.equal(first.data.score, undefined);
  assert.equal((await call(`${path}/attempt`, { token })).data.index, 1);
  const retryJoin = await call(`${path}/join`, {
    method: "POST",
    body: { name: "Different name", token },
  });
  assert.equal(retryJoin.data.id, join.data.id);
  assert.equal(retryJoin.data.name, "Olivia");
  assert.equal(
    (
      await call(`${path}/answer`, {
        method: "POST",
        token,
        body: { questionId: "q1", answer: 0 },
      })
    ).status,
    409,
  );
  const changed = structuredClone(config);
  changed.questions[0].correct = 3;
  assert.equal(
    (
      await call(adminPath, {
        admin: true,
        method: "PUT",
        body: { config: changed, status: "live" },
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await call(adminPath, {
        admin: true,
        method: "PUT",
        body: { config, status: "draft" },
      })
    ).status,
    409,
  );
  const finished = await call(`${path}/answer`, {
    method: "POST",
    token,
    body: { questionId: "q2", answer: config.questions[1].correct },
  });
  assert.equal(finished.data.score, 2);
  assert.equal(finished.data.completed, true);
  const retry = await call(`${path}/answer`, {
    method: "POST",
    token,
    body: { questionId: "q2", answer: 3 },
  });
  assert.equal(retry.data.score, 2);
  const token2 = randomBytes(32).toString("hex");
  await call(`${path}/join`, {
    method: "POST",
    body: { name: "Morgan", token: token2 },
  });
  for (const q of config.questions)
    await call(`${path}/answer`, {
      method: "POST",
      token: token2,
      body: { questionId: q.id, answer: q.correct },
    });
  const leaders = (await call(`${path}/leaderboard`)).data;
  const demoPath = "/events/sip-and-play-demo";
  const demoToken = randomBytes(32).toString("hex");
  const secondDemoToken = randomBytes(32).toString("hex");
  const demoAttempt = (
    await call(`${demoPath}/join`, {
      method: "POST",
      body: { name: "Private demo player", token: demoToken },
    })
  ).data;
  await call(`${demoPath}/join`, {
    method: "POST",
    body: { name: "Another demo player", token: secondDemoToken },
  });
  let demoProgress = demoAttempt;
  while (!demoProgress.completed) {
    demoProgress = (
      await call(`${demoPath}/answer`, {
        method: "POST",
        token: demoToken,
        body: { questionId: demoProgress.question.id, answer: 0 },
      })
    ).data;
  }
  assert.equal(demoProgress.name, "Private demo player");
  assert.equal(typeof demoProgress.score, "number");
  assert.equal((await call(`${demoPath}/leaderboard`)).status, 404);
  assert.equal(
    (await call(`${demoPath}/leaderboard`, { token: demoToken })).status,
    404,
  );
  assert.equal((await call(`${demoPath}/attempt`)).status, 401);
  assert.equal(
    (await call(`${demoPath}/attempt`, { token: secondDemoToken })).data.name,
    "Another demo player",
  );
  assert.equal(
    (await call(`${demoPath}/attempt`, { token: demoToken })).data.completed,
    true,
  );
  await db
    .prepare(
      "UPDATE attempts SET created = CURRENT_TIMESTAMP - INTERVAL '25 hours' WHERE id = $1 OR event_id = $2",
    )
    .run(demoAttempt.id, event.id);
  assert.equal(
    (await call(`${demoPath}/attempt`, { token: demoToken })).status,
    401,
    "expired demos are inaccessible before scheduled cleanup",
  );
  await pruneDemoAttempts(db);
  assert.equal(
    (await call(`${demoPath}/attempt`, { token: demoToken })).status,
    401,
  );
  assert.equal(
    await db
      .prepare("SELECT id FROM attempts WHERE id = $1")
      .get(demoAttempt.id),
    undefined,
  );
  assert.equal(
    (await call(`${demoPath}/attempt`, { token: secondDemoToken })).status,
    200,
  );
  assert.equal(
    (await call(`${path}/leaderboard`)).data.rows.length,
    2,
    "wedding results do not expire with demo results",
  );
  assert.equal(leaders.players, 2);
  assert.equal(leaders.finished, 2);
  assert.deepEqual(
    leaders.rows.map((r) => r.rank),
    [1, 1],
  );
  assert.equal(
    (await call("/events/emma-and-james/attempt", { token })).status,
    401,
  );
  assert.equal(
    (await call("/events/emma-and-james/leaderboard")).data.rows.length,
    0,
  );
  assert.equal(
    (
      await call(adminPath, {
        admin: true,
        method: "PUT",
        body: { config, status: "closed" },
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await call(`${path}/join`, {
        method: "POST",
        body: { name: "Too late", token: randomBytes(32).toString("hex") },
      })
    ).status,
    409,
  );
  assert.equal((await call(`${path}/leaderboard`)).status, 200);
  const duplicate = await call(`${adminPath}/duplicate`, {
    admin: true,
    method: "POST",
    body: {},
  });
  const copy = (
    await call(`/admin/events/${duplicate.data.id}`, { admin: true })
  ).data;
  assert.equal(copy.status, "draft");
  assert.equal(copy.players, 0);
  assert.deepEqual(copy.config.questions, config.questions);
  await call(adminPath, { admin: true, method: "DELETE", body: {} });
  assert.equal((await call(path)).status, 404);
  assert.equal(
    (
      await db
        .prepare("SELECT COUNT(*) AS n FROM attempts WHERE event_id = $1")
        .get(event.id)
    ).n,
    0,
  );
  await call("/auth/logout", { method: "POST", admin: true, body: {} });
  assert.equal((await call("/admin/events", { admin: true })).status, 401);
});
