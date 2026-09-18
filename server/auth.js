import {
  randomBytes,
  scryptSync,
  timingSafeEqual,
  createHash,
} from "node:crypto";
import { OAuth2Client } from "google-auth-library";
import { atomicRoute } from "./store.js";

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
  async function mutationKeys(req) {
    const user = await lookup(req);
    return ["accounts", ...(user ? [`host:${user.id}`] : [])];
  }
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
  async function lookup(req) {
    const token = cookie(req, "sip_session");
    return (
      token &&
      (await db
        .prepare(
          "SELECT users.*, sessions.authenticated_at, sessions.token AS session_token FROM sessions JOIN users ON users.id = sessions.user_id WHERE sessions.token = $1 AND sessions.expires > $2",
        )
        .get(hash(token), Date.now()))
    );
  }
  async function requireUser(req, _res, next) {
    const user = await lookup(req);
    if (!user) return next(fail(401, "Please sign in to manage your events."));
    if (user.status !== "active")
      return next(fail(403, "This account has been suspended."));
    req.user = user;
    next();
  }
  async function requireOperator(req, res, next) {
    await requireUser(req, res, (error) => {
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
  async function issueSession(req, res, userId) {
    const previous = cookie(req, "sip_session");
    if (previous)
      await db
        .prepare("DELETE FROM sessions WHERE token = $1")
        .run(hash(previous));
    const token = randomBytes(32).toString("hex");
    await db
      .prepare(
        "INSERT INTO sessions (token, user_id, expires, authenticated_at) VALUES ($1, $2, $3, $4)",
      )
      .run(hash(token), userId, Date.now() + 604800000, Date.now());
    res.append(
      "Set-Cookie",
      `sip_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800${secure}`,
    );
  }
  async function clearSession(req, res) {
    const token = cookie(req, "sip_session");
    if (token)
      await db
        .prepare("DELETE FROM sessions WHERE token = $1")
        .run(hash(token));
    res.append(
      "Set-Cookie",
      `sip_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secure}`,
    );
  }
  async function publicUser(user) {
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      googleLinked: Boolean(
        await db
          .prepare(
            "SELECT 1 FROM identities WHERE provider = 'google' AND user_id = $1",
          )
          .get(user.id),
      ),
      hasPassword: Boolean(
        await db
          .prepare("SELECT 1 FROM password_credentials WHERE user_id = $1")
          .get(user.id),
      ),
    };
  }
  const setupAvailable = async () =>
    !(await db.prepare("SELECT id FROM users LIMIT 1").get()) &&
    Boolean(bootstrapToken || (!production && !googleClientId));

  function routes(app, rateLimit) {
    app.get("/api/auth/status", async (req, res) => {
      const user = await lookup(req);
      res.json({
        setup: await setupAvailable(),
        bootstrapTokenRequired: Boolean(bootstrapToken),
        authenticated: Boolean(user && user.status === "active"),
        googleClientId,
        user: user?.status === "active" ? await publicUser(user) : null,
      });
    });
    app.post(
      "/api/auth/google/challenge",
      rateLimit("google-challenge", 30),
      atomicRoute(
        db,
        async (req, res) => {
          if (!googleClientId)
            throw fail(503, "Google sign-in is not configured yet.");
          const current = await lookup(req);
          if (current?.status === "suspended")
            throw fail(403, "This account has been suspended.");
          const token = randomBytes(32).toString("hex");
          await db
            .prepare("DELETE FROM auth_challenges WHERE expires <= $1")
            .run(Date.now());
          await db
            .prepare(
              "INSERT INTO auth_challenges (token, expires, user_id) VALUES ($1, $2, $3)",
            )
            .run(hash(token), Date.now() + 600000, current?.id ?? null);
          res.append(
            "Set-Cookie",
            `sip_google_nonce=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=600${secure}`,
          );
          res.json({ nonce: token });
        },
        mutationKeys,
      ),
    );
    app.post(
      "/api/auth/google",
      rateLimit("auth", 20),
      async (req, _res, next) => {
        if (!googleClientId)
          throw fail(503, "Google sign-in is not configured yet.");
        if (!cookie(req, "sip_google_nonce"))
          throw fail(401, "Please try Google sign-in again.");
        if (
          typeof req.body.credential !== "string" ||
          req.body.credential.length > 10000
        )
          throw fail(400, "Invalid Google credential.");
        // Provider network calls must not hold the account transaction lock.
        try {
          req.googleProfile = await verifyGoogle(req.body.credential);
        } catch {
          throw fail(401, "Google sign-in could not be verified.");
        }
        next();
      },
      atomicRoute(
        db,
        async (req, res) => {
          if (!googleClientId)
            throw fail(503, "Google sign-in is not configured yet.");
          const nonce = cookie(req, "sip_google_nonce");
          const challenge =
            nonce &&
            (await db
              .prepare(
                "SELECT * FROM auth_challenges WHERE token = $1 AND expires > $2",
              )
              .get(hash(nonce), Date.now()));
          if (!challenge) throw fail(401, "Please try Google sign-in again.");
          const profile = req.googleProfile;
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
          const current = await lookup(req);
          if ((current?.id ?? null) !== challenge.user_id)
            throw fail(401, "Your sign-in session changed. Please try again.");
          const email = profile.email.trim().toLowerCase();
          let userId;
          {
            if (
              !(
                await db
                  .prepare(
                    "DELETE FROM auth_challenges WHERE token = $1 AND expires > $2",
                  )
                  .run(hash(nonce), Date.now())
              ).changes
            )
              throw fail(
                401,
                "This sign-in request has expired. Please try again.",
              );
            const identity = await db
              .prepare(
                "SELECT users.* FROM identities JOIN users ON users.id = identities.user_id WHERE provider = 'google' AND subject = $1",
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
                await db
                  .prepare(
                    "SELECT 1 FROM identities WHERE user_id = $1 AND provider = 'google'",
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
              await db
                .prepare(
                  "INSERT INTO identities (provider, subject, user_id, email) VALUES ('google', $1, $2, $3)",
                )
                .run(profile.sub, userId, email);
              await db
                .prepare("UPDATE users SET email_verified = 1 WHERE id = $1")
                .run(userId);
            } else {
              if (
                await db
                  .prepare("SELECT id FROM users WHERE email = $1")
                  .get(email)
              )
                throw fail(
                  409,
                  "Sign in with your existing password first, then connect Google in Account settings.",
                );
              userId = Number(
                (
                  await db
                    .prepare(
                      "INSERT INTO users (email, name, email_verified) VALUES ($1, $2, 1) RETURNING id",
                    )
                    .run(
                      email,
                      typeof profile.name === "string"
                        ? profile.name.slice(0, 80)
                        : "",
                    )
                ).lastInsertRowid,
              );
              await db
                .prepare(
                  "INSERT INTO identities (provider, subject, user_id, email) VALUES ('google', $1, $2, $3)",
                )
                .run(profile.sub, userId, email);
            }
          }
          await issueSession(req, res, userId);
          res.append(
            "Set-Cookie",
            `sip_google_nonce=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secure}`,
          );
          res.json({ ok: true });
        },
        mutationKeys,
      ),
    );
    app.post(
      "/api/auth/:action",
      rateLimit("auth", 20),
      atomicRoute(
        db,
        async (req, res) => {
          const { action } = req.params;
          if (action === "logout") {
            await clearSession(req, res);
            return res.json({ ok: true });
          }
          if (!["setup", "login", "reauthenticate"].includes(action))
            throw fail(404, "Not found.");
          const password = req.body.password;
          if (
            typeof password !== "string" ||
            !password ||
            password.length > 128
          )
            throw fail(400, "Enter a password of at most 128 characters.");
          if (action === "reauthenticate") {
            const user = await lookup(req);
            if (!user || user.status !== "active")
              throw fail(401, "Please sign in again.");
            const credentials = await db
              .prepare(
                "SELECT password_hash FROM password_credentials WHERE user_id = $1",
              )
              .get(user.id);
            if (
              !passwordMatches(password, credentials?.password_hash) ||
              !credentials
            )
              throw fail(401, "The password is incorrect.");
            await db
              .prepare(
                "UPDATE sessions SET authenticated_at = $1 WHERE token = $2",
              )
              .run(Date.now(), user.session_token);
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
            if (!(await setupAvailable()))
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
            {
              const id = Number(
                (
                  await db
                    .prepare(
                      "INSERT INTO users (email, role) VALUES ($1, 'operator') RETURNING id",
                    )
                    .run(email)
                ).lastInsertRowid,
              );
              await db
                .prepare("INSERT INTO password_credentials VALUES ($1, $2)")
                .run(id, encoded);
              await db
                .prepare(
                  "UPDATE events SET owner_id = $1 WHERE owner_id IS NULL AND id != 'public-demo'",
                )
                .run(id);
              user = { id };
            }
          } else {
            user = await db
              .prepare(
                "SELECT users.*, password_hash FROM users LEFT JOIN password_credentials ON user_id = users.id WHERE email = $1",
              )
              .get(email);
            const valid = passwordMatches(password, user?.password_hash);
            if (!user || !user.password_hash || !valid)
              throw fail(401, "The email or password is incorrect.");
            if (user.status !== "active")
              throw fail(403, "This account has been suspended.");
          }
          await issueSession(req, res, user.id);
          res.json({ ok: true });
        },
        mutationKeys,
      ),
    );
    app.delete(
      "/api/account",
      requireUser,
      atomicRoute(
        db,
        async (req, res) => {
          requireRecent(req.user);
          if (req.body.confirmation !== "DELETE")
            throw fail(400, "Type DELETE to confirm account deletion.");
          if (
            req.user.role === "operator" &&
            !(await db
              .prepare(
                "SELECT id FROM users WHERE role = 'operator' AND status = 'active' AND id != $1",
              )
              .get(req.user.id))
          )
            throw fail(
              409,
              "Assign another active operator before deleting this account.",
            );
          await db.prepare("DELETE FROM users WHERE id = $1").run(req.user.id);
          await clearSession(req, res);
          res.json({ ok: true });
        },
        mutationKeys,
      ),
    );
  }
  return { requireUser, requireOperator, routes };
}
