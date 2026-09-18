import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID, createHash, scryptSync } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pruneDemoAttempts } from "../server/store.js";
import { testStore } from "./helpers/database.js";
import { importSqlite } from "../server/import-sqlite.js";
import { createApp } from "../server/app.js";
import { template } from "../server/template.js";

const password = "a-long-test-password";
const digest = (value) => createHash("sha256").update(value).digest("hex");

async function fixture(t, options = {}, providedDb) {
  const db = providedDb || (await testStore());
  const profiles = new Map();
  const server = createApp(db, {
    googleClientId: "test-google-client",
    bootstrapToken: "test-bootstrap",
    verifyGoogle: async (credential) => {
      if (!profiles.has(credential)) throw new Error("Invalid signature");
      return profiles.get(credential);
    },
    ...options,
  }).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await db.close();
  });
  const base = `http://127.0.0.1:${server.address().port}/api`;
  function client() {
    const cookies = new Map();
    return {
      cookies,
      async call(path, method = "GET", body, headers = {}) {
        const response = await fetch(base + path, {
          method,
          headers: {
            "Content-Type": "application/json",
            cookie: [...cookies]
              .map(([key, value]) => `${key}=${value}`)
              .join("; "),
            ...headers,
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
        for (const value of response.headers.getSetCookie()) {
          const [key, ...rest] = value.split(";")[0].split("=");
          if (rest.join("=")) cookies.set(key, rest.join("="));
          else cookies.delete(key);
        }
        return { status: response.status, data: await response.json() };
      },
    };
  }
  async function googleLogin(who, subject, email, overrides = {}) {
    const challenge = await who.call("/auth/google/challenge", "POST", {});
    assert.equal(challenge.status, 200);
    const credential = randomUUID();
    profiles.set(credential, {
      sub: subject,
      email,
      email_verified: true,
      name: subject,
      nonce: challenge.data.nonce,
      ...overrides,
    });
    return who.call("/auth/google", "POST", { credential, role: "operator" });
  }
  async function bootstrap() {
    const operator = client();
    assert.equal(
      (
        await operator.call("/auth/setup", "POST", {
          email: "operator@example.com",
          password,
          bootstrapToken: "test-bootstrap",
        })
      ).status,
      200,
    );
    return operator;
  }
  return { db, client, profiles, googleLogin, bootstrap };
}

test("separate hosts cannot read, mutate, copy, export, or moderate one another's events", async (t) => {
  const { db, client, googleLogin, bootstrap } = await fixture(t);
  const operator = await bootstrap();
  const alice = client();
  const bob = client();
  const guest = client();
  assert.equal(
    (await googleLogin(alice, "alice-google", "alice@gmail.com")).status,
    200,
  );
  assert.equal(
    (await googleLogin(bob, "bob-google", "bob@gmail.com")).status,
    200,
  );
  const aliceUser = (await alice.call("/auth/status")).data.user;
  const bobUser = (await bob.call("/auth/status")).data.user;
  assert.equal(aliceUser.role, "host");
  assert.deepEqual((await alice.call("/admin/events")).data, []);
  assert.deepEqual((await bob.call("/admin/events")).data, []);
  assert.equal((await alice.call("/operator/users")).status, 403);
  const event = (
    await alice.call("/admin/events", "POST", {
      name: "Alice's wedding",
      partnerNames: ["Alex", "Sam"],
      owner_id: bobUser.id,
    })
  ).data;
  const bobEvent = (
    await bob.call("/admin/events", "POST", {
      name: "Bob's wedding",
      partnerNames: ["Bobby", "Robin"],
    })
  ).data;
  const path = `/admin/events/${event.id}`;
  const config = {
    ...event.config,
    questions: event.config.questions.slice(0, 1),
  };
  assert.equal(
    (
      await alice.call(path, "PUT", {
        config,
        status: "live",
        owner_id: bobUser.id,
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await db
        .prepare("SELECT owner_id FROM events WHERE id = $1")
        .get(event.id)
    ).owner_id,
    aliceUser.id,
  );
  for (const intruder of [bob, operator]) {
    for (const [suffix, method, body] of [
      ["", "GET"],
      ["", "PUT", { config, status: "closed" }],
      ["", "DELETE", {}],
      ["/duplicate", "POST", {}],
      ["/results", "GET"],
    ]) {
      assert.equal(
        (await intruder.call(path + suffix, method, body)).status,
        404,
        `${method} ${suffix} is owner-scoped`,
      );
    }
  }
  assert.deepEqual(
    (await bob.call("/admin/events")).data.map((row) => row.id),
    [bobEvent.id],
  );
  const publicPath = `/events/${event.slug}`;
  assert.equal((await guest.call(publicPath)).status, 200);
  assert.equal((await guest.call(publicPath)).data.owner_id, undefined);
  const token = randomBytes(32).toString("hex");
  const attempt = (
    await guest.call(`${publicPath}/join`, "POST", { name: "Guest", token })
  ).data;
  await guest.call(
    `${publicPath}/answer`,
    "POST",
    { questionId: config.questions[0].id, answer: config.questions[0].correct },
    { "x-player-token": token },
  );
  assert.equal(
    (await bob.call(`${path}/results/${attempt.id}`, "PUT", { hidden: true }))
      .status,
    404,
  );
  assert.equal(
    (
      await alice.call(
        `/admin/events/${bobEvent.id}/results/${attempt.id}`,
        "PUT",
        { hidden: true },
      )
    ).status,
    404,
  );
  assert.equal(
    (await alice.call(`${path}/results/${attempt.id}`, "PUT", { hidden: true }))
      .status,
    200,
  );
  assert.equal(
    (await guest.call(`${publicPath}/leaderboard`)).data.rows.length,
    0,
  );
  assert.equal((await alice.call(`${path}/results`)).data.rows[0].hidden, 1);
  assert.equal(
    (
      await guest.call(`${publicPath}/attempt`, "GET", undefined, {
        "x-player-token": token,
      })
    ).data.score,
    1,
  );
  const copy = (await alice.call(`${path}/duplicate`, "POST", {})).data;
  assert.equal(
    (await db.prepare("SELECT owner_id FROM events WHERE id = $1").get(copy.id))
      .owner_id,
    aliceUser.id,
  );
  assert.equal((await bob.call(`/admin/events/${copy.id}`)).status, 404);
  assert.equal(
    (
      await alice.call("/admin/events", "POST", {
        name: "Third",
        partnerNames: ["A", "B"],
      })
    ).status,
    201,
  );
  assert.equal(
    (
      await alice.call("/admin/events", "POST", {
        name: "Fourth",
        partnerNames: ["A", "B"],
      })
    ).status,
    409,
  );
  assert.equal((await alice.call(`${path}/duplicate`, "POST", {})).status, 409);
  assert.equal(
    (
      await bob.call("/admin/events", "POST", {
        name: "Bob's second",
        partnerNames: ["A", "B"],
      })
    ).status,
    201,
  );
  assert.equal(
    (await alice.call(path, "PUT", { config, status: "closed" })).status,
    200,
  );
  assert.equal(
    (
      await alice.call("/admin/events", "POST", {
        name: "Fourth",
        partnerNames: ["A", "B"],
      })
    ).status,
    201,
  );
  assert.equal(
    (await alice.call(path, "PUT", { config, status: "live" })).status,
    409,
  );
  await db
    .prepare("UPDATE events SET closed_at = $1 WHERE id = $2")
    .run(Date.now() - 91 * 86400000, event.id);
  await pruneDemoAttempts(db);
  assert.equal((await alice.call(`${path}/results`)).data.rows.length, 0);
  assert.equal((await alice.call(path)).data.locked, 1);
  const changed = structuredClone(config);
  changed.questions[0].correct = 3;
  assert.equal(
    (await alice.call(path, "PUT", { config: changed, status: "closed" }))
      .status,
    409,
  );
  assert.equal(
    (
      await guest.call(`${publicPath}/report`, "POST", {
        reason: "An inappropriate question",
      })
    ).status,
    200,
  );
  assert.equal((await bob.call("/operator/reports")).status, 403);
  const report = (await operator.call("/operator/reports")).data[0];
  assert.equal(report.owner_id, aliceUser.id);
  assert.equal(
    (await operator.call(`/operator/reports/${report.id}`, "PUT", {})).status,
    200,
  );
  assert.equal(
    (
      await operator.call(`/operator/users/${aliceUser.id}`, "PUT", {
        status: "suspended",
      })
    ).status,
    200,
  );
  assert.equal((await alice.call("/admin/events")).status, 401);
  assert.equal((await guest.call(publicPath)).status, 404);
  assert.equal(
    (await googleLogin(client(), "alice-google", "alice@gmail.com")).status,
    403,
  );
  await operator.call(`/operator/users/${aliceUser.id}`, "PUT", {
    status: "active",
  });
  assert.equal(
    (await googleLogin(alice, "alice-google", "changed-address@gmail.com"))
      .status,
    200,
    "Google subject, not email, identifies returning accounts",
  );
  assert.equal((await alice.call(path)).status, 200);
  assert.equal(
    (await bob.call("/account", "DELETE", { confirmation: "NO" })).status,
    400,
  );
  assert.equal(
    (await bob.call("/account", "DELETE", { confirmation: "DELETE" })).status,
    200,
  );
  assert.equal((await bob.call("/admin/events")).status, 401);
  assert.equal(
    await db.prepare("SELECT id FROM users WHERE id = $1").get(bobUser.id),
    undefined,
  );
  assert.equal(
    await db.prepare("SELECT id FROM events WHERE id = $1").get(bobEvent.id),
    undefined,
  );
  assert.equal((await alice.call(path)).status, 200);
  assert.equal(
    (await operator.call("/account", "DELETE", { confirmation: "DELETE" }))
      .status,
    409,
    "the last operator cannot accidentally delete service administration",
  );
});

test("Google tokens are verified, nonce-bound, single use, and never auto-link existing emails", async (t) => {
  const { client, profiles, googleLogin, bootstrap, db } = await fixture(t);
  const operator = await bootstrap();
  assert.equal(
    (await googleLogin(client(), "spoof", "operator@example.com")).status,
    409,
  );
  assert.equal(
    (await db.prepare("SELECT COUNT(*) AS n FROM identities").get()).n,
    0,
  );
  const stranger = client();
  assert.equal(
    (await stranger.call("/auth/google", "POST", { credential: "bad" })).status,
    401,
  );
  const nonce = (await stranger.call("/auth/google/challenge", "POST", {})).data
    .nonce;
  assert.equal(
    (
      await stranger.call("/auth/google", "POST", {
        credential: "invalid-signature",
      })
    ).status,
    401,
  );
  profiles.set("wrong-nonce", {
    sub: "stranger",
    email: "stranger@gmail.com",
    email_verified: true,
    nonce: "wrong",
  });
  assert.equal(
    (await stranger.call("/auth/google", "POST", { credential: "wrong-nonce" }))
      .status,
    401,
  );
  profiles.set("unverified", {
    sub: "stranger",
    email: "stranger@gmail.com",
    email_verified: false,
    nonce,
  });
  assert.equal(
    (await stranger.call("/auth/google", "POST", { credential: "unverified" }))
      .status,
    401,
  );
  profiles.set("valid", {
    sub: "stranger",
    email: "stranger@gmail.com",
    email_verified: true,
    nonce,
  });
  const otherBrowser = client();
  await otherBrowser.call("/auth/google/challenge", "POST", {});
  assert.equal(
    (await otherBrowser.call("/auth/google", "POST", { credential: "valid" }))
      .status,
    401,
  );
  assert.equal(
    (await stranger.call("/auth/google", "POST", { credential: "valid" }))
      .status,
    200,
  );
  stranger.cookies.set("sip_google_nonce", nonce);
  assert.equal(
    (await stranger.call("/auth/google", "POST", { credential: "valid" }))
      .status,
    401,
  );
  await db
    .prepare(
      "UPDATE sessions SET authenticated_at = 0 WHERE user_id = (SELECT id FROM users WHERE email = 'operator@example.com')",
    )
    .run();
  assert.equal(
    (await googleLogin(operator, "operator-google", "operator@example.com"))
      .status,
    403,
  );
  assert.equal(
    (await operator.call("/auth/reauthenticate", "POST", { password })).status,
    200,
  );
  assert.equal(
    (await googleLogin(operator, "operator-google", "operator@example.com"))
      .status,
    200,
  );
  assert.equal(
    (await operator.call("/auth/status")).data.user.googleLinked,
    true,
  );
  assert.equal(
    (await googleLogin(client(), "operator-google", "operator@example.com"))
      .status,
    200,
  );
  assert.equal(
    (await googleLogin(operator, "another-google", "operator@example.com"))
      .status,
    409,
  );
  const first = client();
  await first.call("/auth/google/challenge", "POST", {});
  await db.prepare("UPDATE auth_challenges SET expires = 0").run();
  assert.equal(
    (await first.call("/auth/google", "POST", { credential: "valid" })).status,
    401,
  );
});

test("public Google signup never grants operator access and production bootstrap is closed by default", async (t) => {
  const { client, googleLogin } = await fixture(t, {
    bootstrapToken: "",
    production: true,
  });
  const host = client();
  assert.equal((await host.call("/auth/status")).data.setup, false);
  assert.equal(
    (
      await host.call("/auth/setup", "POST", {
        email: "first@example.com",
        password,
      })
    ).status,
    409,
  );
  assert.equal(
    (await googleLogin(host, "first-host", "first@gmail.com")).status,
    200,
  );
  assert.equal((await host.call("/auth/status")).data.user.role, "host");
  assert.deepEqual((await host.call("/admin/events")).data, []);
  assert.equal((await host.call("/operator/users")).status, 403);
});

test("SQLite import preserves accounts, sessions, links and scores without changing the source", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "sip-ownership-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, "legacy.sqlite");
  const old = new DatabaseSync(path);
  old.exec(`CREATE TABLE admins (id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, password TEXT NOT NULL);
    CREATE TABLE sessions (token TEXT PRIMARY KEY, admin_id INTEGER REFERENCES admins(id), expires INTEGER NOT NULL);
    CREATE TABLE events (id TEXT PRIMARY KEY, slug TEXT UNIQUE NOT NULL, status TEXT NOT NULL, config TEXT NOT NULL, created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE attempts (id TEXT PRIMARY KEY, event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE, token TEXT UNIQUE NOT NULL, name TEXT NOT NULL, answers TEXT NOT NULL DEFAULT '[]', score INTEGER NOT NULL DEFAULT 0, completed INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL); INSERT INTO settings VALUES ('seeded','true');`);
  const encoded = `salt:${scryptSync(password, "salt", 64).toString("hex")}`;
  await old
    .prepare("INSERT INTO admins VALUES (7, ?, ?)")
    .run("legacy@example.com", encoded);
  await old
    .prepare("INSERT INTO sessions VALUES (?, 7, ?)")
    .run(digest("legacy-cookie"), Date.now() + 600000);
  const config = { ...template(), name: "Our existing custom wedding" };
  await old
    .prepare(
      "INSERT INTO events (id, slug, status, config) VALUES ('existing', 'our-original-link', 'live', ?)",
    )
    .run(JSON.stringify(config));
  await old
    .prepare(
      "INSERT INTO attempts (id, event_id, token, name, answers, score, completed) VALUES ('old-guest', 'existing', 'old-token', 'Original guest', '[0]', 1, 1)",
    )
    .run();
  old.close();
  const db = await testStore({ seedLegacy: false });
  await importSqlite(db, path);
  assert.equal(
    (
      await db
        .prepare("SELECT id, role FROM users WHERE email = $1")
        .get("legacy@example.com")
    ).id,
    7,
  );
  assert.equal(
    (
      await db
        .prepare(
          "SELECT password_hash FROM password_credentials WHERE user_id = 7",
        )
        .get()
    ).password_hash,
    encoded,
  );
  const event = await db
    .prepare("SELECT * FROM events WHERE id = 'existing'")
    .get();
  assert.equal(event.owner_id, 7);
  assert.equal(event.slug, "our-original-link");
  assert.equal(event.locked, 1);
  assert.equal(event.retention_days, null);
  assert.deepEqual(JSON.parse(event.config), config);
  assert.equal(
    (
      await db
        .prepare("SELECT score FROM attempts WHERE id = 'old-guest'")
        .get()
    ).score,
    1,
  );
  assert.equal(
    (
      await db
        .prepare("SELECT user_id FROM sessions WHERE token = $1")
        .get(digest("legacy-cookie"))
    ).user_id,
    7,
  );
  await assert.rejects(importSqlite(db, path), /empty destination/);
  const backup = new DatabaseSync(path, {
    readOnly: true,
  });
  assert.equal((await backup.prepare("SELECT id FROM admins").get()).id, 7);
  backup.close();
  const { client } = await fixture(t, {}, db);
  const legacy = client();
  legacy.cookies.set("sip_session", "legacy-cookie");
  assert.equal((await legacy.call("/admin/events/existing")).status, 200);
  await legacy.call("/auth/logout", "POST", {});
  assert.equal(
    (
      await legacy.call("/auth/login", "POST", {
        email: "legacy@example.com",
        password,
      })
    ).status,
    200,
  );
});
