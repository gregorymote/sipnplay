import express from "express";
import deployment from "../vercel.json" with { type: "json" };
import {
  randomUUID,
  randomBytes,
  createHash,
  timingSafeEqual,
} from "node:crypto";
import { isIP } from "node:net";
import { template } from "./template.js";
import { DEMO_ID, pruneDemoAttempts, atomicRoute } from "./store.js";
import { createAuth } from "./auth.js";
import {
  managedEvent,
  encodePasscode,
  requireEventAccess,
  unlockEvent,
} from "./event-access.js";
import { eventCopyFields } from "../shared/event-copy.js";
import { covers, artworkOptions } from "../shared/covers.js";
import {
  GUESTBOOK_MAX_LENGTH,
  guestbookCsv,
  guestbookText,
} from "../shared/guestbook.js";

function validatePartners(names) {
  if (!Array.isArray(names) || names.length !== 2)
    throw fail(400, "Enter both partners' names.");
  return names.map((name, i) => clean(name, 40, `Partner ${i + 1} name`));
}

const hash = (value) => createHash("sha256").update(value).digest("hex");
const fail = (status, message) => Object.assign(new Error(message), { status });
const clean = (value, max, label) => {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max)
    throw fail(400, `${label} must be between 1 and ${max} characters.`);
  return value.trim();
};

function validateConfig(input, existing = {}) {
  if (
    input.guestbookEnabled != null &&
    typeof input.guestbookEnabled !== "boolean"
  )
    throw fail(400, "Choose whether to enable the guest book.");
  const pageText = {};
  if (
    input.pageText != null &&
    (typeof input.pageText !== "object" || Array.isArray(input.pageText))
  )
    throw fail(400, "Page text must be an object.");
  for (const { key, label, maxLength } of eventCopyFields) {
    const value = input.pageText?.[key];
    if (value == null || value === "") continue;
    if (typeof value !== "string") throw fail(400, `${label} must be text.`);
    if (!value.trim()) continue;
    pageText[key] = clean(value, maxLength, label);
  }
  const config = {
    pageText,
    name: clean(input.name, 80, "Event name"),
    ...(input.partnerNames
      ? { partnerNames: validatePartners(input.partnerNames) }
      : {}),
    date: input.date || "",
    venue: String(input.venue || "").slice(0, 160),
    welcome: clean(input.welcome, 400, "Welcome message"),
    closing: clean(input.closing, 400, "Thank-you message"),
    accent: input.accent,
    theme: input.theme,
    image: String(input.image || ""),
    gameType: "trivia",
    guestbookEnabled:
      input.guestbookEnabled ?? existing.guestbookEnabled ?? false,
  };
  if (!/^#[0-9a-f]{6}$/i.test(config.accent))
    throw fail(400, "Choose a valid accent color.");
  if (!["garden", "editorial", "romantic"].includes(config.theme))
    throw fail(400, "Choose a valid theme.");
  if (
    config.date &&
    (!/^\d{4}-\d{2}-\d{2}$/.test(config.date) ||
      !Number.isFinite(Date.parse(config.date)))
  )
    throw fail(400, "Choose a valid date.");
  if (input.coverId != null) {
    const cover = covers.find((cover) => cover.id === input.coverId);
    if (!cover) throw fail(400, "Choose a cover from the library.");
    config.coverId = cover.id;
    config.image = cover.image;
  } else if (
    !covers.some((cover) => cover.image === config.image) &&
    config.image !== existing.image
  ) {
    throw fail(400, "Choose a cover from the library.");
  }
  if (input.coverBackground != null) {
    if (
      typeof input.coverBackground !== "string" ||
      !/^#[0-9a-f]{6}$/i.test(input.coverBackground)
    )
      throw fail(400, "Choose a valid cover background color.");
    config.coverBackground = input.coverBackground;
  }
  if (input.coverArt != null) {
    if (!artworkOptions.some((art) => art.id === input.coverArt))
      throw fail(400, "Choose a valid line-art design.");
    config.coverArt = input.coverArt;
  }
  if (
    !Array.isArray(input.questions) ||
    input.questions.length < 1 ||
    input.questions.length > 50
  )
    throw fail(400, "Add between 1 and 50 questions.");
  const ids = new Set();
  config.questions = input.questions.map((q) => {
    const id = clean(q.id, 80, "Question ID");
    if (ids.has(id)) throw fail(400, "Question IDs must be unique.");
    ids.add(id);
    if (!Array.isArray(q.options) || q.options.length !== 4)
      throw fail(400, "Each question needs four answers.");
    if (!Number.isInteger(q.correct) || q.correct < 0 || q.correct > 3)
      throw fail(400, "Choose a correct answer for every question.");
    return {
      id,
      prompt: clean(q.prompt, 240, "Question"),
      options: q.options.map((o) => clean(o, 160, "Answer")),
      correct: q.correct,
    };
  });
  return config;
}

export function createApp(db, options = {}) {
  const app = express();
  if (process.env.TRUST_PROXY)
    app.set(
      "trust proxy",
      process.env.TRUST_PROXY.split(",")
        .map((value) => value.trim())
        .filter(Boolean),
    );
  const auth = createAuth(db, options);
  async function mutationKeys(req) {
    const keys = [];
    if (req.user) keys.push(`host:${req.user.id}`);
    if (req.params.userId) keys.push("accounts", `host:${req.params.userId}`);
    if (req.params.id) keys.push(`event:${req.params.id}`);
    if (req.params.slug) {
      const row = await db
        .prepare("SELECT id, owner_id FROM events WHERE slug = $1")
        .get(req.params.slug);
      if (row) {
        keys.push(`event:${row.id}`);
        if (row.owner_id) keys.push(`host:${row.owner_id}`);
      }
    }
    if (req.body?.token && typeof req.body.token === "string")
      keys.push(`player:${hash(req.body.token)}`);
    return keys;
  }
  const positive = (value, fallback) =>
    Number.isSafeInteger(Number(value)) && Number(value) > 0
      ? Number(value)
      : fallback;
  const maxActiveEvents = positive(
    options.maxActiveEvents ?? process.env.MAX_ACTIVE_EVENTS,
    3,
  );
  const maxEvents = positive(options.maxEvents ?? process.env.MAX_EVENTS, 20);
  const retentionDays = positive(process.env.RESULT_RETENTION_DAYS, 90);
  app.disable("x-powered-by");
  if (options.securityHeaders ?? process.env.NODE_ENV === "production") {
    const headers = deployment.headers.find(
      (rule) => rule.source === "/(.*)",
    ).headers;
    app.use((_req, res, next) => {
      for (const { key, value } of headers) res.set(key, value);
      next();
    });
  }
  app.use(express.json({ limit: "100kb" }));
  app.use("/api", (req, res, next) => {
    res.set("Cache-Control", "no-store");
    res.set("X-Robots-Tag", "noindex, nofollow, noarchive");
    res.set("X-Content-Type-Options", "nosniff");
    if (!["GET", "HEAD"].includes(req.method)) {
      const origin = req.get("origin");
      if (origin) {
        try {
          if (new URL(origin).host !== req.get("host")) throw new Error();
        } catch {
          return next(fail(403, "Request origin is not allowed."));
        }
      }
      if (!req.is("application/json"))
        return next(fail(415, "Send JSON data."));
    }
    next();
  });

  function rateLimit(bucket, max) {
    return async (req, res, next) => {
      const now = Date.now();
      const forwarded =
        process.env.VERCEL === "1"
          ? req.get("x-forwarded-for")?.split(",")[0].trim()
          : null;
      const ip = forwarded && isIP(forwarded) ? forwarded : req.ip;
      const key = hash(`${bucket}:${req.user?.id ?? ip}`);
      const value = await db
        .prepare(
          `INSERT INTO rate_limits (key, count, expires) VALUES ($1, 1, $2)
        ON CONFLICT (key) DO UPDATE SET
          count = CASE WHEN rate_limits.expires <= $3 THEN 1 ELSE rate_limits.count + 1 END,
          expires = CASE WHEN rate_limits.expires <= $3 THEN $2 ELSE rate_limits.expires END
        RETURNING count`,
        )
        .get(key, now + 60000, now);
      if (value.count > max) {
        res.set("Retry-After", "60");
        return next(
          fail(429, "Too many requests. Please try again in a minute."),
        );
      }
      next();
    };
  }
  const ownedEvent = async (req) => {
    const row = await db
      .prepare(
        "SELECT * FROM events WHERE id = $1 AND owner_id = $2 AND id != $3",
      )
      .get(req.params.id, req.user.id, DEMO_ID);
    if (!row) throw fail(404, "This event could not be found.");
    return { ...row, config: JSON.parse(row.config) };
  };
  async function checkEventLimit(userId, existingId = null) {
    const counts = await db
      .prepare(
        "SELECT COUNT(*)::integer AS total, COUNT(*) FILTER (WHERE status != 'closed')::integer AS active FROM events WHERE owner_id = $1 AND id != $2",
      )
      .get(userId, existingId || "");
    if (!existingId && counts.total >= maxEvents)
      throw fail(
        409,
        `Your account can hold ${maxEvents} events. Delete an old event to make room.`,
      );
    if (counts.active >= maxActiveEvents)
      throw fail(
        409,
        `You can have ${maxActiveEvents} active events. End an event before adding or reopening another.`,
      );
  }
  const eventBy = async (field, value) => {
    if (field === "id" && value === DEMO_ID)
      throw fail(404, "This event could not be found.");
    const row = await db
      .prepare(`SELECT * FROM events WHERE ${field} = $1`)
      .get(value);
    if (!row) throw fail(404, "This event could not be found.");
    return { ...row, config: JSON.parse(row.config) };
  };
  const publicEvent = async (req, unlocking = false) => {
    const slug = req.params.slug;
    const event = await eventBy("slug", slug);
    if (
      event.id !== DEMO_ID &&
      !(await db
        .prepare("SELECT id FROM users WHERE id = $1 AND status = 'active'")
        .get(event.owner_id))
    )
      throw fail(404, "This event could not be found.");
    if (event.status === "draft")
      throw fail(404, "This event is not open yet.");
    if (!unlocking) await requireEventAccess(db, req, event);
    return event;
  };
  const stats = async (id) =>
    await db
      .prepare(
        "SELECT COUNT(*)::integer AS players, COALESCE(SUM(completed), 0)::integer AS finished FROM attempts WHERE event_id = $1",
      )
      .get(id);
  const attemptFor = async (req, event) => {
    const token = req.get("x-player-token");
    const attempt =
      token &&
      (await db
        .prepare(
          "SELECT * FROM attempts WHERE token = $1 AND event_id = $2 AND (event_id != 'public-demo' OR created > CURRENT_TIMESTAMP - INTERVAL '24 hours')",
        )
        .get(hash(token), event.id));
    if (!attempt) throw fail(401, "Join this event to start playing.");
    return { ...attempt, answers: JSON.parse(attempt.answers) };
  };
  function progress(attempt, event) {
    const { questions } = event.config;
    const index = attempt.answers.length;
    const current = questions[index];
    return {
      id: attempt.id,
      name: attempt.name,
      index,
      total: questions.length,
      completed: Boolean(attempt.completed),
      question: current && {
        id: current.id,
        prompt: current.prompt,
        options: current.options,
      },
      ...(attempt.completed
        ? {
            score: attempt.score,
            review: questions.map((q, i) => ({
              ...q,
              chosen: attempt.answers[i],
            })),
          }
        : {}),
    };
  }
  async function leaderboard(event, includeHidden = false) {
    const rows = await db
      .prepare(
        "SELECT id, name, score, hidden FROM attempts WHERE event_id = $1 AND completed = 1 AND ($2 = 1 OR hidden = 0) ORDER BY score DESC, created ASC, id ASC",
      )
      .all(event.id, Number(includeHidden));
    let rank = 0;
    return rows.map((row, i) => {
      if (!i || row.score !== rows[i - 1].score) rank = i + 1;
      return { ...row, rank };
    });
  }

  app.get("/api/health", async (_req, res) => {
    await db.prepare("SELECT 1 FROM schema_migrations LIMIT 1").get();
    res.json({ ok: true });
  });
  app.get("/api/cron/cleanup", async (req, res) => {
    const secret = options.cronSecret ?? process.env.CRON_SECRET;
    if (
      !secret ||
      !timingSafeEqual(
        Buffer.from(hash(req.get("authorization") || "")),
        Buffer.from(hash(`Bearer ${secret}`)),
      )
    )
      throw fail(401, "Unauthorized.");
    await pruneDemoAttempts(db);
    res.json({ ok: true });
  });
  auth.routes(app, rateLimit);

  app.post(
    "/api/events/:slug/unlock",
    rateLimit("guest-passcode", 60),
    atomicRoute(
      db,
      async (req, res) => {
        const event = await publicEvent(req, true);
        await unlockEvent(
          db,
          req,
          res,
          event,
          options.production ?? process.env.NODE_ENV === "production",
        );
      },
      mutationKeys,
    ),
  );

  app.get(
    "/api/events/:slug",
    rateLimit("event-lookup", 1200),
    async (req, res) => {
      const event = await publicEvent(req);
      const { questions, ...config } = event.config;
      res.json({
        id: event.id,
        slug: event.slug,
        status: event.status,
        ...config,
        count: questions.length,
        isDemo: event.id === DEMO_ID,
      });
    },
  );
  app.get("/api/events/:slug/leaderboard", async (req, res) => {
    const event = await publicEvent(req);
    if (event.id === DEMO_ID)
      throw fail(404, "The demo does not have a shared leaderboard.");
    res.json({
      rows: await leaderboard(event),
      total: event.config.questions.length,
      ...(await stats(event.id)),
    });
  });
  app.post(
    "/api/events/:slug/join",
    rateLimit("join", 600),
    atomicRoute(
      db,
      async (req, res) => {
        const event = await publicEvent(req);
        if (event.status !== "live")
          throw fail(
            409,
            "This event has ended. You can still see the leaderboard.",
          );
        const token = clean(req.body.token, 64, "Player token");
        if (!/^[a-f0-9]{64}$/.test(token))
          throw fail(400, "Invalid player token.");
        await db
          .prepare(
            "DELETE FROM attempts WHERE token = $1 AND event_id = 'public-demo' AND created <= CURRENT_TIMESTAMP - INTERVAL '24 hours'",
          )
          .run(hash(token));
        const existing = await db
          .prepare("SELECT * FROM attempts WHERE token = $1")
          .get(hash(token));
        if (existing) {
          if (existing.event_id !== event.id)
            throw fail(409, "This player token belongs to another event.");
          return res.json(
            progress(
              { ...existing, answers: JSON.parse(existing.answers) },
              event,
            ),
          );
        }
        const name = clean(req.body.name, 32, "Display name");
        const id = randomUUID();
        await db
          .prepare(
            "INSERT INTO attempts (id, event_id, token, name) VALUES ($1, $2, $3, $4)",
          )
          .run(id, event.id, hash(token), name);
        await db
          .prepare("UPDATE events SET locked = 1 WHERE id = $1")
          .run(event.id);
        res
          .status(201)
          .json(progress({ id, name, answers: [], completed: false }, event));
      },
      mutationKeys,
    ),
  );
  app.get("/api/events/:slug/attempt", async (req, res) => {
    const event = await publicEvent(req);
    res.json(progress(await attemptFor(req, event), event));
  });
  app.post(
    "/api/events/:slug/answer",
    atomicRoute(
      db,
      async (req, res) => {
        const event = await publicEvent(req);
        if (event.status !== "live")
          throw fail(
            409,
            "This event has ended. Your previous answers are saved.",
          );
        const attempt = await attemptFor(req, event);
        if (attempt.completed) return res.json(progress(attempt, event));
        const q = event.config.questions[attempt.answers.length];
        if (req.body.questionId !== q.id)
          throw fail(
            409,
            "This question was already answered. Refresh to continue.",
          );
        if (
          !Number.isInteger(req.body.answer) ||
          req.body.answer < 0 ||
          req.body.answer > 3
        )
          throw fail(400, "Choose an answer.");
        attempt.answers.push(req.body.answer);
        attempt.score += Number(req.body.answer === q.correct);
        attempt.completed = Number(
          attempt.answers.length === event.config.questions.length,
        );
        await db
          .prepare(
            "UPDATE attempts SET answers = $1, score = $2, completed = $3 WHERE id = $4",
          )
          .run(
            JSON.stringify(attempt.answers),
            attempt.score,
            attempt.completed,
            attempt.id,
          );
        res.json(progress(attempt, event));
      },
      mutationKeys,
    ),
  );

  app.use("/api/admin", auth.requireUser);
  async function completedGuest(req) {
    const event = await publicEvent(req);
    if (event.id === DEMO_ID)
      throw fail(404, "The demo does not have a guest book.");
    const attempt = await attemptFor(req, event);
    if (!attempt.completed)
      throw fail(403, "Finish trivia before signing the guest book.");
    return { event, attempt };
  }
  app.get("/api/events/:slug/guestbook", async (req, res) => {
    const { event, attempt } = await completedGuest(req);
    const entry = await db
      .prepare(
        "SELECT id, message, created, updated FROM guestbook_entries WHERE event_id = $1 AND attempt_id = $2",
      )
      .get(event.id, attempt.id);
    res.json({ entry: entry || null });
  });
  app.put(
    "/api/events/:slug/guestbook",
    rateLimit("guestbook", 600),
    atomicRoute(
      db,
      async (req, res) => {
        const { event, attempt } = await completedGuest(req);
        if (!event.config.guestbookEnabled)
          throw fail(409, "This guest book is not accepting notes.");
        const message = clean(
          req.body.message,
          GUESTBOOK_MAX_LENGTH,
          "Your note",
        );
        const entry = await db
          .prepare(
            `INSERT INTO guestbook_entries (id, event_id, attempt_id, guest_name, message)
      VALUES ($1, $2, $3, $4, $5) ON CONFLICT (attempt_id) DO UPDATE SET message = EXCLUDED.message, updated = CURRENT_TIMESTAMP
      RETURNING id, message, created, updated`,
          )
          .get(randomUUID(), event.id, attempt.id, attempt.name, message);
        res.json({ entry });
      },
      mutationKeys,
    ),
  );
  app.delete(
    "/api/events/:slug/guestbook",
    rateLimit("guestbook", 600),
    atomicRoute(
      db,
      async (req, res) => {
        const { event, attempt } = await completedGuest(req);
        await db
          .prepare(
            "DELETE FROM guestbook_entries WHERE event_id = $1 AND attempt_id = $2",
          )
          .run(event.id, attempt.id);
        res.json({ ok: true });
      },
      mutationKeys,
    ),
  );
  async function guestbookEntries(eventId) {
    return db
      .prepare(
        "SELECT id, guest_name, message, created, updated FROM guestbook_entries WHERE event_id = $1 ORDER BY created ASC, id ASC",
      )
      .all(eventId);
  }
  app.get("/api/admin/events/:id/guestbook", async (req, res) => {
    const event = await ownedEvent(req);
    res.json({ entries: await guestbookEntries(event.id) });
  });
  app.get("/api/admin/events/:id/guestbook/export", async (req, res) => {
    const event = await ownedEvent(req);
    const format = req.query.format;
    if (!["csv", "txt"].includes(format))
      throw fail(400, "Choose CSV or text format.");
    const entries = await guestbookEntries(event.id);
    res.attachment(`guestbook-${event.id}.${format}`);
    res.type(format === "csv" ? "text/csv" : "text/plain");
    res.send(
      format === "csv"
        ? guestbookCsv(entries)
        : guestbookText(event.config.name, entries),
    );
  });
  app.delete(
    "/api/admin/events/:id/guestbook/:entryId",
    atomicRoute(
      db,
      async (req, res) => {
        const event = await ownedEvent(req);
        const result = await db
          .prepare(
            "DELETE FROM guestbook_entries WHERE event_id = $1 AND id = $2",
          )
          .run(event.id, req.params.entryId);
        if (!result.changes) throw fail(404, "This note could not be found.");
        res.json({ ok: true });
      },
      mutationKeys,
    ),
  );
  app.get("/api/admin/limits", (req, res) =>
    res.json({ maxActiveEvents, maxEvents, retentionDays }),
  );
  app.get("/api/admin/events", async (req, res) =>
    res.json(
      await Promise.all(
        (
          await db
            .prepare(
              "SELECT * FROM events WHERE owner_id = $1 AND id != $2 ORDER BY created DESC, id DESC",
            )
            .all(req.user.id, DEMO_ID)
        ).map(async (e) => ({
          ...managedEvent(e),
          config: JSON.parse(e.config),
          ...(await stats(e.id)),
        })),
      ),
    ),
  );
  app.post(
    "/api/admin/events",
    rateLimit("create-event", 10),
    atomicRoute(
      db,
      async (req, res) => {
        await checkEventLimit(req.user.id);
        const name = clean(req.body.name, 80, "Event name");
        const starter = template(validatePartners(req.body.partnerNames));
        const id = randomUUID();
        const stem =
          name
            .toLowerCase()
            .replace(/&/g, "and")
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-|-$/g, "")
            .slice(0, 55) || "wedding";
        const slug = `${stem}-${randomBytes(16).toString("hex")}`;
        const config = {
          ...starter,
          name,
          date: "",
          venue: "",
          image: "",
          welcome: "Raise a glass and test your knowledge of the happy couple.",
          questions: [],
        };
        if (req.body.template !== false) config.questions = starter.questions;
        await db
          .prepare(
            "INSERT INTO events (id, slug, status, config, owner_id, retention_days) VALUES ($1, $2, $3, $4, $5, $6)",
          )
          .run(
            id,
            slug,
            "draft",
            JSON.stringify(config),
            req.user.id,
            retentionDays,
          );
        res
          .status(201)
          .json({ id, slug, status: "draft", config, players: 0, finished: 0 });
      },
      mutationKeys,
    ),
  );
  app.get("/api/admin/events/:id", async (req, res) => {
    const event = await ownedEvent(req);
    res.json({ ...managedEvent(event), ...(await stats(event.id)) });
  });
  app.put(
    "/api/admin/events/:id",
    atomicRoute(
      db,
      async (req, res) => {
        const event = await ownedEvent(req);
        const config = validateConfig(req.body.config, event.config);
        const status = req.body.status;
        if (!["draft", "live", "closed"].includes(status))
          throw fail(400, "Invalid event status.");
        if (event.status === "closed" && status !== "closed")
          await checkEventLimit(req.user.id, event.id);
        if (event.locked || (await stats(event.id)).players) {
          if (
            JSON.stringify(config.questions) !==
            JSON.stringify(event.config.questions)
          )
            throw fail(
              409,
              "Questions are locked once a guest has joined. Duplicate the event to make a new game.",
            );
          if (status === "draft")
            throw fail(
              409,
              "An event with players cannot return to draft. Close it instead.",
            );
        }
        const closedAt =
          status === "closed" ? event.closed_at || Date.now() : null;
        if (req.body.guestPasscode !== undefined) {
          event.passcode_hash = await encodePasscode(req.body.guestPasscode);
          await db
            .prepare("UPDATE events SET passcode_hash = $1 WHERE id = $2")
            .run(event.passcode_hash, event.id);
          await db
            .prepare("DELETE FROM event_access_sessions WHERE event_id = $1")
            .run(event.id);
        }
        await db
          .prepare(
            "UPDATE events SET config = $1, status = $2, closed_at = $3 WHERE id = $4 AND owner_id = $5",
          )
          .run(JSON.stringify(config), status, closedAt, event.id, req.user.id);
        res.json({
          ...managedEvent(event),
          config,
          status,
          closed_at: closedAt,
          ...(await stats(event.id)),
        });
      },
      mutationKeys,
    ),
  );
  app.post(
    "/api/admin/events/:id/duplicate",
    rateLimit("create-event", 10),
    atomicRoute(
      db,
      async (req, res) => {
        const event = await ownedEvent(req);
        await checkEventLimit(req.user.id);
        const id = randomUUID();
        const config = {
          ...event.config,
          name: `${event.config.name.slice(0, 73)} (copy)`,
        };
        await db
          .prepare(
            "INSERT INTO events (id, slug, status, config, owner_id, retention_days, passcode_hash) VALUES ($1, $2, $3, $4, $5, $6, $7)",
          )
          .run(
            id,
            `${event.slug.slice(0, 55)}-${randomBytes(16).toString("hex")}`,
            "draft",
            JSON.stringify(config),
            req.user.id,
            retentionDays,
            event.passcode_hash,
          );
        res.status(201).json({ id });
      },
      mutationKeys,
    ),
  );
  app.delete(
    "/api/admin/events/:id",
    atomicRoute(
      db,
      async (req, res) => {
        const event = await ownedEvent(req);
        await db
          .prepare("DELETE FROM events WHERE id = $1 AND owner_id = $2")
          .run(event.id, req.user.id);
        res.json({ ok: true });
      },
      mutationKeys,
    ),
  );
  app.get("/api/admin/events/:id/results", async (req, res) => {
    const event = await ownedEvent(req);
    res.json({
      rows: await leaderboard(event, true),
      total: event.config.questions.length,
      ...(await stats(event.id)),
    });
  });
  app.put(
    "/api/admin/events/:id/results/:attemptId",
    atomicRoute(
      db,
      async (req, res) => {
        const event = await ownedEvent(req);
        if (typeof req.body.hidden !== "boolean")
          throw fail(400, "Choose whether to hide this result.");
        const result = await db
          .prepare(
            "UPDATE attempts SET hidden = $1 WHERE id = $2 AND event_id = $3",
          )
          .run(Number(req.body.hidden), req.params.attemptId, event.id);
        if (!result.changes) throw fail(404, "This result could not be found.");
        res.json({ ok: true });
      },
      mutationKeys,
    ),
  );
  app.post(
    "/api/events/:slug/report",
    rateLimit("report", 5),
    atomicRoute(
      db,
      async (req, res) => {
        const event = await publicEvent(req);
        if (event.id === DEMO_ID)
          throw fail(400, "The demo cannot be reported.");
        const reason = clean(req.body.reason, 500, "Report details");
        await db
          .prepare(
            "INSERT INTO reports (id, event_id, reason) VALUES ($1, $2, $3)",
          )
          .run(randomUUID(), event.id, reason);
        res.json({ ok: true });
      },
      mutationKeys,
    ),
  );
  app.use("/api/operator", auth.requireOperator);
  app.get("/api/operator/users", async (req, res) => {
    const query =
      typeof req.query.q === "string" ? req.query.q.slice(0, 100) : "";
    res.json(
      await db
        .prepare(
          "SELECT users.id, email, name, role, users.status, COUNT(events.id)::integer AS events FROM users LEFT JOIN events ON owner_id = users.id WHERE email ILIKE $1 OR name ILIKE $2 GROUP BY users.id ORDER BY users.id DESC LIMIT 200",
        )
        .all(`%${query}%`, `%${query}%`),
    );
  });
  app.put(
    "/api/operator/users/:userId",
    atomicRoute(
      db,
      async (req, res) => {
        const id = Number(req.params.userId);
        if (id === req.user.id)
          throw fail(400, "You cannot suspend your own account.");
        if (!["active", "suspended"].includes(req.body.status))
          throw fail(400, "Invalid account status.");
        const user = await db
          .prepare("SELECT id, role FROM users WHERE id = $1")
          .get(id);
        if (!user) throw fail(404, "Account not found.");
        if (user.role === "operator")
          throw fail(
            403,
            "Operator accounts must be managed by the server administrator.",
          );
        await db
          .prepare("UPDATE users SET status = $1 WHERE id = $2")
          .run(req.body.status, id);
        if (req.body.status === "suspended") {
          await db.prepare("DELETE FROM sessions WHERE user_id = $1").run(id);
          await db
            .prepare("DELETE FROM auth_challenges WHERE user_id = $1")
            .run(id);
        }
        res.json({ ok: true });
      },
      mutationKeys,
    ),
  );
  app.get("/api/operator/reports", async (_req, res) =>
    res.json(
      await db
        .prepare(
          "SELECT reports.*, events.slug, events.owner_id, events.config::jsonb ->> 'name' AS event_name FROM reports JOIN events ON events.id = reports.event_id ORDER BY reports.status, reports.created DESC LIMIT 200",
        )
        .all(),
    ),
  );
  app.put(
    "/api/operator/reports/:reportId",
    atomicRoute(
      db,
      async (req, res) => {
        if (
          !(
            await db
              .prepare("UPDATE reports SET status = 'reviewed' WHERE id = $1")
              .run(req.params.reportId)
          ).changes
        )
          throw fail(404, "Report not found.");
        res.json({ ok: true });
      },
      mutationKeys,
    ),
  );
  app.use("/api", (_req, _res, next) => next(fail(404, "Not found.")));
  app.use((err, _req, res, _next) => {
    if (!err.status || err.status >= 500)
      console.error("Request failed", { name: err.name, code: err.code });
    res.status(err.status || 500).json({
      ...(err.code === "EVENT_PASSCODE_REQUIRED" ? { code: err.code } : {}),
      error:
        err.status && err.status < 500
          ? err.message
          : "Something went wrong. Please try again.",
    });
  });
  return app;
}
