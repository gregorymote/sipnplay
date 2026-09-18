import express from "express";
import { randomUUID, createHash } from "node:crypto";
import { template } from "./template.js";
import { DEMO_ID, pruneDemoAttempts } from "./store.js";
import { createAuth } from "./auth.js";
import { eventCopyFields } from "../shared/event-copy.js";
import { covers, artworkOptions } from "../shared/covers.js";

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
  app.use(express.json({ limit: "100kb" }));
  app.use("/api", (req, res, next) => {
    res.set("Cache-Control", "no-store");
    res.set("X-Content-Type-Options", "nosniff");
    if (!["GET", "HEAD"].includes(req.method)) {
      const origin = req.get("origin");
      if (origin && new URL(origin).host !== req.get("host"))
        return next(fail(403, "Request origin is not allowed."));
      if (!req.is("application/json"))
        return next(fail(415, "Send JSON data."));
    }
    next();
  });

  const limits = new Map();
  function rateLimit(bucket, max) {
    return (req, _res, next) => {
      const now = Date.now();
      if (limits.size > 10000)
        for (const [key, value] of limits)
          if (value.until < now) limits.delete(key);
      const key = `${bucket}:${req.user?.id ?? req.ip}`;
      const value = limits.get(key);
      if (!value || value.until < now)
        limits.set(key, { count: 1, until: now + 60000 });
      else if (++value.count > max)
        return next(
          fail(429, "Too many requests. Please try again in a minute."),
        );
      next();
    };
  }
  const ownedEvent = (req) => {
    const row = db
      .prepare("SELECT * FROM events WHERE id = ? AND owner_id = ? AND id != ?")
      .get(req.params.id, req.user.id, DEMO_ID);
    if (!row) throw fail(404, "This event could not be found.");
    return { ...row, config: JSON.parse(row.config) };
  };
  function checkEventLimit(userId, existingId = null) {
    const counts = db
      .prepare(
        "SELECT COUNT(*) AS total, COALESCE(SUM(status != 'closed'), 0) AS active FROM events WHERE owner_id = ? AND id != ?",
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
  const eventBy = (field, value) => {
    if (field === "id" && value === DEMO_ID)
      throw fail(404, "This event could not be found.");
    const row = db
      .prepare(`SELECT * FROM events WHERE ${field} = ?`)
      .get(value);
    if (!row) throw fail(404, "This event could not be found.");
    return { ...row, config: JSON.parse(row.config) };
  };
  const publicEvent = (slug) => {
    const event = eventBy("slug", slug);
    if (event.id === DEMO_ID) pruneDemoAttempts(db);
    else if (
      !db
        .prepare("SELECT id FROM users WHERE id = ? AND status = 'active'")
        .get(event.owner_id)
    )
      throw fail(404, "This event could not be found.");
    if (event.status === "draft")
      throw fail(404, "This event is not open yet.");
    return event;
  };
  const stats = (id) =>
    db
      .prepare(
        "SELECT COUNT(*) AS players, COALESCE(SUM(completed), 0) AS finished FROM attempts WHERE event_id = ?",
      )
      .get(id);
  const attemptFor = (req, event) => {
    const token = req.get("x-player-token");
    const attempt =
      token &&
      db
        .prepare("SELECT * FROM attempts WHERE token = ? AND event_id = ?")
        .get(hash(token), event.id);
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
  function leaderboard(event, includeHidden = false) {
    const rows = db
      .prepare(
        "SELECT id, name, score, hidden FROM attempts WHERE event_id = ? AND completed = 1 AND (? = 1 OR hidden = 0) ORDER BY score DESC, created ASC, id ASC",
      )
      .all(event.id, Number(includeHidden));
    let rank = 0;
    return rows.map((row, i) => {
      if (!i || row.score !== rows[i - 1].score) rank = i + 1;
      return { ...row, rank };
    });
  }

  app.get("/api/health", (_req, res) => {
    db.prepare("SELECT 1").get();
    res.json({ ok: true });
  });
  auth.routes(app, rateLimit);

  app.get("/api/events/:slug", (req, res) => {
    const event = publicEvent(req.params.slug);
    const { questions, ...config } = event.config;
    res.json({
      id: event.id,
      slug: event.slug,
      status: event.status,
      ...config,
      count: questions.length,
      isDemo: event.id === DEMO_ID,
    });
  });
  app.get("/api/events/:slug/leaderboard", (req, res) => {
    const event = publicEvent(req.params.slug);
    if (event.id === DEMO_ID)
      throw fail(404, "The demo does not have a shared leaderboard.");
    res.json({
      rows: leaderboard(event),
      total: event.config.questions.length,
      ...stats(event.id),
    });
  });
  app.post("/api/events/:slug/join", rateLimit("join", 600), (req, res) => {
    const event = publicEvent(req.params.slug);
    if (event.status !== "live")
      throw fail(
        409,
        "This event has ended. You can still see the leaderboard.",
      );
    const token = clean(req.body.token, 64, "Player token");
    if (!/^[a-f0-9]{64}$/.test(token)) throw fail(400, "Invalid player token.");
    const existing = db
      .prepare("SELECT * FROM attempts WHERE token = ?")
      .get(hash(token));
    if (existing) {
      if (existing.event_id !== event.id)
        throw fail(409, "This player token belongs to another event.");
      return res.json(
        progress({ ...existing, answers: JSON.parse(existing.answers) }, event),
      );
    }
    const name = clean(req.body.name, 32, "Display name");
    const id = randomUUID();
    db.prepare(
      "INSERT INTO attempts (id, event_id, token, name) VALUES (?, ?, ?, ?)",
    ).run(id, event.id, hash(token), name);
    db.prepare("UPDATE events SET locked = 1 WHERE id = ?").run(event.id);
    res
      .status(201)
      .json(progress({ id, name, answers: [], completed: false }, event));
  });
  app.get("/api/events/:slug/attempt", (req, res) => {
    const event = publicEvent(req.params.slug);
    res.json(progress(attemptFor(req, event), event));
  });
  app.post("/api/events/:slug/answer", (req, res) => {
    const event = publicEvent(req.params.slug);
    if (event.status !== "live")
      throw fail(409, "This event has ended. Your previous answers are saved.");
    const attempt = attemptFor(req, event);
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
    db.prepare(
      "UPDATE attempts SET answers = ?, score = ?, completed = ? WHERE id = ?",
    ).run(
      JSON.stringify(attempt.answers),
      attempt.score,
      attempt.completed,
      attempt.id,
    );
    res.json(progress(attempt, event));
  });

  app.use("/api/admin", auth.requireUser);
  app.get("/api/admin/limits", (req, res) =>
    res.json({ maxActiveEvents, maxEvents, retentionDays }),
  );
  app.get("/api/admin/events", (req, res) =>
    res.json(
      db
        .prepare(
          "SELECT * FROM events WHERE owner_id = ? AND id != ? ORDER BY created DESC, id DESC",
        )
        .all(req.user.id, DEMO_ID)
        .map((e) => ({ ...e, config: JSON.parse(e.config), ...stats(e.id) })),
    ),
  );
  app.post("/api/admin/events", rateLimit("create-event", 10), (req, res) => {
    checkEventLimit(req.user.id);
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
    const slug = `${stem}-${id.slice(0, 6)}`;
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
    db.prepare(
      "INSERT INTO events (id, slug, status, config, owner_id, retention_days) VALUES (?, ?, ?, ?, ?, ?)",
    ).run(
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
  });
  app.get("/api/admin/events/:id", (req, res) => {
    const event = ownedEvent(req);
    res.json({ ...event, ...stats(event.id) });
  });
  app.put("/api/admin/events/:id", (req, res) => {
    const event = ownedEvent(req);
    const config = validateConfig(req.body.config, event.config);
    const status = req.body.status;
    if (!["draft", "live", "closed"].includes(status))
      throw fail(400, "Invalid event status.");
    if (event.status === "closed" && status !== "closed")
      checkEventLimit(req.user.id, event.id);
    if (event.locked || stats(event.id).players) {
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
    const closedAt = status === "closed" ? event.closed_at || Date.now() : null;
    db.prepare(
      "UPDATE events SET config = ?, status = ?, closed_at = ? WHERE id = ? AND owner_id = ?",
    ).run(JSON.stringify(config), status, closedAt, event.id, req.user.id);
    res.json({
      ...event,
      config,
      status,
      closed_at: closedAt,
      ...stats(event.id),
    });
  });
  app.post(
    "/api/admin/events/:id/duplicate",
    rateLimit("create-event", 10),
    (req, res) => {
      const event = ownedEvent(req);
      checkEventLimit(req.user.id);
      const id = randomUUID();
      const config = {
        ...event.config,
        name: `${event.config.name.slice(0, 73)} (copy)`,
      };
      db.prepare(
        "INSERT INTO events (id, slug, status, config, owner_id, retention_days) VALUES (?, ?, ?, ?, ?, ?)",
      ).run(
        id,
        `${event.slug.slice(0, 55)}-${id.slice(0, 6)}`,
        "draft",
        JSON.stringify(config),
        req.user.id,
        retentionDays,
      );
      res.status(201).json({ id });
    },
  );
  app.delete("/api/admin/events/:id", (req, res) => {
    const event = ownedEvent(req);
    db.prepare("DELETE FROM events WHERE id = ? AND owner_id = ?").run(
      event.id,
      req.user.id,
    );
    res.json({ ok: true });
  });
  app.get("/api/admin/events/:id/results", (req, res) => {
    const event = ownedEvent(req);
    res.json({
      rows: leaderboard(event, true),
      total: event.config.questions.length,
      ...stats(event.id),
    });
  });
  app.put("/api/admin/events/:id/results/:attemptId", (req, res) => {
    const event = ownedEvent(req);
    if (typeof req.body.hidden !== "boolean")
      throw fail(400, "Choose whether to hide this result.");
    const result = db
      .prepare("UPDATE attempts SET hidden = ? WHERE id = ? AND event_id = ?")
      .run(Number(req.body.hidden), req.params.attemptId, event.id);
    if (!result.changes) throw fail(404, "This result could not be found.");
    res.json({ ok: true });
  });
  app.post("/api/events/:slug/report", rateLimit("report", 5), (req, res) => {
    const event = publicEvent(req.params.slug);
    if (event.id === DEMO_ID) throw fail(400, "The demo cannot be reported.");
    const reason = clean(req.body.reason, 500, "Report details");
    db.prepare(
      "INSERT INTO reports (id, event_id, reason) VALUES (?, ?, ?)",
    ).run(randomUUID(), event.id, reason);
    res.json({ ok: true });
  });
  app.use("/api/operator", auth.requireOperator);
  app.get("/api/operator/users", (req, res) => {
    const query =
      typeof req.query.q === "string" ? req.query.q.slice(0, 100) : "";
    res.json(
      db
        .prepare(
          "SELECT users.id, email, name, role, users.status, COUNT(events.id) AS events FROM users LEFT JOIN events ON owner_id = users.id WHERE email LIKE ? OR name LIKE ? GROUP BY users.id ORDER BY users.id DESC LIMIT 200",
        )
        .all(`%${query}%`, `%${query}%`),
    );
  });
  app.put("/api/operator/users/:userId", (req, res) => {
    const id = Number(req.params.userId);
    if (id === req.user.id)
      throw fail(400, "You cannot suspend your own account.");
    if (!["active", "suspended"].includes(req.body.status))
      throw fail(400, "Invalid account status.");
    const user = db.prepare("SELECT id, role FROM users WHERE id = ?").get(id);
    if (!user) throw fail(404, "Account not found.");
    if (user.role === "operator")
      throw fail(
        403,
        "Operator accounts must be managed by the server administrator.",
      );
    db.prepare("UPDATE users SET status = ? WHERE id = ?").run(
      req.body.status,
      id,
    );
    if (req.body.status === "suspended") {
      db.prepare("DELETE FROM sessions WHERE user_id = ?").run(id);
      db.prepare("DELETE FROM auth_challenges WHERE user_id = ?").run(id);
    }
    res.json({ ok: true });
  });
  app.get("/api/operator/reports", (_req, res) =>
    res.json(
      db
        .prepare(
          "SELECT reports.*, events.slug, events.owner_id, json_extract(events.config, '$.name') AS event_name FROM reports JOIN events ON events.id = reports.event_id ORDER BY reports.status, reports.created DESC LIMIT 200",
        )
        .all(),
    ),
  );
  app.put("/api/operator/reports/:reportId", (req, res) => {
    if (
      !db
        .prepare("UPDATE reports SET status = 'reviewed' WHERE id = ?")
        .run(req.params.reportId).changes
    )
      throw fail(404, "Report not found.");
    res.json({ ok: true });
  });
  app.use("/api", (_req, _res, next) => next(fail(404, "Not found.")));
  app.use((err, _req, res, _next) => {
    if (!err.status || err.status >= 500) console.error(err);
    res.status(err.status || 500).json({
      error:
        err.status && err.status < 500
          ? err.message
          : "Something went wrong. Please try again.",
    });
  });
  return app;
}
