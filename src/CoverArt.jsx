import React from "react";
import { coverArtwork } from "../shared/covers.js";

export default function CoverArt({ config }) {
  const art = coverArtwork(config);
  if (art === "none") return null;
  if (art === "border")
    return (
      <div className="cover-art art-border" aria-hidden="true">
        <span className="line-art-frame" />
      </div>
    );
  return (
    <div className={`cover-art art-${art}`} aria-hidden="true">
      <svg
        className="art-motif"
        viewBox="0 0 160 100"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {art === "rings" && (
          <>
            <ellipse
              cx="64"
              cy="59"
              rx="24"
              ry="28"
              transform="rotate(-18 64 59)"
            />
            <ellipse
              cx="98"
              cy="59"
              rx="24"
              ry="28"
              transform="rotate(18 98 59)"
            />
            <path d="M97 18L103 12H111L117 18L107 32ZM97 18H117M103 12L104 18L107 32L110 18L111 12" />
          </>
        )}
        {art === "champagne" && (
          <>
            {[
              { x: 65, angle: 14 },
              { x: 95, angle: -14 },
            ].map(({ x, angle }) => (
              <g
                key={x}
                transform={`translate(${x - 65} 0) rotate(${angle} 65 50)`}
              >
                <path d="M54 12H76L73 42Q73 52 65 52Q57 52 57 42ZM56 32H74M65 52V82M53 84Q65 80 77 84" />
                <circle cx="64" cy="25" r="1.3" />
              </g>
            ))}
            <path d="M80 9V3M73 11L70 6M87 11L90 6" />
          </>
        )}
        {art === "flowers" && (
          <>
            {[0, 60, 120, 180, 240, 300].map((angle) => (
              <ellipse
                key={angle}
                cx="80"
                cy="25"
                rx="6"
                ry="10"
                transform={`rotate(${angle} 80 40)`}
              />
            ))}
            <circle cx="80" cy="40" r="5" />
            <path d="M80 65V86M80 86C70 86 59 83 52 79C40 72 32 66 26 58M52 79Q32 84 25 72Q42 66 52 79ZM80 86C90 86 101 83 108 79C120 72 128 66 134 58M108 79Q128 84 135 72Q118 66 108 79Z" />
          </>
        )}
      </svg>
    </div>
  );
}
