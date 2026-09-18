import React, { useState } from "react";
import { LockKeyhole, ArrowRight, LoaderCircle } from "lucide-react";
import { api } from "./api.js";

export default function GuestAccess({ slug }) {
  const [passcode, setPasscode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function unlock(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(`/events/${slug}/unlock`, {
        method: "POST",
        body: { passcode },
      });
      window.location.reload();
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }
  return (
    <main className="guest-access">
      <a className="brand" href="/">
        sip &amp; play.
      </a>
      <LockKeyhole size={28} aria-hidden="true" />
      <h1>You're invited.</h1>
      <p>Enter the guest passcode shared by your hosts.</p>
      <form onSubmit={unlock}>
        <label className="field">
          <span>Guest passcode</span>
          <input
            type="password"
            autoComplete="current-password"
            value={passcode}
            onChange={(e) => setPasscode(e.target.value)}
            maxLength={128}
            required
          />
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button className="button primary full" disabled={busy || !passcode}>
          {busy ? (
            <LoaderCircle className="spin" size={18} />
          ) : (
            <>
              Open event <ArrowRight size={18} />
            </>
          )}
        </button>
      </form>
      <nav className="legal-links" aria-label="Legal">
        <a href="/privacy">Privacy</a>
        <a href="/terms">Terms</a>
      </nav>
    </main>
  );
}
