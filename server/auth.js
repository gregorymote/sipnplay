import {
  randomBytes,
  scryptSync,
  timingSafeEqual,
  createHash,
} from "node:crypto";
import { OAuth2Client } from "google-auth-library";

const hash = (value) => createHash("sha256").update(value).digest("hex");
const fail = (status, message) => Object.assign(new Error(message), { status });
const cookie = (req, name) =>
  req.headers.cookie
    ?.split(";")
    .map((value) => value.trim())
    .find((value) => value.startsWith(`${name}=`))
    ?.slice(name.length + 1);
const google = new OAuth2Client();

function passwordMatches(password, encoded) {
  const [salt, expected] = encoded?.split(":") || [
    "dummy-salt",
    "00".repeat(64),
  ];
  return timingSafeEqual(
    scryptSync(password, salt, 64),
    Buffer.from(expected, "hex"),
  );
}

export function createAuth(db, options = {}) {
  const googleClientId =
    options.googleClientId ?? process.env.GOOGLE_CLIENT_ID ?? "";
  const production =
    options.production ?? process.env.NODE_ENV === "production";
  const bootstrapToken =
    options.bootstrapToken ?? process.env.BOOTSTRAP_TOKEN ?? "";
  const secure =
    production && process.env.COOKIE_SECURE !== "false" ? "; Secure" : "";
  const verifyGoogle =
    options.verifyGoogle ||
    (async (credential) => {
      const ticket = await google.verifyIdToken({
        idToken: credential,
        audience: googleClientId,
      });
      return ticket.getPayload();
    });
  function lookup(req) {
    const token = cookie(req, "sip_session");
    return (
      token &&
      db
        .prepare(
          "SELECT users.*, sessions.authenticated_at, sessions.token AS session_token FROM sessions JOIN users ON users.id = sessions.user_id WHERE sessions.token = ? AND sessions.expires > ?",
        )
        .get(hash(token), Date.now())
    );
  }
  function requireUser(req, _res, next) {
    const user = lookup(req);
    if (!user) return next(fail(401, "Please sign in to manage your events."));
    if (user.status !== "active")
      return next(fail(403, "This account has been suspended."));
    req.user = user;
    next();
  }
  function requireOperator(req, res, next) {
    requireUser(req, res, (error) => {
      if (error) return next(error);
      if (req.user.role !== "operator")
        return next(fail(403, "Operator access is required."));
      next();
    });
  }
  function requireRecent(user) {
    if (!user || Date.now() - user.authenticated_at > 10 * 60 * 1000)
      throw fail(403, "Please confirm your sign-in before making this change.");
  }
  function issueSession(req, res, userId) {
    const previous = cookie(req, "sip_session");
    if (previous)
      db.prepare("DELETE FROM sessions WHERE token = ?").run(hash(previous));
    const token = randomBytes(32).toString("hex");
    db.prepare(
      "INSERT INTO sessions (token, user_id, expires, authenticated_at) VALUES (?, ?, ?, ?)",
    ).run(hash(token), userId, Date.now() + 604800000, Date.now());
    res.append(
      "Set-Cookie",
      `sip_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800${secure}`,
    );
  }
  function clearSession(req, res) {
    const token = cookie(req, "sip_session");
    if (token)
      db.prepare("DELETE FROM sessions WHERE token = ?").run(hash(token));
    res.append(
      "Set-Cookie",
      `sip_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secure}`,
    );
  }
  function publicUser(user) {
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      googleLinked: Boolean(
        db
          .prepare(
            "SELECT 1 FROM identities WHERE provider = 'google' AND user_id = ?",
          )
          .get(user.id),
      ),
      hasPassword: Boolean(
        db
          .prepare("SELECT 1 FROM password_credentials WHERE user_id = ?")
          .get(user.id),
      ),
    };
  }
  const setupAvailable = () =>
    !db.prepare("SELECT id FROM users LIMIT 1").get() &&
    Boolean(bootstrapToken || (!production && !googleClientId));

  function routes(app, rateLimit) {
    app.get("/api/auth/status", (req, res) => {
      const user = lookup(req);
      res.json({
        setup: setupAvailable(),
        bootstrapTokenRequired: Boolean(bootstrapToken),
        authenticated: Boolean(user && user.status === "active"),
        googleClientId,
        user: user?.status === "active" ? publicUser(user) : null,
      });
    });
    app.post(
      "/api/auth/google/challenge",
      rateLimit("google-challenge", 30),
      (req, res) => {
        if (!googleClientId)
          throw fail(503, "Google sign-in is not configured yet.");
        const current = lookup(req);
        if (current?.status === "suspended")
          throw fail(403, "This account has been suspended.");
        const token = randomBytes(32).toString("hex");
        db.prepare("DELETE FROM auth_challenges WHERE expires <= ?").run(
          Date.now(),
        );
        db.prepare(
          "INSERT INTO auth_challenges (token, expires, user_id) VALUES (?, ?, ?)",
        ).run(hash(token), Date.now() + 600000, current?.id ?? null);
        res.append(
          "Set-Cookie",
          `sip_google_nonce=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=600${secure}`,
        );
        res.json({ nonce: token });
      },
    );
    app.post("/api/auth/google", rateLimit("auth", 20), async (req, res) => {
      if (!googleClientId)
        throw fail(503, "Google sign-in is not configured yet.");
      const nonce = cookie(req, "sip_google_nonce");
      const challenge =
        nonce &&
        db
          .prepare(
            "SELECT * FROM auth_challenges WHERE token = ? AND expires > ?",
          )
          .get(hash(nonce), Date.now());
      if (!challenge) throw fail(401, "Please try Google sign-in again.");
      if (
        typeof req.body.credential !== "string" ||
        req.body.credential.length > 10000
      )
        throw fail(400, "Invalid Google credential.");
      let profile;
      try {
        profile = await verifyGoogle(req.body.credential);
      } catch {
        throw fail(401, "Google sign-in could not be verified.");
      }
      if (
        !profile ||
        profile.nonce !== nonce ||
        profile.email_verified !== true ||
        typeof profile.sub !== "string" ||
        !profile.sub ||
        profile.sub.length > 255 ||
        typeof profile.email !== "string" ||
        profile.email.length > 254 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.email)
      )
        throw fail(401, "Google sign-in could not be verified.");
      const current = lookup(req);
      if ((current?.id ?? null) !== challenge.user_id)
        throw fail(401, "Your sign-in session changed. Please try again.");
      const email = profile.email.trim().toLowerCase();
      let userId;
      db.exec("BEGIN IMMEDIATE");
      try {
        if (
          !db
            .prepare(
              "DELETE FROM auth_challenges WHERE token = ? AND expires > ?",
            )
            .run(hash(nonce), Date.now()).changes
        )
          throw fail(
            401,
            "This sign-in request has expired. Please try again.",
          );
        const identity = db
          .prepare(
            "SELECT users.* FROM identities JOIN users ON users.id = identities.user_id WHERE provider = 'google' AND subject = ?",
          )
          .get(profile.sub);
        if (identity) {
          if (identity.status !== "active")
            throw fail(403, "This account has been suspended.");
          if (current && current.id !== identity.id)
            throw fail(
              409,
              "This Google account is already connected to another host account.",
            );
          userId = identity.id;
        } else if (current) {
          if (current.status !== "active")
            throw fail(403, "This account has been suspended.");
          requireRecent(current);
          if (
            db
              .prepare(
                "SELECT 1 FROM identities WHERE user_id = ? AND provider = 'google'",
              )
              .get(current.id)
          )
            throw fail(409, "A Google account is already connected.");
          if (email !== current.email)
            throw fail(
              409,
              "Use the Google account with the same email as your existing host account.",
            );
          userId = current.id;
          db.prepare(
            "INSERT INTO identities (provider, subject, user_id, email) VALUES ('google', ?, ?, ?)",
          ).run(profile.sub, userId, email);
          db.prepare("UPDATE users SET email_verified = 1 WHERE id = ?").run(
            userId,
          );
        } else {
          if (db.prepare("SELECT id FROM users WHERE email = ?").get(email))
            throw fail(
              409,
              "Sign in with your existing password first, then connect Google in Account settings.",
            );
          userId = Number(
            db
              .prepare(
                "INSERT INTO users (email, name, email_verified) VALUES (?, ?, 1)",
              )
              .run(
                email,
                typeof profile.name === "string"
                  ? profile.name.slice(0, 80)
                  : "",
              ).lastInsertRowid,
          );
          db.prepare(
            "INSERT INTO identities (provider, subject, user_id, email) VALUES ('google', ?, ?, ?)",
          ).run(profile.sub, userId, email);
        }
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
      issueSession(req, res, userId);
      res.append(
        "Set-Cookie",
        `sip_google_nonce=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secure}`,
      );
      res.json({ ok: true });
    });
    app.post("/api/auth/:action", rateLimit("auth", 20), (req, res) => {
      const { action } = req.params;
      if (action === "logout") {
        clearSession(req, res);
        return res.json({ ok: true });
      }
      if (!["setup", "login", "reauthenticate"].includes(action))
        throw fail(404, "Not found.");
      const password = req.body.password;
      if (typeof password !== "string" || !password || password.length > 128)
        throw fail(400, "Enter a password of at most 128 characters.");
      if (action === "reauthenticate") {
        const user = lookup(req);
        if (!user || user.status !== "active")
          throw fail(401, "Please sign in again.");
        const credentials = db
          .prepare(
            "SELECT password_hash FROM password_credentials WHERE user_id = ?",
          )
          .get(user.id);
        if (
          !passwordMatches(password, credentials?.password_hash) ||
          !credentials
        )
          throw fail(401, "The password is incorrect.");
        db.prepare(
          "UPDATE sessions SET authenticated_at = ? WHERE token = ?",
        ).run(Date.now(), user.session_token);
        return res.json({ ok: true });
      }
      const email =
        typeof req.body.email === "string"
          ? req.body.email.trim().toLowerCase()
          : "";
      if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
        throw fail(400, "Enter a valid email address.");
      let user;
      if (action === "setup") {
        if (!setupAvailable())
          throw fail(
            409,
            "Initial account setup is not available. Please sign in.",
          );
        if (
          bootstrapToken &&
          (typeof req.body.bootstrapToken !== "string" ||
            !timingSafeEqual(
              Buffer.from(hash(req.body.bootstrapToken)),
              Buffer.from(hash(bootstrapToken)),
            ))
        )
          throw fail(403, "A valid setup token is required.");
        if (password.length < 12)
          throw fail(400, "Use a password with at least 12 characters.");
        const salt = randomBytes(16).toString("hex");
        const encoded = `${salt}:${scryptSync(password, salt, 64).toString("hex")}`;
        db.exec("BEGIN IMMEDIATE");
        try {
          const id = Number(
            db
              .prepare("INSERT INTO users (email, role) VALUES (?, 'operator')")
              .run(email).lastInsertRowid,
          );
          db.prepare("INSERT INTO password_credentials VALUES (?, ?)").run(
            id,
            encoded,
          );
          db.prepare(
            "UPDATE events SET owner_id = ? WHERE owner_id IS NULL AND id != 'public-demo'",
          ).run(id);
          db.exec("COMMIT");
          user = { id };
        } catch (error) {
          db.exec("ROLLBACK");
          throw error;
        }
      } else {
        user = db
          .prepare(
            "SELECT users.*, password_hash FROM users LEFT JOIN password_credentials ON user_id = users.id WHERE email = ?",
          )
          .get(email);
        const valid = passwordMatches(password, user?.password_hash);
        if (!user || !user.password_hash || !valid)
          throw fail(401, "The email or password is incorrect.");
        if (user.status !== "active")
          throw fail(403, "This account has been suspended.");
      }
      issueSession(req, res, user.id);
      res.json({ ok: true });
    });
    app.delete("/api/account", requireUser, (req, res) => {
      requireRecent(req.user);
      if (req.body.confirmation !== "DELETE")
        throw fail(400, "Type DELETE to confirm account deletion.");
      if (
        req.user.role === "operator" &&
        !db
          .prepare(
            "SELECT id FROM users WHERE role = 'operator' AND status = 'active' AND id != ?",
          )
          .get(req.user.id)
      )
        throw fail(
          409,
          "Assign another active operator before deleting this account.",
        );
      db.prepare("DELETE FROM users WHERE id = ?").run(req.user.id);
      clearSession(req, res);
      res.json({ ok: true });
    });
  }
  return { requireUser, requireOperator, routes };
}
