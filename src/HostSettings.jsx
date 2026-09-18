import React, { useEffect, useState } from "react";
import { Check, Search, ShieldCheck, Trash2, UserRound } from "lucide-react";
import { api } from "./api.js";
import GoogleSignIn from "./GoogleSignIn.jsx";

export function AccountSettings({ auth, onRefresh }) {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  async function reauthenticate(event) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/auth/reauthenticate", { method: "POST", body: { password } });
      setPassword("");
      setNotice("Sign-in confirmed.");
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  async function remove(event) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/account", { method: "DELETE", body: { confirmation } });
      window.location.assign("/");
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="host-settings">
      <div className="page-title">
        <div>
          <span className="eyebrow">YOUR WORKSPACE</span>
          <h1>Your account</h1>
          <p>{auth.user.email}</p>
        </div>
        <UserRound size={28} strokeWidth={1.4} />
      </div>
      <section className="settings-section">
        <h2>Sign-in</h2>
        {auth.user.googleLinked && (
          <p className="account-connected">
            <ShieldCheck size={16} />
            Google account connected
          </p>
        )}
        {auth.user.hasPassword && (
          <form onSubmit={reauthenticate}>
            <label className="field">
              <span>Current password</span>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoComplete="current-password"
                maxLength={128}
              />
            </label>
            <button className="button secondary" disabled={busy}>
              Confirm sign-in
            </button>
          </form>
        )}
        {auth.googleClientId && (
          <div className="account-google">
            <p>
              {auth.user.googleLinked
                ? "Confirm with Google before deleting your account."
                : "Connect Google using the same email address. Confirm your current password first."}
            </p>
            <GoogleSignIn
              clientId={auth.googleClientId}
              onSuccess={async () => {
                await onRefresh();
                setNotice("Google sign-in confirmed.");
              }}
            />
          </div>
        )}
        {notice && (
          <div className="success" role="status">
            <Check size={16} />
            {notice}
          </div>
        )}
      </section>
      <section className="settings-section">
        <h2>Delete account</h2>
        <p>
          This permanently deletes your account, events, guest results, and
          guest book notes. Export any results you want to keep first. A sign-in
          within the last 10 minutes is required.
        </p>
        <form onSubmit={remove}>
          <label className="field">
            <span>Type DELETE to confirm</span>
            <input
              value={confirmation}
              onChange={(e) => setConfirmation(e.target.value)}
              autoComplete="off"
              required
            />
          </label>
          {error && (
            <div className="error" role="alert">
              {error.message}
            </div>
          )}
          <button
            className="button destructive"
            disabled={busy || confirmation !== "DELETE"}
          >
            <Trash2 size={16} />
            Delete my account
          </button>
        </form>
      </section>
    </div>
  );
}

export function OperatorSettings() {
  const [users, setUsers] = useState([]);
  const [reports, setReports] = useState([]);
  const [query, setQuery] = useState("");
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  async function refresh() {
    const [accounts, feedback] = await Promise.all([
      api(`/operator/users?q=${encodeURIComponent(query)}`),
      api("/operator/reports"),
    ]);
    setUsers(accounts);
    setReports(feedback);
    setLoaded(true);
  }
  useEffect(() => {
    let active = true;
    const timeout = setTimeout(
      () =>
        Promise.all([
          api(`/operator/users?q=${encodeURIComponent(query)}`),
          api("/operator/reports"),
        ])
          .then(([accounts, feedback]) => {
            if (active) {
              setUsers(accounts);
              setReports(feedback);
              setLoaded(true);
            }
          })
          .catch((e) => active && setError(e)),
      250,
    );
    return () => {
      active = false;
      clearTimeout(timeout);
    };
  }, [query]);
  async function update(path, body) {
    setBusy(true);
    setError(null);
    try {
      await api(path, { method: "PUT", body });
      await refresh();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div>
      <div className="page-title">
        <div>
          <span className="eyebrow">SERVICE ADMINISTRATION</span>
          <h1>Operator console</h1>
          <p>Account access and reported events.</p>
        </div>
        <ShieldCheck size={28} strokeWidth={1.4} />
      </div>
      {error && (
        <div className="error" role="alert">
          {error.message}
        </div>
      )}
      <section className="settings-section">
        <h2>Reports</h2>
        {!loaded ? (
          <p>Loading...</p>
        ) : !reports.some((report) => report.status === "open") ? (
          <p>No open reports.</p>
        ) : (
          reports
            .filter((report) => report.status === "open")
            .map((report) => (
              <article className="moderation-row" key={report.id}>
                <div>
                  <strong>{report.event_name}</strong>
                  <p>{report.reason}</p>
                  <small>
                    Account #{report.owner_id} · {report.created}
                  </small>
                </div>
                <div className="moderation-actions">
                  <a
                    className="text-button"
                    href={`/e/${report.slug}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    View event
                  </a>
                  <button
                    className="button secondary"
                    disabled={busy}
                    onClick={() => update(`/operator/reports/${report.id}`, {})}
                  >
                    <Check size={16} />
                    Mark reviewed
                  </button>
                </div>
              </article>
            ))
        )}
      </section>
      <section className="settings-section">
        <h2>Accounts</h2>
        <label className="field">
          <span>
            <Search size={14} /> Find an account
          </span>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Name or email"
            maxLength={100}
          />
        </label>
        {users.map((user) => (
          <article className="moderation-row" key={user.id}>
            <div>
              <strong>{user.email}</strong>
              <p>
                #{user.id} · {user.events} events · {user.status}
              </p>
            </div>
            {user.role === "operator" ? (
              <span className="status">Operator</span>
            ) : (
              <button
                className={`button ${user.status === "active" ? "secondary" : "primary"}`}
                disabled={busy}
                onClick={() =>
                  update(`/operator/users/${user.id}`, {
                    status: user.status === "active" ? "suspended" : "active",
                  })
                }
              >
                {user.status === "active"
                  ? "Suspend account"
                  : "Restore account"}
              </button>
            )}
          </article>
        ))}
        {loaded && !users.length && <p>No matching accounts.</p>}
        {users.length === 200 && (
          <p className="small-copy">
            Showing 200 accounts. Refine your search to find a specific host.
          </p>
        )}
      </section>
    </div>
  );
}
