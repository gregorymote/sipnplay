ALTER TABLE events ADD COLUMN passcode_hash TEXT;
CREATE TABLE event_access_sessions (
  token TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  expires BIGINT NOT NULL
);
CREATE INDEX event_access_event ON event_access_sessions(event_id);
CREATE INDEX event_access_expires ON event_access_sessions(expires);
