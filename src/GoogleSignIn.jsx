import React, { useEffect, useRef, useState } from "react";
import { api } from "./api.js";

let scriptPromise;
function loadGoogle() {
  if (window.google?.accounts?.id) return Promise.resolve();
  if (!scriptPromise) {
    scriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://accounts.google.com/gsi/client";
      script.async = true;
      script.onload = resolve;
      script.onerror = () => {
        script.remove();
        scriptPromise = undefined;
        reject(new Error("Google sign-in couldn't load. Please try again."));
      };
      document.head.appendChild(script);
    });
  }
  return scriptPromise;
}

export default function GoogleSignIn({ clientId, onSuccess }) {
  const container = useRef(null);
  const callback = useRef(onSuccess);
  callback.current = onSuccess;
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    let resizeObserver;
    setError(null);
    async function initialize() {
      try {
        await loadGoogle();
        const { nonce } = await api("/auth/google/challenge", {
          method: "POST",
          body: {},
        });
        if (!active) return;
        window.google.accounts.id.initialize({
          client_id: clientId,
          nonce,
          auto_select: false,
          ux_mode: "popup",
          callback: async ({ credential }) => {
            if (!active) return;
            setBusy(true);
            setError(null);
            try {
              await api("/auth/google", {
                method: "POST",
                body: { credential },
              });
              if (active) await callback.current();
              if (active) setAttempt((n) => n + 1);
            } catch (e) {
              if (active) setError(e);
            } finally {
              if (active) setBusy(false);
            }
          },
        });
        const target = container.current;
        let renderedWidth = 0;
        const renderButton = () => {
          const width = Math.min(400, Math.floor(target.clientWidth));
          if (!active || !width || width === renderedWidth) return;
          renderedWidth = width;
          target.replaceChildren();
          window.google.accounts.id.renderButton(target, {
            type: "standard",
            theme: "outline",
            size: "large",
            text: "continue_with",
            width,
          });
        };
        renderButton();
        resizeObserver = new ResizeObserver(renderButton);
        resizeObserver.observe(target);
      } catch (e) {
        if (active) setError(e);
      }
    }
    initialize();
    return () => {
      active = false;
      resizeObserver?.disconnect();
    };
  }, [clientId, attempt]);
  return (
    <div className="google-sign-in">
      <div
        ref={container}
        aria-label="Google sign-in"
        className={`google-button-mount${busy ? " google-busy" : ""}`}
      />
      {busy && (
        <p className="small-copy" role="status">
          Signing in...
        </p>
      )}
      {error && (
        <>
          <div className="error" role="alert">
            {error.message}
          </div>
          <button
            className="text-button"
            onClick={() => setAttempt((n) => n + 1)}
          >
            Try Google again
          </button>
        </>
      )}
    </div>
  );
}
