export const eventCopyFields = [
  ["navTagline", "Header tagline", "GOOD COMPANY. GREAT MEMORIES.", 100],
  ["heroEyebrow", "Cover caption", "LET'S CELEBRATE", 80],
  ["dateFallback", "Undecided date", "Date to be announced", 80],
  ["introEyebrow", "Introduction caption", "THE COCKTAIL HOUR EDITION", 80],
  [
    "introTitle",
    "Introduction heading",
    "A little trivia.\nA lot of love.",
    160,
  ],
  ["paceLabel", "Game pace caption", "At your own pace", 80],
  ["joinEyebrow", "Join caption", "JOIN THE CELEBRATION", 80],
  ["joinTitle", "Join heading", "Your glass is full. You’re up.", 160],
  ["nameLabel", "Guest name label", "Your name", 80],
  ["namePlaceholder", "Guest name placeholder", "e.g. Olivia M.", 80],
  [
    "nameHint",
    "Guest name note",
    "This is how you'll appear on the leaderboard.",
    200,
  ],
  ["playLabel", "Play button", "Let's play", 60],
  ["joinNote", "Join footnote", "No account. Just your best guesses.", 200],
  ["closedTitle", "Closed event heading", "What a celebration.", 160],
  [
    "closedMessage",
    "Closed event message",
    "This trivia has ended. Let's see who knows the couple best.",
    400,
  ],
  ["closedButton", "Closed event button", "See the leaderboard", 60],
  ["footerText", "Footer message", "Made for moments together.", 160],
].map(([key, label, defaultValue, maxLength]) => ({
  key,
  label,
  defaultValue,
  maxLength,
}));

export function eventCopy(overrides = {}) {
  return Object.fromEntries(
    eventCopyFields.map(({ key, defaultValue }) => [
      key,
      typeof overrides?.[key] === "string" && overrides[key].trim()
        ? overrides[key].trim()
        : defaultValue,
    ]),
  );
}

// Keep legacy keys readable while exposing only event-specific copy in the editor.
export const editableCopyFields = eventCopyFields.filter(({ key }) =>
  [
    "navTagline",
    "heroEyebrow",
    "introEyebrow",
    "introTitle",
    "joinTitle",
    "closedTitle",
    "closedMessage",
    "footerText",
  ].includes(key),
);
