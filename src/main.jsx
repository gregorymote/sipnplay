import React, { useEffect, useId, useRef, useState } from "react";
import {
  createBrowserRouter,
  RouterProvider,
  useParams,
  useNavigate,
  useLocation,
  useBlocker,
  Link,
  Navigate,
} from "react-router-dom";
import { createRoot } from "react-dom/client";
import QuestionHeading from "./QuestionHeading.jsx";
import GoogleSignIn from "./GoogleSignIn.jsx";
import GuestAccess from "./GuestAccess.jsx";
import { AccountSettings, OperatorSettings } from "./HostSettings.jsx";
import { api } from "./api.js";
import { eventCopy, editableCopyFields } from "../shared/event-copy.js";
import { selectedCover, coverStyle } from "../shared/covers.js";
import CoverArt from "./CoverArt.jsx";
import CoverPicker from "./CoverPicker.jsx";
import { GuestNote, GuestBookManager } from "./GuestBook.jsx";
import { demoLeaderboard } from "./demo-leaderboard.js";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowDown,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Heart,
  LayoutGrid,
  LoaderCircle,
  LogOut,
  Plus,
  QrCode,
  Save,
  Settings2,
  Trophy,
  Trash2,
  Users,
  Wine,
  X,
  ListChecks,
  CalendarDays,
  LockKeyhole,
  UserRound,
  ShieldCheck,
  Eye,
  EyeOff,
  Flag,
  Share2,
  RotateCcw,
  BookOpen,
} from "lucide-react";
import QRCode from "qrcode";
import "./styles.css";

const dateLabel = (date) =>
  date
    ? new Date(`${date}T12:00:00`).toLocaleDateString("en-US", {
        month: "long",
        day: "numeric",
        year: "numeric",
      })
    : "Date to be announced";
const eventUrl = (slug) => `${window.location.origin}/e/${slug}`;
function LegalLinks() {
  return (
    <nav className="legal-links" aria-label="Legal">
      <a href="/privacy">Privacy</a>
      <a href="/terms">Terms</a>
    </nav>
  );
}
function LegalNotice({ host = false }) {
  return (
    <p className="legal-notice">
      {host
        ? "By signing in, you agree to our "
        : "By playing, you agree to our "}
      <a href="/terms" target="_blank" rel="noopener noreferrer">
        Terms
      </a>
      .{" Read our "}
      <a href="/privacy" target="_blank" rel="noopener noreferrer">
        Privacy Policy
      </a>
      .
    </p>
  );
}
function accentText(hex) {
  const rgb = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((n) => (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4));
  return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722 > 0.179
    ? "#17251e"
    : "#ffffff";
}
const IconButton = ({ title, children, ...props }) => (
  <button
    type="button"
    className="icon-button"
    aria-label={title}
    title={title}
    {...props}
  >
    {children}
  </button>
);
function Brand({ light = false }) {
  return (
    <a href="/" className={`brand ${light ? "light" : ""}`}>
      <Wine size={23} strokeWidth={1.5} />
      <span>
        sip <i>&</i> play<span className="brand-dot">.</span>
      </span>
    </a>
  );
}
function ErrorMessage({ error }) {
  return error ? (
    <div className="error" role="alert">
      {error.message || error}
    </div>
  ) : null;
}
function Busy() {
  return (
    <div className="loading">
      <LoaderCircle className="spin" size={24} />
      <span>Just a moment...</span>
    </div>
  );
}
function Field({ label, children, hint }) {
  const id = useId();
  let controlId;
  function connect(nodes) {
    return React.Children.map(nodes, (child) => {
      if (!React.isValidElement(child)) return child;
      if (!controlId && ["input", "textarea", "select"].includes(child.type)) {
        controlId = child.props.id || id;
        return React.cloneElement(child, {
          id: controlId,
          "aria-describedby": hint ? `${id}-hint` : undefined,
        });
      }
      return child.props.children
        ? React.cloneElement(child, {}, connect(child.props.children))
        : child;
    });
  }
  const content = connect(children);
  return (
    <div className="field">
      {controlId ? (
        <label htmlFor={controlId}>{label}</label>
      ) : (
        <span>{label}</span>
      )}
      {content}
      {hint && <small id={`${id}-hint`}>{hint}</small>}
    </div>
  );
}
function Status({ status }) {
  return (
    <span className={`status ${status}`}>
      <span />
      {status === "live" ? "Live" : status === "draft" ? "Draft" : "Ended"}
    </span>
  );
}
function Modal({ title, children, onClose }) {
  useEffect(() => {
    const previous = document.activeElement;
    const el = document.querySelector(".modal");
    const focusable = () =>
      [
        ...el.querySelectorAll("button, input, a[href], select, textarea"),
      ].filter((n) => !n.disabled);
    focusable()[0]?.focus();
    const handle = (event) => {
      if (event.key === "Escape") onClose();
      if (event.key === "Tab") {
        const items = focusable();
        if (event.shiftKey && document.activeElement === items[0]) {
          event.preventDefault();
          items.at(-1)?.focus();
        } else if (!event.shiftKey && document.activeElement === items.at(-1)) {
          event.preventDefault();
          items[0]?.focus();
        }
      }
    };
    document.addEventListener("keydown", handle);
    return () => {
      document.removeEventListener("keydown", handle);
      previous?.focus();
    };
  }, []);
  return (
    <div
      className="modal-overlay"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <section
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="modal-heading">
          <h2>{title}</h2>
          <IconButton title="Close" onClick={onClose}>
            <X size={20} />
          </IconButton>
        </div>
        {children}
      </section>
    </div>
  );
}

function Leaderboard({ slug, adminId, ownId, refreshKey = 0, previewData }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [moderating, setModerating] = useState(null);
  async function setHidden(row) {
    setModerating(row.id);
    setError(null);
    try {
      await api(`/admin/events/${adminId}/results/${row.id}`, {
        method: "PUT",
        body: { hidden: !row.hidden },
      });
      setData(await api(`/admin/events/${adminId}/results`));
    } catch (e) {
      setError(e);
    } finally {
      setModerating(null);
    }
  }
  useEffect(() => {
    let active = true;
    if (previewData) {
      setData(previewData);
      return;
    }
    const update = () =>
      api(
        adminId
          ? `/admin/events/${adminId}/results`
          : `/events/${slug}/leaderboard`,
      )
        .then((d) => {
          if (active) {
            setData(d);
            setError(null);
          }
        })
        .catch((e) => active && setError(e));
    update();
    const refreshVisible = () => {
      if (!document.hidden) update();
    };
    const interval = setInterval(refreshVisible, 15000);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      active = false;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", refreshVisible);
    };
  }, [slug, adminId, refreshKey, previewData]);
  function downloadResults() {
    const cell = (value) =>
      `"${String(value)
        .replace(/^[=+@\-\t\r]/, "'$&")
        .replaceAll('"', '""')}"`;
    const csv = [
      "Rank,Name,Score,Total",
      ...data.rows.map((r) =>
        [r.rank, r.name, r.score, data.total].map(cell).join(","),
      ),
    ].join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "trivia-results.csv";
    a.click();
    URL.revokeObjectURL(url);
  }
  return (
    <section className="leaderboard">
      <div className="section-heading">
        <div>
          <span className="eyebrow">A LITTLE FRIENDLY COMPETITION</span>
          <h2>The leaderboard</h2>
        </div>
        <Trophy size={27} strokeWidth={1.4} />
      </div>
      <div className="leaderboard-meta">
        <span>
          {data?.sample ? (
            "Sample leaderboard"
          ) : (
            <>
              <span className="live-dot" /> Updates live
            </>
          )}
        </span>
        {data && !data.sample && (
          <span>
            {data.finished} finished · {data.players} playing
          </span>
        )}
      </div>
      <ErrorMessage error={error} />
      {!data ? (
        !error && <Busy />
      ) : data.rows.length ? (
        <>
          <div className="score-head">
            <span>RANK / GUEST</span>
            <span>SCORE</span>
          </div>
          <ol className="score-list">
            {data.rows.map((row) => (
              <li key={row.id} className={row.id === ownId ? "own-score" : ""}>
                <span className={`rank rank-${row.rank}`}>
                  {row.rank === 1 ? (
                    <Trophy size={17} />
                  ) : (
                    String(row.rank).padStart(2, "0")
                  )}
                </span>
                <span className="score-name">
                  {row.name}
                  {row.id === ownId && <small>You</small>}
                  {adminId && Boolean(row.hidden) && <small>Hidden</small>}
                </span>
                <strong>
                  {row.score}
                  <span> / {data.total}</span>
                </strong>
                {adminId && (
                  <IconButton
                    title={
                      row.hidden
                        ? `Show ${row.name} on leaderboard`
                        : `Hide ${row.name} from leaderboard`
                    }
                    disabled={moderating === row.id}
                    onClick={() => setHidden(row)}
                  >
                    {row.hidden ? <Eye size={16} /> : <EyeOff size={16} />}
                  </IconButton>
                )}
              </li>
            ))}
          </ol>
          {adminId && (
            <button className="button secondary" onClick={downloadResults}>
              <Download size={16} />
              Export results
            </button>
          )}
        </>
      ) : (
        <div className="empty compact">
          <Trophy size={35} strokeWidth={1.2} />
          <h3>The top spot is waiting.</h3>
          <p>Scores appear here when guests finish their trivia.</p>
        </div>
      )}
    </section>
  );
}

function Guest({ slug: suppliedSlug, previewEvent, routeView = "welcome" }) {
  const joinSection = useRef(null);
  const nameInput = useRef(null);
  const [sharing, setSharing] = useState(false);
  const params = useParams();
  const slug = suppliedSlug || params.slug;
  const [event, setEvent] = useState(null);
  const [attempt, setAttempt] = useState(null);
  const [previewView, setPreviewView] = useState("welcome");
  const navigate = useNavigate();
  const view = previewEvent ? previewView : routeView;
  const guestBase = slug === "sip-and-play-demo" ? "" : `/e/${slug}`;
  function setView(next, options) {
    if (previewEvent) return setPreviewView(next);
    const suffix = {
      welcome: "",
      question: "/play",
      result: "/results",
      leaderboard: "/leaderboard",
    }[next];
    navigate(`${guestBase}${suffix}` || "/", options);
  }
  const [name, setName] = useState("");
  const [selected, setSelected] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [review, setReview] = useState(false);
  const [reporting, setReporting] = useState(false);
  const tokenKey = `sip-player:${slug}`;
  const getToken = () => localStorage.getItem(tokenKey);
  useEffect(() => {
    if (previewEvent) {
      setEvent({
        ...previewEvent.config,
        id: previewEvent.id,
        slug: previewEvent.slug,
        status: "live",
        count: previewEvent.config.questions.length,
      });
      setLoading(false);
      return;
    }
    let active = true;
    async function load() {
      try {
        const data = await api(`/events/${slug}`);
        if (!active) return;
        setEvent(data);
        const token = getToken();
        if (token) {
          try {
            const saved = await api(`/events/${slug}/attempt`, {
              headers: { "x-player-token": token },
            });
            if (active) {
              setAttempt(saved);
            }
          } catch (e) {
            if (e.status !== 401) throw e;
          }
        }
      } catch (e) {
        if (active) setError(e);
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [slug, previewEvent]);
  useEffect(() => {
    if (loading || !event || previewEvent) return;
    if (view === "question") {
      if (attempt?.completed) setView("result", { replace: true });
      else if (event.status === "closed")
        setView("leaderboard", { replace: true });
      else if (!attempt) setView("welcome", { replace: true });
    } else if (view === "result" && !attempt?.completed) {
      setView(attempt ? "question" : "welcome", { replace: true });
    }
  }, [loading, event, attempt, view, previewEvent]);
  useEffect(() => {
    if (event)
      document.title = event.isDemo
        ? "sip & play | Wedding trivia for cocktail hour"
        : `${event.name} | Sip & Play`;
  }, [event]);
  useEffect(() => {
    if (view === "question")
      document
        .querySelector(".question-content h1")
        ?.focus({ preventScroll: true });
  }, [view, attempt?.index]);
  useEffect(() => {
    if (previewEvent)
      document.querySelector(".event-preview")?.scrollTo({ top: 0 });
    else window.scrollTo({ top: 0 });
  }, [view]);
  async function join(e) {
    e.preventDefault();
    if (previewEvent) {
      const questions = previewEvent.config.questions;
      if (!questions.length) return;
      setAttempt({
        id: "preview",
        name: name.trim(),
        index: 0,
        total: questions.length,
        question: questions[0],
        score: 0,
        review: [],
      });
      setView("question");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      let token = getToken();
      if (!token) {
        token = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
          b.toString(16).padStart(2, "0"),
        ).join("");
        localStorage.setItem(tokenKey, token);
      }
      const data = await api(`/events/${slug}/join`, {
        method: "POST",
        body: { name, token },
      });
      setAttempt(data);
      setView(data.completed ? "result" : "question");
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  async function answer() {
    if (previewEvent) {
      const questions = previewEvent.config.questions;
      const question = questions[attempt.index];
      const index = attempt.index + 1;
      const completed = index === questions.length;
      setAttempt({
        ...attempt,
        index,
        completed,
        question: questions[index],
        score: attempt.score + Number(selected === question.correct),
        review: [...attempt.review, { ...question, chosen: selected }],
      });
      setSelected(null);
      if (completed) setView("result");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const data = await api(`/events/${slug}/answer`, {
        method: "POST",
        headers: { "x-player-token": getToken() },
        body: { questionId: attempt.question.id, answer: selected },
      });
      setAttempt(data);
      setSelected(null);
      if (data.completed) setView("result");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e) {
      setError(e);
      if (e.status === 401 && event.isDemo) {
        setAttempt(null);
        setSelected(null);
        setView("welcome");
        setError(
          new Error("Your sample game has expired. You can start a new one."),
        );
      }
      if (e.status === 409) {
        try {
          const [fresh, saved] = await Promise.all([
            api(`/events/${slug}`),
            api(`/events/${slug}/attempt`, {
              headers: { "x-player-token": getToken() },
            }),
          ]);
          setEvent(fresh);
          setAttempt(saved);
          setSelected(null);
          if (saved.completed) setView("result");
          else if (fresh.status === "closed") setView("leaderboard");
        } catch (refreshError) {
          setError(refreshError);
        }
      }
    } finally {
      setBusy(false);
    }
  }
  const copy = eventCopy(event?.pageText);
  const previewData = previewEvent
    ? {
        total: event?.count,
        players: attempt ? 1 : 0,
        finished: attempt?.completed ? 1 : 0,
        rows: attempt?.completed
          ? [
              {
                id: "preview",
                name: attempt.name,
                score: attempt.score,
                rank: 1,
              },
            ]
          : [],
      }
    : event?.isDemo
      ? demoLeaderboard(event.count, attempt)
      : undefined;
  if (loading) return <Busy />;
  if (error?.code === "EVENT_PASSCODE_REQUIRED")
    return <GuestAccess slug={slug} />;
  if (!event)
    return (
      <div className="not-found">
        <Brand />
        <Heart size={36} />
        <h1>A little too early?</h1>
        <ErrorMessage error={error} />
        <p>Check the event link with your hosts.</p>
        <a className="button secondary" href="/">
          Visit the sample wedding
        </a>
      </div>
    );
  function showDemo() {
    nameInput.current?.focus({ preventScroll: true });
    joinSection.current?.scrollIntoView({
      block: "start",
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  }
  function startPlaying() {
    if (event.status === "closed" || attempt?.completed) setView("leaderboard");
    else if (attempt) setView("question");
    else showDemo();
  }
  return (
    <div
      className={`guest theme-${event.theme}`}
      style={{
        "--accent": event.accent,
        "--on-accent": accentText(event.accent),
      }}
    >
      <header className="guest-nav">
        <Brand />
        {!event.isDemo && <span className="nav-note">{copy.navTagline}</span>}
        <div className="guest-nav-actions">
          {!previewEvent && event.isDemo && (
            <a className="text-button" href="/about">
              About
            </a>
          )}
          {!previewEvent && !event.isDemo && (
            <IconButton title="Share event" onClick={() => setSharing(true)}>
              <Share2 size={19} />
            </IconButton>
          )}
          {(!event.isDemo || view !== "welcome") && (
            <button
              className="text-button"
              onClick={() => {
                setError(null);
                setView(view === "welcome" ? "leaderboard" : "welcome");
              }}
            >
              {view !== "welcome" ? (
                <>
                  <ArrowLeft size={16} />
                  Back to event
                </>
              ) : (
                <>
                  <Trophy size={16} />
                  Leaderboard
                </>
              )}
            </button>
          )}
        </div>
      </header>
      {view === "welcome" && !event.isDemo && (
        <nav className="mobile-play-shortcut" aria-label="Quick start">
          <button className="text-button" onClick={startPlaying}>
            {event.status === "closed" || attempt?.completed
              ? "View leaderboard"
              : attempt
                ? "Continue playing"
                : "Play now"}
            {!attempt && event.status !== "closed" ? (
              <ArrowDown size={16} />
            ) : (
              <ArrowRight size={16} />
            )}
          </button>
        </nav>
      )}
      {(view === "leaderboard" ||
        (view === "result" && attempt?.completed)) && (
        <nav className="guest-view-nav" aria-label="Score views">
          {[
            {
              key: "leaderboard",
              path: "/leaderboard",
              label: "Leaderboard",
              Icon: Trophy,
            },
            ...(attempt?.completed
              ? [
                  {
                    key: "result",
                    path: "/results",
                    label: "Your results",
                    Icon: UserRound,
                  },
                ]
              : []),
          ].map(({ key, path, label, Icon }) => {
            const content = (
              <>
                <Icon size={17} />
                {label}
              </>
            );
            const current = view === key ? "page" : undefined;
            return previewEvent ? (
              <button
                key={key}
                className="guest-view-link"
                aria-current={current}
                onClick={() => setView(key)}
              >
                {content}
              </button>
            ) : (
              <Link
                key={key}
                className="guest-view-link"
                aria-current={current}
                to={`${guestBase}${path}`}
              >
                {content}
              </Link>
            );
          })}
        </nav>
      )}
      {view === "welcome" && (
        <>
          <section
            className={`event-hero ${event.isDemo ? "home-hero" : ""} ${!event.image ? "no-photo" : ""}`}
            style={coverStyle(event)}
          >
            {event.image && (
              <img
                src={event.image}
                alt={selectedCover(event)?.name || "Event cover"}
                onError={(e) => {
                  e.currentTarget.style.display = "none";
                }}
              />
            )}
            <div className="hero-shade" />
            <CoverArt config={event} />
            <div className="hero-copy">
              {event.isDemo ? (
                <>
                  <h1>sip &amp; play</h1>
                  <h2>Wedding trivia for cocktail hour.</h2>
                  <p className="home-description">
                    Make a trivia game about your story. Guests scan a QR code,
                    play on their phones, and see who knows you best.
                  </p>
                  <div className="home-actions">
                    <a className="button home-create" href="/manage">
                      Create your event <ArrowRight size={17} />
                    </a>
                    <button className="button home-demo" onClick={showDemo}>
                      Try demo <ArrowDown size={17} />
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <span className="eyebrow">{copy.heroEyebrow}</span>
                  <h1>{event.name}</h1>
                  <div className="hero-rule" />
                  <p>
                    {event.date ? dateLabel(event.date) : copy.dateFallback}
                    {event.venue && (
                      <>
                        <span className="dot-separator">·</span>
                        {event.venue}
                      </>
                    )}
                  </p>
                </>
              )}
            </div>
          </section>
          <main className="welcome-layout">
            <section className="welcome-intro">
              <span className="eyebrow">
                {event.isDemo ? "TRY IT FOR YOURSELF" : copy.introEyebrow}
              </span>
              <h2 className="custom-page-heading">
                {event.isDemo
                  ? "A little trivia.\nA lot of love."
                  : copy.introTitle}
              </h2>
              <p className="intro-copy">
                {event.isDemo
                  ? "Try a round of wedding trivia, see how you did, then make a game of your own."
                  : event.welcome}
              </p>
              <div className="game-details">
                <span>
                  <ListChecks size={18} />
                  {event.count} questions
                </span>
                <span>
                  <Wine size={18} />
                  {copy.paceLabel}
                </span>
              </div>
            </section>
            <section className="join-section" ref={joinSection}>
              <span className="tiny-index">
                {event.isDemo ? "THE DEMO" : copy.joinEyebrow}
              </span>
              <h3>
                {event.status === "closed"
                  ? copy.closedTitle
                  : attempt
                    ? `Welcome back, ${attempt.name}.`
                    : event.isDemo
                      ? "Your turn."
                      : copy.joinTitle}
              </h3>
              {event.status === "closed" ? (
                <>
                  <p>{copy.closedMessage}</p>
                  <button
                    className="button primary full"
                    onClick={() => setView("leaderboard")}
                  >
                    {copy.closedButton} <ArrowRight size={18} />
                  </button>
                </>
              ) : attempt ? (
                <>
                  <p>
                    {attempt.completed
                      ? `${attempt.score} of ${attempt.total} correct. Thanks for playing!`
                      : `${attempt.index} of ${attempt.total} questions answered. Your place is saved.`}
                  </p>
                  <button
                    className="button primary full"
                    onClick={() =>
                      setView(attempt.completed ? "leaderboard" : "question")
                    }
                  >
                    {attempt.completed
                      ? "View leaderboard"
                      : "Continue playing"}
                    <ArrowRight size={18} />
                  </button>
                  {attempt.completed && (
                    <button
                      className="text-button completed-results-link"
                      onClick={() => setView("result")}
                    >
                      View your results <ArrowRight size={16} />
                    </button>
                  )}
                </>
              ) : (
                <form onSubmit={join}>
                  <Field
                    label={copy.nameLabel}
                    hint={event.isDemo ? undefined : copy.nameHint}
                  >
                    <input
                      ref={nameInput}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder={copy.namePlaceholder}
                      required
                      maxLength={32}
                      autoComplete="nickname"
                    />
                  </Field>
                  <ErrorMessage error={error} />
                  <LegalNotice />
                  <button
                    className="button primary full"
                    disabled={busy || !name.trim()}
                  >
                    {busy ? (
                      <LoaderCircle className="spin" size={18} />
                    ) : (
                      <>
                        {event.isDemo ? "Start demo" : copy.playLabel}{" "}
                        <ArrowRight size={18} />
                      </>
                    )}
                  </button>
                  <p className="join-note">
                    <LockKeyhole size={13} />
                    {copy.joinNote}
                  </p>
                </form>
              )}
            </section>
          </main>
        </>
      )}
      {view === "question" && attempt?.question && !attempt.completed && (
        <main className="play-shell">
          <div className="play-top">
            <span>{event.name}</span>
            <span>
              QUESTION {String(attempt.index + 1).padStart(2, "0")} /{" "}
              {String(attempt.total).padStart(2, "0")}
            </span>
          </div>
          <div className="progress-track">
            <span
              style={{ width: `${(attempt.index / attempt.total) * 100}%` }}
            />
          </div>
          <div className="question-content" key={attempt.question.id}>
            <span className="eyebrow">HOW WELL DO YOU KNOW THE COUPLE?</span>
            <QuestionHeading>{attempt.question.prompt}</QuestionHeading>
            <div
              className="answer-options"
              role="group"
              aria-label="Answer choices"
            >
              {attempt.question.options.map((option, i) => (
                <button
                  key={i}
                  aria-pressed={selected === i}
                  className={`answer-option ${selected === i ? "selected" : ""}`}
                  onClick={() => setSelected(i)}
                  disabled={busy}
                >
                  <span className="answer-letter">
                    {String.fromCharCode(65 + i)}
                  </span>
                  <span>{option}</span>
                  {selected === i && <Check size={19} />}
                </button>
              ))}
            </div>
            <ErrorMessage error={error} />
            <div className="question-bottom">
              <span>Go with your heart. Or your memory.</span>
              <button
                className="button primary"
                onClick={answer}
                disabled={selected === null || busy}
              >
                {busy ? (
                  <LoaderCircle size={18} className="spin" />
                ) : (
                  <>
                    {attempt.index + 1 === attempt.total
                      ? "See my score"
                      : "Next question"}
                    <ArrowRight size={18} />
                  </>
                )}
              </button>
            </div>
          </div>
        </main>
      )}
      {view === "result" && attempt?.completed && (
        <main className="result-layout">
          <section className="result-summary">
            <span className="result-icon">
              <Trophy size={32} strokeWidth={1.4} />
            </span>
            <span className="eyebrow">
              HERE'S TO YOU, {attempt.name.toUpperCase()}
            </span>
            <h1>
              {attempt.score === attempt.total
                ? "You know them by heart."
                : "A toast to a great game."}
            </h1>
            <div className="big-score">
              {attempt.score}
              <span>/{attempt.total}</span>
            </div>
            <p className="score-caption">correct answers</p>
            <p className="result-message">{event.closing}</p>
            {event.guestbookEnabled && !event.isDemo && (
              <GuestNote
                slug={slug}
                token={previewEvent ? null : getToken()}
                preview={Boolean(previewEvent)}
              />
            )}
            <button
              className="button secondary"
              onClick={() => setReview(!review)}
            >
              <ListChecks size={17} />
              {review ? "Hide answers" : "Review your answers"}
            </button>
            {review && (
              <div className="review-list">
                {attempt.review.map((q, i) => (
                  <div className="review-item" key={q.id}>
                    <div>
                      <span>{String(i + 1).padStart(2, "0")}</span>
                      {q.chosen === q.correct ? (
                        <CheckCircle2 size={18} className="correct" />
                      ) : (
                        <X size={18} className="incorrect" />
                      )}
                    </div>
                    <h3>{q.prompt}</h3>
                    <p>Correct: {q.options[q.correct]}</p>
                    {q.chosen !== q.correct && (
                      <small>Your answer: {q.options[q.chosen]}</small>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
          <Leaderboard
            slug={slug}
            ownId={attempt.id}
            previewData={previewData}
          />
        </main>
      )}
      {view === "leaderboard" && (
        <main className="leaderboard-shell">
          <div className="event-context">
            <Heart size={16} />
            <span>{event.name}</span>
          </div>
          <Leaderboard
            slug={slug}
            ownId={attempt?.id}
            previewData={previewData}
          />
        </main>
      )}
      <footer className="guest-footer">
        <span>{copy.footerText}</span>
        {!event.isDemo && !previewEvent && (
          <button
            className="text-button report-link"
            onClick={() => setReporting(true)}
          >
            <Flag size={12} />
            Report event
          </button>
        )}
        <span>
          Sip & Play <span className="footer-separator">/</span>{" "}
          <a href="/manage">
            Host an event <ArrowRight size={12} />
          </a>
        </span>
      </footer>
      <div className="guest-legal">
        <LegalLinks />
      </div>
      {reporting && (
        <ReportEvent slug={slug} onClose={() => setReporting(false)} />
      )}
      {sharing && (
        <Share
          event={{ ...event, slug, config: event }}
          guest
          onClose={() => setSharing(false)}
        />
      )}
    </div>
  );
}

function ReportEvent({ slug, onClose }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(`/events/${slug}/report`, { method: "POST", body: { reason } });
      setSent(true);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="Report this event" onClose={onClose}>
      {sent ? (
        <p role="status">Your report has been sent for review.</p>
      ) : (
        <form onSubmit={submit}>
          <Field label="What is the issue?">
            <textarea
              required
              maxLength={500}
              rows={4}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
          <ErrorMessage error={error} />
          <button
            className="button primary full"
            disabled={busy || !reason.trim()}
          >
            Send report
          </button>
        </form>
      )}
    </Modal>
  );
}

function Login({ setup, onLogin, googleClientId, bootstrapTokenRequired }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [bootstrapToken, setBootstrapToken] = useState("");
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(`/auth/${setup ? "setup" : "login"}`, {
        method: "POST",
        body: { email, password, bootstrapToken },
      });
      onLogin();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="auth-page">
      <header>
        <Brand />
        <a className="text-button" href="/">
          Try the guest experience <ArrowRight size={16} />
        </a>
      </header>
      <main>
        <span className="eyebrow">THE HOST'S TABLE</span>
        <h1>{setup ? "Every great party starts here." : "Welcome back."}</h1>
        <p>
          {setup
            ? "Create your operator account to bring your celebrations together."
            : "Your events, your guests, your little moments of joy."}
        </p>
        <LegalNotice host />
        {googleClientId && (
          <>
            <GoogleSignIn clientId={googleClientId} onSuccess={onLogin} />
            <div className="auth-divider">
              {setup ? "Initial operator setup" : "Existing password account"}
            </div>
          </>
        )}
        <form onSubmit={submit}>
          {setup && bootstrapTokenRequired && (
            <Field label="Setup token">
              <input
                type="password"
                required
                value={bootstrapToken}
                onChange={(e) => setBootstrapToken(e.target.value)}
                autoComplete="off"
              />
            </Field>
          )}
          <Field label="Email address">
            <input
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
            />
          </Field>
          <Field
            label="Password"
            hint={setup ? "At least 12 characters." : undefined}
          >
            <input
              type="password"
              autoComplete={setup ? "new-password" : "current-password"}
              required
              minLength={setup ? 12 : 1}
              maxLength={128}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          <ErrorMessage error={error} />
          <button disabled={busy} className="button primary full">
            {busy ? (
              <LoaderCircle size={18} className="spin" />
            ) : (
              <>
                {setup ? "Create operator account" : "Sign in"}
                <ArrowRight size={18} />
              </>
            )}
          </button>
        </form>
      </main>
      <footer>
        <LegalLinks />
      </footer>
    </div>
  );
}

function Share({ event, onClose, guest = false }) {
  const [qr, setQr] = useState("");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState(null);
  const url = event.config.isDemo
    ? window.location.origin + "/"
    : eventUrl(event.slug);
  useEffect(() => {
    QRCode.toDataURL(url, {
      width: 800,
      margin: 3,
      color: { dark: "#000000", light: "#ffffff" },
      errorCorrectionLevel: "M",
    })
      .then(setQr)
      .catch(setError);
  }, [url]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setError(new Error("Copy the link from the field below."));
    }
  }
  return (
    <Modal title="An invitation to play" onClose={onClose}>
      <p className="muted">{event.config.name}</p>
      {event.status === "draft" && (
        <div className="notice">
          Publish your event before sharing it with guests.
        </div>
      )}
      <div className="qr-wrap">
        {qr ? (
          <img src={qr} alt={`QR code for ${event.config.name}`} />
        ) : (
          <Busy />
        )}
      </div>
      <Field label="Guest link">
        <div className="copy-input">
          <input readOnly value={url} onFocus={(e) => e.target.select()} />
          <IconButton title="Copy guest link" onClick={copy}>
            {copied ? <Check size={18} /> : <Copy size={18} />}
          </IconButton>
        </div>
      </Field>
      <ErrorMessage error={error} />
      {copied && (
        <p className="small-copy" role="status">
          Link copied.
        </p>
      )}
      <div className="modal-actions">
        <a
          className="button secondary"
          href={qr || undefined}
          download={`${event.slug}-qr.png`}
        >
          <Download size={17} />
          Download QR
        </a>
        {!guest && (
          <a
            className="button primary"
            href={`/e/${event.slug}`}
            target="_blank"
            rel="noreferrer"
          >
            Open event
            <ExternalLink size={16} />
          </a>
        )}
      </div>
      {!guest && (
        <p className="small-copy">
          Print the QR code for your tables or welcome sign.
        </p>
      )}
    </Modal>
  );
}

function Dashboard({ onOpen }) {
  const [events, setEvents] = useState(null);
  const [error, setError] = useState(null);
  const [filter, setFilter] = useState("all");
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [partnerNames, setPartnerNames] = useState(["", ""]);
  const [busy, setBusy] = useState(false);
  const [share, setShare] = useState(null);
  const [limits, setLimits] = useState(null);
  const liveCount = events?.filter((event) => event.status === "live").length;
  useEffect(() => {
    api("/admin/events").then(setEvents).catch(setError);
    api("/admin/limits").then(setLimits).catch(setError);
  }, []);
  async function create(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const event = await api("/admin/events", {
        method: "POST",
        body: { name, partnerNames },
      });
      onOpen(event.id);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="page-title">
        <div>
          <span className="eyebrow">A GOOD TIME, BEAUTIFULLY PLANNED</span>
          <h1>Your events</h1>
          <p>
            {limits
              ? `Up to ${limits.maxActiveEvents} active events. Your events are only listed in your account.`
              : "A place for every celebration."}
          </p>
        </div>
        <button className="button primary" onClick={() => setCreating(true)}>
          <Plus size={18} />
          Create event
        </button>
      </div>
      <div className="overview-stats">
        <div>
          <span>All events</span>
          <strong>{events?.length ?? "—"}</strong>
        </div>
        <div>
          <span>Live celebrations</span>
          <strong>
            {liveCount ?? "—"}
            <span
              className={`live-dot${liveCount > 0 ? "" : " inactive"}`}
              aria-hidden="true"
            />
          </strong>
        </div>
        <div>
          <span>Guests joined</span>
          <strong>{events?.reduce((n, e) => n + e.players, 0) ?? "—"}</strong>
        </div>
      </div>
      <div className="list-toolbar">
        <div className="tabs">
          {["all", "live", "draft", "closed"].map((f) => (
            <button
              key={f}
              className={filter === f ? "active" : ""}
              onClick={() => setFilter(f)}
            >
              {f === "all"
                ? "All events"
                : f === "closed"
                  ? "Ended"
                  : f === "live"
                    ? "Live"
                    : "Drafts"}
            </button>
          ))}
        </div>
        <span className="muted">
          {events?.filter((e) => filter === "all" || e.status === filter)
            .length ?? 0}{" "}
          events
        </span>
      </div>
      <ErrorMessage error={!creating && error} />
      {!events ? (
        !error && <Busy />
      ) : (
        <div className="event-grid">
          {events
            .filter((e) => filter === "all" || e.status === filter)
            .map((event) => (
              <article className="event-card" key={event.id}>
                <button
                  className={`event-card-cover theme-${event.config.theme} ${!event.config.image ? "no-photo" : ""}`}
                  style={{
                    "--accent": event.config.accent,
                    "--on-accent": accentText(event.config.accent),
                    ...coverStyle(event.config),
                  }}
                  onClick={() => onOpen(event.id)}
                  aria-label={`Edit ${event.config.name}`}
                >
                  {event.config.image && (
                    <img src={event.config.image} alt="Wedding reception" />
                  )}
                  <span className="cover-overlay" />
                  <CoverArt config={event.config} />
                  <span className="event-monogram">
                    {event.config.name
                      .split(/\s*&\s*|\s+and\s+/i)
                      .map((n) => n[0])
                      .join(" & ")}
                  </span>
                  <span className="cover-tag">WEDDING TRIVIA</span>
                </button>
                <div className="event-card-body">
                  <div className="event-card-heading">
                    <h2>
                      <button onClick={() => onOpen(event.id)}>
                        {event.config.name}
                      </button>
                    </h2>
                    <Status status={event.status} />
                  </div>
                  <p className="event-date">
                    <CalendarDays size={14} />
                    {dateLabel(event.config.date)}
                  </p>
                  <div className="event-card-meta">
                    <span>
                      <ListChecks size={15} />
                      {event.config.questions.length} questions
                    </span>
                    <span>
                      <Users size={15} />
                      {event.players} guests
                    </span>
                  </div>
                  <div className="event-card-actions">
                    <button
                      className="text-button"
                      onClick={() => onOpen(event.id)}
                    >
                      Manage event <ArrowRight size={16} />
                    </button>
                    <IconButton
                      title="Share event"
                      onClick={() => setShare(event)}
                    >
                      <QrCode size={19} />
                    </IconButton>
                  </div>
                </div>
              </article>
            ))}
          <button
            className="create-event-tile"
            onClick={() => setCreating(true)}
          >
            <span>
              <Plus size={26} strokeWidth={1.3} />
            </span>
            <h3>A new reason to celebrate</h3>
            <p>Create your next event</p>
          </button>
        </div>
      )}
      {creating && (
        <Modal title="A new celebration" onClose={() => setCreating(false)}>
          <form onSubmit={create}>
            <Field label="Event name">
              <input
                autoFocus
                required
                maxLength={80}
                placeholder="e.g. Charlotte & Oliver"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
            <div className="field-row">
              {partnerNames.map((partner, i) => (
                <Field key={i} label={`Partner ${i + 1} name`}>
                  <input
                    required
                    maxLength={40}
                    value={partner}
                    placeholder={i === 0 ? "Charlotte" : "Oliver"}
                    onChange={(e) =>
                      setPartnerNames((names) =>
                        names.map((value, n) =>
                          n === i ? e.target.value : value,
                        ),
                      )
                    }
                  />
                </Field>
              ))}
            </div>
            <p className="small-copy">
              Start with 10 questions personalized with these names. Review the
              answers before publishing.
            </p>
            <ErrorMessage error={error} />
            <button
              className="button primary full"
              disabled={
                busy ||
                !name.trim() ||
                partnerNames.some((partner) => !partner.trim())
              }
            >
              {busy ? "Creating..." : "Create event"}
              <ArrowRight size={17} />
            </button>
          </form>
        </Modal>
      )}
      {share && <Share event={share} onClose={() => setShare(null)} />}
    </>
  );
}

function Editor({ id, onBack, onOpen, tab, onTab, dirtyRef }) {
  const [preview, setPreview] = useState(false);
  const previewDialog = useRef(null);
  useEffect(() => {
    if (!preview) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    previewDialog.current?.showModal();
    return () => {
      document.body.style.overflow = previousOverflow;
      requestAnimationFrame(() =>
        document.querySelector("[data-preview-trigger]")?.focus(),
      );
    };
  }, [preview]);
  const [event, setEvent] = useState(null);
  const [saved, setSaved] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [share, setShare] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [passcodeChange, setPasscodeChange] = useState(undefined);
  const passcodeEnabled =
    passcodeChange === undefined
      ? Boolean(event?.passcodeEnabled)
      : passcodeChange !== null;
  const dirty =
    event && (saved !== JSON.stringify(event) || passcodeChange !== undefined);
  useEffect(() => {
    dirtyRef.current = Boolean(dirty);
    return () => {
      dirtyRef.current = false;
    };
  }, [dirty, dirtyRef]);
  const allowExit = useRef(false);
  const blocker = useBlocker(
    ({ nextLocation }) =>
      !allowExit.current &&
      Boolean(dirty) &&
      !nextLocation.pathname.startsWith(`/manage/events/${id}/`),
  );
  useEffect(() => {
    if (blocker.state === "blocked") {
      if (window.confirm("Leave without saving your changes?"))
        blocker.proceed();
      else blocker.reset();
    }
  }, [blocker]);
  useEffect(() => {
    api(`/admin/events/${id}`)
      .then((e) => {
        setEvent(e);
        setSaved(JSON.stringify(e));
        setPasscodeChange(undefined);
      })
      .catch(setError);
  }, [id]);
  useEffect(() => {
    let active = true;
    const interval = setInterval(
      () =>
        !document.hidden &&
        api(`/admin/events/${id}`)
          .then((fresh) => {
            if (!active) return;
            const counts = {
              players: fresh.players,
              finished: fresh.finished,
              locked: fresh.locked,
            };
            setEvent((current) =>
              current ? { ...current, ...counts } : current,
            );
            setSaved((current) =>
              current
                ? JSON.stringify({ ...JSON.parse(current), ...counts })
                : current,
            );
          })
          .catch(() => {}),
      30000,
    );
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [id]);
  useEffect(() => {
    const fn = (e) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", fn);
    return () => window.removeEventListener("beforeunload", fn);
  }, [dirty]);
  const update = (key, value) => {
    setNotice("");
    setEvent((e) => ({ ...e, config: { ...e.config, [key]: value } }));
  };
  async function save(status = event.status) {
    setBusy(true);
    setError(null);
    setNotice("");
    try {
      const e = await api(`/admin/events/${id}`, {
        method: "PUT",
        body: { config: event.config, status, guestPasscode: passcodeChange },
      });
      setEvent(e);
      setSaved(JSON.stringify(e));
      setPasscodeChange(undefined);
      setNotice(
        status === "live" && event.status !== "live"
          ? "Your event is live and ready for guests."
          : "Changes saved.",
      );
      return true;
    } catch (e) {
      setError(e);
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function duplicate() {
    setBusy(true);
    try {
      if (dirty && !(await save())) return;
      const result = await api(`/admin/events/${id}/duplicate`, {
        method: "POST",
        body: {},
      });
      onOpen(result.id);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    setBusy(true);
    try {
      await api(`/admin/events/${id}`, { method: "DELETE", body: {} });
      allowExit.current = true;
      onBack();
    } catch (e) {
      setError(e);
      setDeleting(false);
    } finally {
      setBusy(false);
    }
  }
  function back() {
    onBack();
  }
  if (!event)
    return (
      <>
        <button className="text-button" onClick={onBack}>
          <ArrowLeft size={16} />
          All events
        </button>
        <ErrorMessage error={error} />
        {!error && <Busy />}
      </>
    );
  const c = event.config;
  function changeQuestion(i, key, value) {
    update(
      "questions",
      c.questions.map((q, index) => (index === i ? { ...q, [key]: value } : q)),
    );
  }
  function moveQuestion(i, direction) {
    const questions = [...c.questions];
    [questions[i], questions[i + direction]] = [
      questions[i + direction],
      questions[i],
    ];
    update("questions", questions);
  }
  if (preview)
    return (
      <dialog
        ref={previewDialog}
        className="event-preview"
        aria-label="Private event preview"
        onCancel={() => setPreview(false)}
      >
        <div className="preview-toolbar">
          <button className="text-button" onClick={() => setPreview(false)}>
            <ArrowLeft size={17} /> Back to editing
          </button>
          <span>
            Private preview{" "}
            <span className="preview-note">· Results are not saved</span>
          </span>
          <button
            className="text-button"
            onClick={() => setPreview(false)}
            aria-label="Close preview"
          >
            <X size={20} />
          </button>
        </div>
        <Guest previewEvent={event} />
      </dialog>
    );
  return (
    <>
      <button className="text-button back-link" onClick={back}>
        <ArrowLeft size={16} />
        All events
      </button>
      <div className="page-title editor-title">
        <div>
          <div className="title-with-status">
            <h1>{c.name}</h1>
            <Status status={event.status} />
          </div>
          <p>
            {dateLabel(c.date)}
            {c.venue && ` · ${c.venue}`}
          </p>
        </div>
        <div className="title-actions">
          <button
            className="button secondary"
            disabled={busy}
            onClick={() => setPreview(true)}
            data-preview-trigger
          >
            <Eye size={17} /> Preview
          </button>
          <button
            className="button secondary"
            disabled={busy}
            onClick={() => setShare(true)}
          >
            <QrCode size={17} />
            Share
          </button>
          <button
            className="button primary"
            disabled={busy || !dirty}
            onClick={() => save()}
          >
            <Save size={16} />
            {busy ? "Saving..." : "Save"}
          </button>
        </div>
      </div>
      <div className="editor-toolbar">
        <div className="tabs">
          {[
            ["details", Settings2, "Event details"],
            ["questions", ListChecks, "Questions"],
            ["branding", Heart, "Branding"],
            ["results", Trophy, "Results"],
            ["guestbook", BookOpen, "Guest book"],
          ].map(([key, Icon, label]) => (
            <button
              key={key}
              className={tab === key ? "active" : ""}
              onClick={() => onTab(key)}
            >
              <Icon size={16} />
              {label}
              {key === "questions" && (
                <span className="count-badge">{c.questions.length}</span>
              )}
            </button>
          ))}
        </div>
        <span className="save-status">
          {dirty ? "Unsaved changes" : "All changes saved"}
        </span>
      </div>
      <ErrorMessage error={error} />
      {notice && (
        <div className="success" role="status">
          <CheckCircle2 size={17} />
          {notice}
        </div>
      )}
      {tab === "details" && (
        <div className="editor-columns">
          <section className="form-section">
            <div className="section-heading">
              <div>
                <h2>The occasion</h2>
                <p>The details that make it yours.</p>
              </div>
            </div>
            <Field label="Event name">
              <input
                value={c.name}
                maxLength={80}
                onChange={(e) => update("name", e.target.value)}
              />
            </Field>
            <div className="field-row">
              <Field label="Date">
                <input
                  type="date"
                  value={c.date}
                  onChange={(e) => update("date", e.target.value)}
                />
              </Field>
              <Field label="Venue">
                <input
                  value={c.venue}
                  maxLength={160}
                  placeholder="A place to remember"
                  onChange={(e) => update("venue", e.target.value)}
                />
              </Field>
            </div>
            <Field label="Welcome message">
              <textarea
                rows={3}
                maxLength={400}
                value={c.welcome}
                onChange={(e) => update("welcome", e.target.value)}
              />
            </Field>
            <Field label="Thank-you message">
              <textarea
                rows={3}
                maxLength={400}
                value={c.closing}
                onChange={(e) => update("closing", e.target.value)}
              />
            </Field>
            <details className="advanced-page-text">
              <summary>Advanced page text</summary>
              <div className="advanced-copy-fields">
                {editableCopyFields.map(
                  ({ key, label, defaultValue, maxLength }) => (
                    <div className="copy-setting" key={key}>
                      <Field label={label}>
                        <textarea
                          rows={key === "introTitle" || maxLength > 160 ? 3 : 2}
                          maxLength={maxLength}
                          value={c.pageText?.[key] ?? ""}
                          placeholder={defaultValue}
                          onChange={(e) =>
                            update("pageText", {
                              ...c.pageText,
                              [key]: e.target.value,
                            })
                          }
                        />
                      </Field>
                      <IconButton
                        title={`Reset ${label.toLowerCase()} to default`}
                        disabled={!c.pageText?.[key]}
                        onClick={() =>
                          update("pageText", { ...c.pageText, [key]: "" })
                        }
                      >
                        <RotateCcw size={16} />
                      </IconButton>
                    </div>
                  ),
                )}
              </div>
            </details>
          </section>
          <aside className="event-settings">
            <section>
              <span className="eyebrow">OPEN THE DOORS</span>
              <h2>Guest access</h2>
              <label className="guestbook-setting">
                <input
                  type="checkbox"
                  checked={passcodeEnabled}
                  onChange={(e) =>
                    setPasscodeChange(e.target.checked ? "" : null)
                  }
                />
                <span>
                  <strong>Require a guest passcode</strong>
                  <small>Protect the event and leaderboard.</small>
                </span>
              </label>
              {passcodeEnabled && (
                <Field
                  label={
                    event.passcodeEnabled
                      ? "New guest passcode"
                      : "Guest passcode"
                  }
                  hint={
                    event.passcodeEnabled
                      ? "Leave blank to keep the current passcode. Changing it signs guests out of the event."
                      : "Use 8 or more characters. Share it separately from your event link."
                  }
                >
                  <input
                    type="password"
                    autoComplete="new-password"
                    minLength={8}
                    maxLength={128}
                    value={passcodeChange || ""}
                    onChange={(e) =>
                      setPasscodeChange(
                        e.target.value ||
                          (event.passcodeEnabled ? undefined : ""),
                      )
                    }
                  />
                </Field>
              )}
              <p className="access-warning">
                {passcodeEnabled
                  ? "Guests need the link and passcode. Anyone you invite can still copy or share the content."
                  : "Anyone with the published link can see event details, play through the questions, and view names and scores. Avoid sensitive personal information."}
              </p>
              <p>
                {event.status === "draft"
                  ? "Your event is private until you publish it."
                  : event.status === "live"
                    ? "Guests can join and play right now."
                    : "Play has ended. The leaderboard stays available."}
              </p>
              <button
                className="button primary full"
                disabled={busy}
                onClick={() =>
                  save(event.status === "live" ? "closed" : "live")
                }
              >
                {event.status === "live"
                  ? "End event"
                  : event.status === "closed"
                    ? "Reopen event"
                    : "Publish event"}
                <ArrowRight size={17} />
              </button>
              <div className="settings-meta">
                <span>
                  <ListChecks size={16} />
                  {c.questions.length} questions
                </span>
                <span>
                  <Users size={16} />
                  {event.players} guests joined
                </span>
              </div>
            </section>
            <section>
              <h3>Make another occasion</h3>
              <p>Reuse the questions and branding with a fresh leaderboard.</p>
              <button
                className="button secondary full"
                disabled={busy}
                onClick={duplicate}
              >
                <Copy size={16} />
                Duplicate event
              </button>
            </section>
            <button
              className="text-button danger"
              disabled={busy}
              onClick={() => setDeleting(true)}
            >
              <Trash2 size={15} />
              Delete event
            </button>
          </aside>
        </div>
      )}
      {tab === "questions" && (
        <section className="questions-editor">
          <div className="section-heading">
            <div>
              <h2>A few good questions</h2>
              <p>
                {event.locked || event.players
                  ? "Questions are locked because guests have already joined."
                  : "Four possible answers. One correct choice. Make it personal."}
              </p>
            </div>
            <span className="question-limit">{c.questions.length} / 50</span>
          </div>
          {Boolean(event.locked || event.players) && (
            <div className="notice">
              <LockKeyhole size={16} />
              Duplicate this event to change questions for a new game.
            </div>
          )}
          <fieldset disabled={Boolean(event.locked || event.players) || busy}>
            {c.questions.map((q, i) => (
              <article className="question-editor" key={q.id}>
                <div className="question-editor-head">
                  <span>QUESTION {String(i + 1).padStart(2, "0")}</span>
                  <div>
                    <IconButton
                      title={`Move question ${i + 1} up`}
                      disabled={i === 0}
                      onClick={() => moveQuestion(i, -1)}
                    >
                      <ArrowUp size={16} />
                    </IconButton>
                    <IconButton
                      title={`Move question ${i + 1} down`}
                      disabled={i === c.questions.length - 1}
                      onClick={() => moveQuestion(i, 1)}
                    >
                      <ArrowDown size={16} />
                    </IconButton>
                    <IconButton
                      title={`Delete question ${i + 1}`}
                      onClick={() =>
                        update(
                          "questions",
                          c.questions.filter((_, n) => n !== i),
                        )
                      }
                    >
                      <Trash2 size={16} />
                    </IconButton>
                  </div>
                </div>
                <input
                  className="question-prompt"
                  aria-label={`Question ${i + 1}`}
                  maxLength={240}
                  placeholder="What would you like to ask?"
                  value={q.prompt}
                  onChange={(e) => changeQuestion(i, "prompt", e.target.value)}
                />
                <div className="question-answer-grid">
                  {q.options.map((o, n) => (
                    <div
                      className={`answer-edit ${q.correct === n ? "is-correct" : ""}`}
                      key={n}
                    >
                      <input
                        type="radio"
                        name={`correct-${q.id}`}
                        aria-label={`Mark answer ${String.fromCharCode(65 + n)} correct for question ${i + 1}`}
                        checked={q.correct === n}
                        onChange={() => changeQuestion(i, "correct", n)}
                      />
                      <input
                        aria-label={`Question ${i + 1} answer ${String.fromCharCode(65 + n)}`}
                        maxLength={160}
                        value={o}
                        placeholder={`Answer ${String.fromCharCode(65 + n)}`}
                        onChange={(e) =>
                          changeQuestion(
                            i,
                            "options",
                            q.options.map((option, x) =>
                              x === n ? e.target.value : option,
                            ),
                          )
                        }
                      />
                      {q.correct === n && <Check size={15} />}
                    </div>
                  ))}
                </div>
              </article>
            ))}
            <button
              className="button secondary full add-question"
              disabled={c.questions.length >= 50}
              onClick={() =>
                update("questions", [
                  ...c.questions,
                  {
                    id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
                    prompt: "",
                    options: ["", "", "", ""],
                    correct: 0,
                  },
                ])
              }
            >
              <Plus size={18} />
              Add question
            </button>
          </fieldset>
        </section>
      )}
      {tab === "branding" && (
        <div className="editor-columns branding-columns">
          <section className="form-section">
            <div className="section-heading">
              <div>
                <h2>Set the mood</h2>
                <p>A few details to match the day.</p>
              </div>
            </div>
            <Field label="Visual style">
              <div className="theme-options">
                {[
                  ["garden", "Garden"],
                  ["editorial", "Editorial"],
                  ["romantic", "Romantic"],
                ].map(([key, label]) => (
                  <button
                    type="button"
                    key={key}
                    className={`theme-option theme-${key} ${c.theme === key ? "active" : ""}`}
                    onClick={() => update("theme", key)}
                    aria-pressed={c.theme === key}
                  >
                    <span>Aa</span>
                    <small>{label}</small>
                    {c.theme === key && <Check size={14} />}
                  </button>
                ))}
              </div>
            </Field>
            <Field label="Accent color">
              <div className="color-options">
                {[
                  "#214d42",
                  "#743f50",
                  "#253c61",
                  "#584b67",
                  "#282828",
                  "#895137",
                ].map((color) => (
                  <button
                    type="button"
                    key={color}
                    className={`swatch ${c.accent === color ? "active" : ""}`}
                    style={{ background: color }}
                    aria-label={`Use ${color}`}
                    aria-pressed={c.accent === color}
                    onClick={() => update("accent", color)}
                  >
                    {c.accent === color && <Check size={18} />}
                  </button>
                ))}
                <label className="custom-color" title="Custom accent color">
                  <Plus size={18} />
                  <input
                    type="color"
                    aria-label="Custom accent color"
                    value={c.accent}
                    onChange={(e) => update("accent", e.target.value)}
                  />
                </label>
              </div>
            </Field>
            <CoverPicker
              config={c}
              onChange={(patch) => {
                setNotice("");
                setEvent((event) => ({
                  ...event,
                  config: { ...event.config, ...patch },
                }));
              }}
            />
          </section>
          <aside className="brand-preview-section">
            <span className="eyebrow">GUEST PREVIEW</span>
            <div
              className={`brand-preview theme-${c.theme}`}
              style={{ "--accent": c.accent }}
            >
              <div
                className={`preview-hero ${!c.image ? "no-photo" : ""}`}
                style={{
                  ...coverStyle(c),
                  "--on-accent": accentText(c.accent),
                }}
              >
                {c.image && <img src={c.image} alt="Event cover preview" />}
                <div />
                <CoverArt config={c} />
                <span>
                  <small>{eventCopy(c.pageText).heroEyebrow}</small>
                  <h2>{c.name || "Your celebration"}</h2>
                  <small>{dateLabel(c.date)}</small>
                </span>
              </div>
              <div className="preview-body">
                <h3 className="custom-page-heading">
                  {eventCopy(c.pageText).introTitle}
                </h3>
                <p>{c.welcome}</p>
                <div className="preview-button">
                  {eventCopy(c.pageText).playLabel}
                  <ArrowRight size={16} />
                </div>
              </div>
            </div>
          </aside>
        </div>
      )}
      {tab === "results" && (
        <div className="admin-results">
          {event.retention_days && (
            <p className="retention-note">
              Guest results are kept for {event.retention_days} days after this
              event ends. Export them before then to keep a copy.
            </p>
          )}
          <Leaderboard adminId={id} />
        </div>
      )}
      {tab === "guestbook" && (
        <GuestBookManager
          id={id}
          enabled={Boolean(c.guestbookEnabled)}
          onEnabledChange={(enabled) => update("guestbookEnabled", enabled)}
        />
      )}
      {share && <Share event={event} onClose={() => setShare(false)} />}
      {deleting && (
        <Modal title="Delete this event?" onClose={() => setDeleting(false)}>
          <p>
            “{c.name}”, its guest book, and all {event.players} guest results
            will be permanently deleted.
          </p>
          <div className="modal-actions">
            <button
              className="button secondary"
              onClick={() => setDeleting(false)}
            >
              Keep event
            </button>
            <button
              className="button destructive"
              disabled={busy}
              onClick={remove}
            >
              <Trash2 size={16} />
              Delete event
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}

function ManageWorkspace({ section = "events" }) {
  const dirtyRef = useRef(false);
  const { id: activeId, tab = "details" } = useParams();
  const navigate = useNavigate();
  const setActiveId = (id) =>
    navigate(id ? `/manage/events/${id}/details` : "/manage/events");
  const [auth, setAuth] = useState(null);
  const [error, setError] = useState(null);
  const refreshAuth = () => api("/auth/status").then(setAuth).catch(setError);
  useEffect(() => {
    document.title = "Your events | Sip & Play";
    refreshAuth();
  }, []);
  async function logout() {
    if (
      dirtyRef.current &&
      !window.confirm("Sign out without saving your changes?")
    )
      return;
    try {
      await api("/auth/logout", { method: "POST", body: {} });
      refreshAuth();
    } catch (e) {
      setError(e);
    }
  }
  if (!auth)
    return (
      <>
        <ErrorMessage error={error} />
        {!error && <Busy />}
      </>
    );
  if (!auth.authenticated)
    return (
      <Login
        setup={auth.setup}
        googleClientId={auth.googleClientId}
        bootstrapTokenRequired={auth.bootstrapTokenRequired}
        onLogin={refreshAuth}
      />
    );
  return (
    <div className="admin-app">
      <aside className="admin-sidebar">
        <Brand />
        <div className="workspace-label">YOUR WORKSPACE</div>
        <button
          className={`sidebar-link ${section === "events" ? "active" : ""}`}
          onClick={() => setActiveId(null)}
        >
          <LayoutGrid size={18} />
          Events
          <ChevronRight size={16} />
        </button>
        <button
          className={`sidebar-link ${section === "account" ? "active" : ""}`}
          onClick={() => navigate("/manage/account")}
        >
          <UserRound size={18} />
          Account
        </button>
        {auth.user?.role === "operator" && (
          <button
            className={`sidebar-link ${section === "operator" ? "active" : ""}`}
            onClick={() => navigate("/operator")}
          >
            <ShieldCheck size={18} />
            Operator
          </button>
        )}
        <div className="sidebar-bottom">
          <div className="sidebar-note">
            <Wine size={27} strokeWidth={1.2} />
            <p>
              Here's to
              <br />
              good company.
            </p>
          </div>
          <button className="sidebar-link" onClick={logout}>
            <LogOut size={17} />
            Sign out
          </button>
          <span>SIP & PLAY · THE HOST'S TABLE</span>
        </div>
      </aside>
      <div className="admin-content">
        <header className="admin-topbar">
          <div>
            <span>Workspace</span>
            <ChevronRight size={14} />
            <strong>
              {section === "account"
                ? "Account"
                : section === "operator"
                  ? "Operator"
                  : activeId
                    ? "Manage event"
                    : "Events"}
            </strong>
          </div>
          <button
            className="admin-avatar"
            title="Your account"
            aria-label="Your account"
            onClick={() => navigate("/manage/account")}
          >
            {(auth.user?.name || auth.user?.email || "A")
              .slice(0, 1)
              .toUpperCase()}
          </button>
        </header>
        <nav className="admin-mobile-nav" aria-label="Workspace navigation">
          <Link to="/manage/events">
            <LayoutGrid size={16} />
            Events
          </Link>
          <Link to="/manage/account">
            <UserRound size={16} />
            Account
          </Link>
          {auth.user?.role === "operator" && (
            <Link to="/operator">
              <ShieldCheck size={16} />
              Operator
            </Link>
          )}
        </nav>
        <main className="admin-main">
          <ErrorMessage error={error} />
          {section === "account" ? (
            <AccountSettings auth={auth} onRefresh={refreshAuth} />
          ) : section === "operator" ? (
            auth.user?.role === "operator" ? (
              <OperatorSettings />
            ) : (
              <div className="error" role="alert">
                Operator access is required.
              </div>
            )
          ) : activeId ? (
            <Editor
              key={activeId}
              id={activeId}
              dirtyRef={dirtyRef}
              tab={tab}
              onTab={(key) => navigate(`/manage/events/${activeId}/${key}`)}
              onBack={() => setActiveId(null)}
              onOpen={setActiveId}
            />
          ) : (
            <Dashboard onOpen={setActiveId} />
          )}
        </main>
        <footer className="admin-footer">
          <LegalLinks />
        </footer>
      </div>
    </div>
  );
}

function NotFound() {
  useEffect(() => {
    document.title = "Page not found | Sip & Play";
  }, []);
  return (
    <main className="not-found">
      <Brand />
      <h1>This page isn't on the guest list.</h1>
      <p>Check your link, or join our sample wedding.</p>
      <Link className="button primary" to="/">
        Try the demo <ArrowRight size={16} />
      </Link>
      <Link className="text-button" to="/manage/events">
        Event management
      </Link>
    </main>
  );
}

function ManageRoute() {
  const { tab } = useParams();
  return tab &&
    !["details", "questions", "branding", "results", "guestbook"].includes(
      tab,
    ) ? (
    <NotFound />
  ) : (
    <ManageWorkspace />
  );
}

function GuestRoute({ demo = false }) {
  const { slug, guestView } = useParams();
  const views = {
    play: "question",
    results: "result",
    leaderboard: "leaderboard",
  };
  if (guestView && !Object.hasOwn(views, guestView)) return <NotFound />;
  const eventSlug = demo ? "sip-and-play-demo" : slug;
  return (
    <Guest
      key={eventSlug}
      slug={eventSlug}
      routeView={views[guestView] || "welcome"}
    />
  );
}

function LegacyAdminRedirect() {
  const { pathname, search, hash } = useLocation();
  const destination =
    pathname.replace(/\/+$/, "") === "/admin/operator"
      ? "/operator"
      : pathname.replace(/^\/admin(?=\/|$)/, "/manage");
  return <Navigate to={`${destination}${search}${hash}`} replace />;
}

const router = createBrowserRouter([
  { path: "/", element: <GuestRoute demo /> },
  { path: "/:guestView", element: <GuestRoute demo /> },
  { path: "/e/:slug/:guestView?", element: <GuestRoute /> },
  { path: "/manage", element: <Navigate to="/manage/events" replace /> },
  { path: "/manage/events", element: <ManageRoute /> },
  { path: "/manage/account", element: <ManageWorkspace section="account" /> },
  { path: "/operator", element: <ManageWorkspace section="operator" /> },
  { path: "/manage/events/:id/:tab?", element: <ManageRoute /> },
  { path: "/admin/*", element: <LegacyAdminRedirect /> },
  { path: "*", element: <NotFound /> },
]);
createRoot(document.getElementById("root")).render(
  <RouterProvider router={router} />,
);
