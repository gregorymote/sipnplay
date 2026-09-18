import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const derive = promisify(scrypt);
const hash = (text) => createHash("sha256").update(text).digest("hex");
const cookieName = (id) => `sip_guest_${hash(id).slice(0, 24)}`;
const fail = (status, message) => Object.assign(new Error(message), { status });

export function managedEvent(event) {
  const { passcode_hash, ...safe } = event;
  return { ...safe, passcodeEnabled: Boolean(passcode_hash) };
}

export async function encodePasscode(value) {
  if (value === null) return null;
  if (
    typeof value !== "string" ||
    value.length < 8 ||
    value.length > 128 ||
    !value.trim()
  )
    throw fail(400, "Use a guest passcode between 8 and 128 characters.");
  const salt = randomBytes(16).toString("hex");
  const derived = await derive(value, salt, 64);
  return `${salt}:${derived.toString("hex")}`;
}

export async function requireEventAccess(db, req, event) {
  if (!event.passcode_hash) return;
  const prefix = `${cookieName(event.id)}=`;
  const token = req.headers.cookie
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix))
    ?.slice(prefix.length);
  if (
    token &&
    /^[a-f0-9]{64}$/.test(token) &&
    (await db
      .prepare(
        "SELECT 1 FROM event_access_sessions WHERE token = $1 AND event_id = $2 AND expires > $3",
      )
      .get(hash(token), event.id, Date.now()))
  )
    return;
  throw Object.assign(fail(401, "Enter the guest passcode from your hosts."), {
    code: "EVENT_PASSCODE_REQUIRED",
  });
}

export async function unlockEvent(db, req, res, event, production) {
  if (!event.passcode_hash) return res.json({ ok: true });
  const value = req.body.passcode;
  if (typeof value !== "string" || value.length > 128)
    throw fail(400, "Enter your guest passcode.");
  const [salt, expected] = event.passcode_hash.split(":");
  const actual = await derive(value, salt, 64);
  if (!timingSafeEqual(actual, Buffer.from(expected, "hex")))
    throw fail(401, "That passcode did not match. Check with your hosts.");
  const token = randomBytes(32).toString("hex");
  await db
    .prepare(
      "INSERT INTO event_access_sessions (token, event_id, expires) VALUES ($1, $2, $3)",
    )
    .run(hash(token), event.id, Date.now() + 7 * 86400000);
  res.append(
    "Set-Cookie",
    `${cookieName(event.id)}=${token}; HttpOnly; SameSite=Strict; Path=/api/events/${encodeURIComponent(event.slug)}; Max-Age=604800${production ? "; Secure" : ""}`,
  );
  res.json({ ok: true });
}
