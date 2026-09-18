import React, { useEffect, useId, useState } from "react";
import {
  BookOpen,
  CheckCircle2,
  Download,
  FileText,
  LoaderCircle,
  Pencil,
  RefreshCw,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { api } from "./api.js";
import { GUESTBOOK_MAX_LENGTH } from "../shared/guestbook.js";

export function GuestNote({ slug, token, preview = false }) {
  const labelId = useId();
  const [entry, setEntry] = useState(null);
  const [message, setMessage] = useState("");
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failedToLoad, setFailedToLoad] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [refresh, setRefresh] = useState(0);
  const path = `/events/${slug}/guestbook`;
  useEffect(() => {
    if (preview) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    setFailedToLoad(false);
    setError(null);
    api(path, { headers: { "x-player-token": token } })
      .then(({ entry }) => {
        if (active) {
          setEntry(entry);
          setMessage(entry?.message || "");
        }
      })
      .catch((error) => {
        if (active) {
          setError(error);
          setFailedToLoad(true);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [path, token, preview, refresh]);

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = preview
        ? { entry: { message: message.trim() } }
        : await api(path, {
            method: "PUT",
            body: { message },
            headers: { "x-player-token": token },
          });
      setEntry(result.entry);
      setMessage(result.entry.message);
      setEditing(false);
    } catch (error) {
      setError(error);
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    setBusy(true);
    setError(null);
    try {
      if (!preview)
        await api(path, {
          method: "DELETE",
          body: {},
          headers: { "x-player-token": token },
        });
      setEntry(null);
      setMessage("");
      setRemoving(false);
    } catch (error) {
      setError(error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="guest-note" aria-label="Guest book">
      {loading ? (
        <p role="status">
          <LoaderCircle size={16} className="spin" /> Loading guest book...
        </p>
      ) : (
        <>
          {!editing && !entry && (
            <button
              className="button secondary"
              disabled={failedToLoad}
              onClick={() => setEditing(true)}
            >
              <BookOpen size={17} />
              Leave a note
            </button>
          )}
          {entry && !editing && (
            <>
              <p className="guest-note-saved" role="status">
                <CheckCircle2 size={17} />
                {preview ? "Preview note saved" : "Your note is saved"}
              </p>
              <p className="guest-note-message">{entry.message}</p>
              <div className="guestbook-actions">
                <button
                  className="text-button"
                  onClick={() => {
                    setMessage(entry.message);
                    setEditing(true);
                    setRemoving(false);
                  }}
                >
                  <Pencil size={15} />
                  Edit note
                </button>
                <button
                  className="text-button danger"
                  onClick={() => setRemoving(true)}
                >
                  <Trash2 size={15} />
                  Remove note
                </button>
              </div>
            </>
          )}
          {editing && (
            <form onSubmit={save}>
              <h2>A note for the newlyweds</h2>
              <label className="field">
                <span id={labelId}>Your note</span>
                <textarea
                  aria-labelledby={labelId}
                  autoFocus
                  rows={5}
                  maxLength={GUESTBOOK_MAX_LENGTH}
                  value={message}
                  onChange={(event) => setMessage(event.target.value)}
                  disabled={busy}
                  required
                />
              </label>
              <div className="guest-note-meta">
                <span>The host can read and export your note.</span>
                <span>
                  {message.length}/{GUESTBOOK_MAX_LENGTH}
                </span>
              </div>
              <p className="legal-notice">
                Your note is not posted to the leaderboard.{" "}
                <a href="/privacy" target="_blank" rel="noopener noreferrer">
                  Privacy Policy
                </a>
              </p>
              <div className="guestbook-actions">
                <button
                  className="button primary"
                  disabled={busy || !message.trim()}
                >
                  {busy ? (
                    <LoaderCircle size={16} className="spin" />
                  ) : (
                    <Send size={16} />
                  )}
                  {entry ? "Save note" : "Send note"}
                </button>
                <button
                  type="button"
                  className="text-button"
                  disabled={busy}
                  onClick={() => {
                    setEditing(false);
                    setMessage(entry?.message || "");
                    setError(null);
                  }}
                >
                  <X size={15} />
                  Cancel
                </button>
              </div>
            </form>
          )}
          {!editing && (
            <p className="guestbook-privacy">
              {entry
                ? "Private to the event host."
                : "Sign their guest book with a memory, a wish, or a little love."}
            </p>
          )}
          {removing && (
            <div className="guestbook-confirm" role="alert">
              <p>Remove your note?</p>
              <div className="guestbook-actions">
                <button
                  className="button secondary"
                  disabled={busy}
                  onClick={remove}
                >
                  <Trash2 size={16} />
                  Remove
                </button>
                <button
                  className="text-button"
                  disabled={busy}
                  onClick={() => setRemoving(false)}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </>
      )}
      {error && (
        <div className="error" role="alert">
          {error.message}
          {failedToLoad && (
            <button
              className="text-button"
              onClick={() => setRefresh((value) => value + 1)}
            >
              <RefreshCw size={15} />
              Retry
            </button>
          )}
        </div>
      )}
    </section>
  );
}

export function GuestBookManager({ id, enabled, onEnabledChange }) {
  const [entries, setEntries] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(null);
  const [refresh, setRefresh] = useState(0);
  const path = `/admin/events/${id}/guestbook`;
  useEffect(() => {
    let active = true;
    setError(null);
    api(path)
      .then((data) => {
        if (active) setEntries(data.entries);
      })
      .catch((error) => {
        if (active) setError(error);
      });
    return () => {
      active = false;
    };
  }, [path, refresh]);

  async function download(format) {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api${path}/export?format=${format}`);
      if (!response.ok)
        throw new Error(
          (await response.json()).error ||
            "The guest book could not be downloaded.",
        );
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = `guestbook-${id}.${format}`;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      setError(error);
    } finally {
      setBusy(false);
    }
  }
  async function remove(entryId) {
    setBusy(true);
    setError(null);
    try {
      await api(`${path}/${entryId}`, { method: "DELETE", body: {} });
      setEntries((entries) => entries.filter((entry) => entry.id !== entryId));
      setRemoving(null);
    } catch (error) {
      setError(error);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="guestbook-manager">
      <div className="guestbook-heading">
        <div>
          <span className="eyebrow">WORDS TO KEEP</span>
          <h2>Guest book</h2>
          <p>
            {entries
              ? `${entries.length} ${entries.length === 1 ? "note" : "notes"}`
              : error
                ? "Notes unavailable"
                : "Loading notes..."}
          </p>
        </div>
        <div className="guestbook-actions">
          <button
            className="icon-button"
            title="Refresh guest book"
            aria-label="Refresh guest book"
            disabled={busy}
            onClick={() => setRefresh((value) => value + 1)}
          >
            <RefreshCw size={17} />
          </button>
          <button
            className="button secondary"
            disabled={busy || !entries?.length}
            onClick={() => download("txt")}
          >
            <FileText size={16} />
            Download text
          </button>
          <button
            className="button secondary"
            disabled={busy || !entries?.length}
            onClick={() => download("csv")}
          >
            <Download size={16} />
            Export CSV
          </button>
        </div>
      </div>
      <label className="guestbook-setting">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(event) => onEnabledChange(event.target.checked)}
        />
        <span>
          <strong>Guest book</strong>
          <small>Optional private notes after trivia.</small>
        </span>
      </label>
      <p className="retention-note">
        Notes are private to your account and stay until you delete them or the
        event, even after trivia results expire.
      </p>
      {error && (
        <div className="error" role="alert">
          {error.message}
        </div>
      )}
      {entries?.length === 0 && (
        <div className="guestbook-empty">
          <BookOpen size={28} strokeWidth={1.4} />
          <h3>No notes yet.</h3>
        </div>
      )}
      <ol className="guestbook-entries">
        {entries &&
          [...entries].reverse().map((entry) => (
            <li key={entry.id}>
              <div className="guestbook-entry-heading">
                <div>
                  <h3>{entry.guest_name}</h3>
                  <time dateTime={entry.created}>
                    {new Date(entry.created).toLocaleString(undefined, {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}
                  </time>
                </div>
                <button
                  className="icon-button"
                  title={`Delete note from ${entry.guest_name}`}
                  aria-label={`Delete note from ${entry.guest_name}`}
                  disabled={busy}
                  onClick={() => setRemoving(entry.id)}
                >
                  <Trash2 size={17} />
                </button>
              </div>
              <p className="guest-note-message">{entry.message}</p>
              {removing === entry.id && (
                <div className="guestbook-confirm" role="alert">
                  <p>Permanently delete this note?</p>
                  <div className="guestbook-actions">
                    <button
                      className="button secondary"
                      disabled={busy}
                      onClick={() => remove(entry.id)}
                    >
                      <Trash2 size={16} />
                      Delete note
                    </button>
                    <button
                      className="text-button"
                      disabled={busy}
                      onClick={() => setRemoving(null)}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </li>
          ))}
      </ol>
    </section>
  );
}
