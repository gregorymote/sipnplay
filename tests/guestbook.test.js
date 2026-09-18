import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";
import { createApp } from "../server/app.js";
import { pruneDemoAttempts } from "../server/store.js";
import { testStore } from "./helpers/database.js";
import { guestbookCsv, guestbookText } from "../shared/guestbook.js";

test("guest book is opt-in, completed-guest only, private, exportable and retained independently of results", async (t) => {
  const db = await testStore({ seedLegacy: false });
  const sibling = db.connectSibling();
  const servers = [db, sibling].map((store) =>
    createApp(store).listen(0, "127.0.0.1"),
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
  let next = 0;
  async function call(path, { method = "GET", body, cookie, token } = {}) {
    const server = servers[next++ % servers.length];
    const response = await fetch(
      `http://127.0.0.1:${server.address().port}/api${path}`,
      {
        method,
        headers: {
          "Content-Type": "application/json",
          ...(cookie ? { cookie } : {}),
          ...(token ? { "x-player-token": token } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
    );
    return {
      status: response.status,
      headers: response.headers,
      data: response.headers.get("content-type")?.includes("application/json")
        ? await response.json()
        : await response.text(),
    };
  }
  async function host(email) {
    const { id } = await db
      .prepare("INSERT INTO users (email) VALUES ($1) RETURNING id")
      .get(email);
    const cookie = randomBytes(32).toString("hex");
    await db
      .prepare(
        "INSERT INTO sessions (token, user_id, expires, authenticated_at) VALUES ($1, $2, $3, $4)",
      )
      .run(
        createHash("sha256").update(cookie).digest("hex"),
        id,
        Date.now() + 600000,
        Date.now(),
      );
    return `sip_session=${cookie}`;
  }
  const owner = await host("owner@example.com");
  const stranger = await host("other@example.com");
  const created = await call("/admin/events", {
    cookie: owner,
    method: "POST",
    body: { name: "Avery & Riley", partnerNames: ["Avery", "Riley"] },
  });
  assert.equal(created.status, 201);
  const event = created.data;
  const admin = `/admin/events/${event.id}`;
  const publicPath = `/events/${event.slug}`;
  const config = {
    ...event.config,
    questions: event.config.questions.slice(0, 1),
  };
  assert.equal(config.guestbookEnabled, false);
  async function configure(enabled, status = "live") {
    return call(admin, {
      cookie: owner,
      method: "PUT",
      body: { status, config: { ...config, guestbookEnabled: enabled } },
    });
  }
  assert.equal((await configure("true")).status, 400);
  assert.equal((await configure(false)).status, 200);
  async function guest(name, finish = true) {
    const token = randomBytes(32).toString("hex");
    assert.equal(
      (
        await call(`${publicPath}/join`, {
          method: "POST",
          body: { name, token },
        })
      ).status,
      201,
    );
    if (finish)
      assert.equal(
        (
          await call(`${publicPath}/answer`, {
            method: "POST",
            token,
            body: {
              questionId: config.questions[0].id,
              answer: config.questions[0].correct,
            },
          })
        ).status,
        200,
      );
    return token;
  }
  const token = await guest("=1+1");
  const otherToken = await guest("Morgan");
  const unfinished = await guest("Still playing", false);
  const notes = `${publicPath}/guestbook`;
  const write = (token, message) =>
    call(notes, {
      method: "PUT",
      token,
      body: { message, guest_name: "Spoofed author" },
    });
  assert.equal((await write(token, "Congratulations!")).status, 409);
  assert.equal((await configure(true)).status, 200);
  assert.equal((await call(notes)).status, 401);
  assert.equal((await write(undefined, "Anonymous")).status, 401);
  assert.equal((await write(unfinished, "Not finished")).status, 403);
  assert.equal((await call(notes, { token: unfinished })).status, 403);
  for (const invalid of ["", "   ", "x".repeat(2001), null, ["not text"]])
    assert.equal((await write(token, invalid)).status, 400);
  const saves = await Promise.all(
    ["A wonderful day", "So happy for you", "A lifetime of happiness"].map(
      (message) => write(token, message),
    ),
  );
  assert.ok(saves.every((result) => result.status === 200));
  assert.equal(new Set(saves.map((result) => result.data.entry.id)).size, 1);
  const message =
    "=SUM(1,2)\nA memory, with \"quotes\".\n<script>alert('not HTML')</script>";
  assert.equal((await write(token, message)).status, 200);
  assert.equal((await call(notes, { token })).data.entry.message, message);
  assert.equal((await call(notes, { token: otherToken })).data.entry, null);
  assert.equal((await call(publicPath)).data.guestbookEntries, undefined);
  assert.equal(
    (await call(`${publicPath}/leaderboard`)).data.rows[0].message,
    undefined,
  );
  const entries = (await call(`${admin}/guestbook`, { cookie: owner })).data
    .entries;
  assert.equal(entries.length, 1);
  assert.equal(entries[0].guest_name, "=1+1");
  assert.equal(entries[0].attempt_id, undefined);
  for (const cookie of [undefined, stranger]) {
    const expected = cookie ? 404 : 401;
    assert.equal(
      (await call(`${admin}/guestbook`, { cookie })).status,
      expected,
    );
    assert.equal(
      (await call(`${admin}/guestbook/export?format=txt`, { cookie })).status,
      expected,
    );
    assert.equal(
      (await call(`${admin}/guestbook/export?format=csv`, { cookie })).status,
      expected,
    );
    assert.equal(
      (
        await call(`${admin}/guestbook/${entries[0].id}`, {
          cookie,
          method: "DELETE",
          body: {},
        })
      ).status,
      expected,
    );
  }
  const csv = await call(`${admin}/guestbook/export?format=csv`, {
    cookie: owner,
  });
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get("content-disposition"), /attachment;/);
  assert.match(csv.data, /"'=1\+1"/);
  assert.match(csv.data, /"'=SUM\(1,2\)/);
  assert.match(csv.data, /""quotes""/);
  const text = await call(`${admin}/guestbook/export?format=txt`, {
    cookie: owner,
  });
  assert.match(text.data, /Avery & Riley\nGuest book/);
  assert.ok(text.data.includes(message));
  assert.equal(
    (await call(`${admin}/guestbook/export?format=html`, { cookie: owner }))
      .status,
    400,
  );
  assert.equal((await configure(false)).status, 200);
  assert.equal((await write(token, "Disabled")).status, 409);
  assert.equal(
    (await call(`${admin}/guestbook`, { cookie: owner })).data.entries.length,
    1,
  );
  assert.equal(
    (await call(notes, { token: otherToken, method: "DELETE", body: {} }))
      .status,
    200,
  );
  assert.equal((await call(notes, { token })).data.entry.message, message);
  assert.equal(
    (await call(notes, { token, method: "DELETE", body: {} })).status,
    200,
  );
  assert.equal((await call(notes, { token })).data.entry, null);
  await configure(true);
  await write(token, "Keep this note");
  const second = await write(otherToken, "Remove this note");
  assert.equal(
    (
      await call(`${admin}/guestbook/${second.data.entry.id}`, {
        cookie: owner,
        method: "DELETE",
        body: {},
      })
    ).status,
    200,
  );
  const duplicate = await call(`${admin}/duplicate`, {
    cookie: owner,
    method: "POST",
    body: {},
  });
  assert.equal(
    (
      await call(`/admin/events/${duplicate.data.id}/guestbook`, {
        cookie: owner,
      })
    ).data.entries.length,
    0,
  );
  await configure(true, "closed");
  assert.equal(
    (await write(token, "A final wish after the celebration")).status,
    200,
  );
  await db
    .prepare("UPDATE events SET closed_at = $1 WHERE id = $2")
    .run(Date.now() - 91 * 86400000, event.id);
  await pruneDemoAttempts(db);
  const retained = await db
    .prepare(
      "SELECT attempt_id, message FROM guestbook_entries WHERE event_id = $1",
    )
    .get(event.id);
  assert.equal(retained.attempt_id, null);
  assert.equal(retained.message, "A final wish after the celebration");
  assert.equal((await call(notes, { token })).status, 401);
  assert.equal(
    (await call(`${admin}/guestbook/export?format=txt`, { cookie: owner }))
      .status,
    200,
  );
  assert.equal(
    (await call("/events/sip-and-play-demo/guestbook", { token })).status,
    404,
  );
  assert.equal(
    (await call(admin, { cookie: owner, method: "DELETE", body: {} })).status,
    200,
  );
  assert.equal(
    (await db.prepare("SELECT COUNT(*) AS n FROM guestbook_entries").get()).n,
    0,
  );
});

test("guest book exports preserve Unicode, lines and quotes and neutralize spreadsheet formulas", () => {
  const date = new Date("2026-09-18T15:00:00Z");
  const entries = [
    {
      guest_name: " \t=1+1",
      message: 'First line\n"Cheers", Zoe!',
      created: date,
      updated: date,
    },
  ];
  const csv = guestbookCsv(entries);
  assert.ok(csv.startsWith("\uFEFF"));
  assert.ok(csv.includes('"\' \t=1+1"'));
  assert.ok(csv.includes('First line\n""Cheers"", Zoe!'));
  assert.ok(csv.includes(date.toISOString()));
  assert.ok(
    guestbookText("Avery & Riley", entries).includes(entries[0].message),
  );
});
